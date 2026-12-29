#!/usr/bin/env python3
"""通用多格式复习资料转 Markdown 脚本（convert_docs_to_md.py）

支持格式：
- .docx：零第三方依赖纯标准库 XML + OMML 公式 + 上下标 + 表格 + 符号字体解析
- .doc ：Windows 优先 pywin32 / PowerShell Word COM 转为 .docx；Linux/macOS 自动调用 LibreOffice
- .pdf ：自动尝试 PyMuPDF (fitz) -> pypdf -> pdftotext；扫描版 PDF 自动提示视觉/OCR 转写
- .txt / .md：统一规范化为 UTF-8 Markdown
- 图片（.png/.jpg/.jpeg/.webp）：汇总清单并提示走多模态视觉转写

转换后自动执行乱码与公式定界符质量检查。
"""

import argparse
import os
import platform
import re
import shutil
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
M_NS = "http://schemas.openxmlformats.org/officeDocument/2006/math"
A_NS = "http://schemas.openxmlformats.org/drawingml/2006/main"
R_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
V_NS = "urn:schemas-microsoft-com:vml"
W = f"{{{W_NS}}}"
M = f"{{{M_NS}}}"
A = f"{{{A_NS}}}"
R = f"{{{R_NS}}}"
V = f"{{{V_NS}}}"

SYMBOL_FONT_MAP = {
    "a": "α", "b": "β", "g": "γ", "d": "δ", "e": "ε", "z": "ζ", "h": "η", "q": "θ",
    "l": "λ", "m": "μ", "n": "ν", "x": "ξ", "p": "π", "r": "ρ", "s": "σ", "t": "τ",
    "f": "φ", "w": "ω", "D": "Δ", "Q": "Θ", "S": "Σ", "W": "Ω", "P": "Π",
    "\xb1": "±", "\xb4": "×", "\xb8": "÷", "\xa3": "≤", "\xb3": "≥", "\xb9": "≠",
    "\xbb": "≈", "\xd7": "·", "\xae": "→", "\xac": "←", "\xab": "↔", "\xdb": "⇔",
    "\xde": "⇒", "\xa5": "∞", "\xd6": "√",
}
WEBDINGS_MAP = {"y": "⊖"}

IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".bmp"}
WEB_IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".bmp"}


def sanitize_stem(name: str) -> str:
    cleaned = re.sub(r"[^\w\u4e00-\u9fff-]+", "_", name).strip("_")
    return cleaned or "doc"


def omml_to_latex(node) -> str:
    """将常见 Word OMML 公式节点递归还原为 LaTeX 表达式。"""
    tag = node.tag
    if tag == f"{M}t":
        return node.text or ""
    if tag == f"{M}r":
        return "".join(omml_to_latex(c) for c in node)
    if tag == f"{M}f":
        num = node.find(f"{M}num")
        den = node.find(f"{M}den")
        n_txt = omml_to_latex(num).strip() if num is not None else ""
        d_txt = omml_to_latex(den).strip() if den is not None else ""
        return f"\\frac{{{n_txt}}}{{{d_txt}}}"
    if tag == f"{M}sSup":
        e = node.find(f"{M}e")
        sup = node.find(f"{M}sup")
        return f"{omml_to_latex(e)}^{{{omml_to_latex(sup)}}}"
    if tag == f"{M}sSub":
        e = node.find(f"{M}e")
        sub = node.find(f"{M}sub")
        return f"{omml_to_latex(e)}_{{{omml_to_latex(sub)}}}"
    if tag == f"{M}sSubSup":
        e = node.find(f"{M}e")
        sub = node.find(f"{M}sub")
        sup = node.find(f"{M}sup")
        return f"{omml_to_latex(e)}_{{{omml_to_latex(sub)}}}^{{{omml_to_latex(sup)}}}"
    if tag == f"{M}rad":
        deg = node.find(f"{M}deg")
        e = node.find(f"{M}e")
        deg_txt = omml_to_latex(deg).strip() if deg is not None else ""
        body_txt = omml_to_latex(e).strip() if e is not None else ""
        return f"\\sqrt[{deg_txt}]{{{body_txt}}}" if deg_txt else f"\\sqrt{{{body_txt}}}"
    if tag == f"{M}d":
        d_pr = node.find(f"{M}dPr")
        beg, end = "(", ")"
        if d_pr is not None:
            bc = d_pr.find(f"{M}begChr")
            ec = d_pr.find(f"{M}endChr")
            if bc is not None and f"{M}val" in bc.attrib:
                beg = bc.attrib[f"{M}val"]
            if ec is not None and f"{M}val" in ec.attrib:
                end = ec.attrib[f"{M}val"]
        parts = [omml_to_latex(c) for c in node.findall(f"{M}e")]
        return f"{beg}{', '.join(parts)}{end}"
    if tag == f"{M}nary":
        n_pr = node.find(f"{M}naryPr")
        chr_el = n_pr.find(f"{M}chr") if n_pr is not None else None
        op = chr_el.attrib.get(f"{M}val", "∑") if chr_el is not None else "∑"
        sub = node.find(f"{M}sub")
        sup = node.find(f"{M}sup")
        e = node.find(f"{M}e")
        out = op
        if sub is not None and omml_to_latex(sub).strip():
            out += f"_{{{omml_to_latex(sub).strip()}}}"
        if sup is not None and omml_to_latex(sup).strip():
            out += f"^{{{omml_to_latex(sup).strip()}}}"
        if e is not None:
            out += " " + omml_to_latex(e).strip()
        return out
    return "".join(omml_to_latex(c) for c in node)


def extract_docx_image_rid(rid: str, img_ctx: dict | None, stats: dict) -> str:
    """将 docx 内嵌图片按 rId 提取到 assets/ 并返回相对 Markdown 图片链接。"""
    if not rid or not img_ctx:
        return ""
    rels = img_ctx.get("rels") or {}
    target = rels.get(rid)
    if not target:
        return ""
    zf: zipfile.ZipFile = img_ctx["zf"]
    norm_target = target.lstrip("/")
    if not norm_target.startswith("word/"):
        norm_target = f"word/{norm_target}"
    if norm_target not in img_ctx["namelist"]:
        return ""
    ext = Path(norm_target).suffix.lower()
    if ext not in WEB_IMAGE_EXTS:
        # 跳过旧版公式 WMF/EMF 矢量预览图，避免生成浏览器无法直接渲染的无效图片链接
        return ""

    exported = img_ctx["exported"]
    if norm_target in exported:
        return f"![插图](assets/{exported[norm_target]})"

    assets_dir: Path | None = img_ctx.get("assets_dir")
    if assets_dir is None:
        return ""
    assets_dir.mkdir(parents=True, exist_ok=True)
    img_ctx["seq"] += 1
    out_name = f"{img_ctx['stem']}_img_{img_ctx['seq']:02d}{ext}"
    (assets_dir / out_name).write_bytes(zf.read(norm_target))
    exported[norm_target] = out_name
    stats["images"] = stats.get("images", 0) + 1
    return f"![插图](assets/{out_name})"


def run_to_md(r_el, img_ctx: dict | None = None, stats: dict | None = None) -> str:
    r_pr = r_el.find(f"{W}rPr")
    vert = ""
    font_name = ""
    if r_pr is not None:
        va = r_pr.find(f"{W}vertAlign")
        if va is not None:
            vert = va.attrib.get(f"{W}val", "")
        rf = r_pr.find(f"{W}rFonts")
        if rf is not None:
            font_name = (
                rf.attrib.get(f"{W}ascii")
                or rf.attrib.get(f"{W}hAnsi")
                or rf.attrib.get(f"{W}cs")
                or ""
            ).lower()

    buf = []
    for child in r_el:
        if child.tag == f"{W}t":
            txt = child.text or ""
            if "symbol" in font_name:
                txt = "".join(SYMBOL_FONT_MAP.get(ch, ch) for ch in txt)
            elif "webdings" in font_name:
                txt = "".join(WEBDINGS_MAP.get(ch, ch) for ch in txt)
            buf.append(txt)
        elif child.tag == f"{W}sym":
            fnt = child.attrib.get(f"{W}font", "").lower()
            code_hex = child.attrib.get(f"{W}char", "")
            try:
                ch = chr(int(code_hex, 16) & 0xFF)
                if "symbol" in fnt:
                    buf.append(SYMBOL_FONT_MAP.get(ch, ch))
                elif "webdings" in fnt:
                    buf.append(WEBDINGS_MAP.get(ch, ch))
                else:
                    buf.append(chr(int(code_hex, 16)))
            except Exception:
                pass
        elif child.tag == f"{W}tab":
            buf.append("  ")
        elif child.tag == f"{W}br":
            buf.append("\n")
        elif child.tag == f"{W}drawing" and img_ctx is not None and stats is not None:
            for blip in child.iter(f"{A}blip"):
                rid = blip.attrib.get(f"{R}embed") or blip.attrib.get(f"{R}link")
                md_img = extract_docx_image_rid(rid, img_ctx, stats)
                if md_img:
                    buf.append(f"\n{md_img}\n")
        elif child.tag == f"{W}pict" and img_ctx is not None and stats is not None:
            for imd in child.iter(f"{V}imagedata"):
                rid = imd.attrib.get(f"{R}id")
                md_img = extract_docx_image_rid(rid, img_ctx, stats)
                if md_img:
                    buf.append(f"\n{md_img}\n")

    text = "".join(buf)
    if not text:
        return ""
    if vert == "subscript":
        return f"<sub>{text}</sub>"
    if vert == "superscript":
        return f"<sup>{text}</sup>"
    return text


def para_to_md(p_el, stats: dict, img_ctx: dict | None = None) -> str:
    parts = []
    for child in p_el:
        if child.tag == f"{W}r":
            parts.append(run_to_md(child, img_ctx, stats))
        elif child.tag == f"{M}oMath":
            expr = omml_to_latex(child).strip()
            if expr:
                stats["omml"] += 1
                parts.append(f"${expr}$")
        elif child.tag == f"{M}oMathPara":
            expr = omml_to_latex(child).strip()
            if expr:
                stats["omml"] += 1
                parts.append(f"\n$$\n{expr}\n$$\n")
        elif child.tag == f"{W}hyperlink":
            for r in child.findall(f"{W}r"):
                parts.append(run_to_md(r, img_ctx, stats))
    line = "".join(parts).strip()
    # 合并相邻同类上下标标签
    line = re.sub(r"</sub><sub>", "", line)
    line = re.sub(r"</sup><sup>", "", line)
    return line


def table_to_md(tbl_el, stats: dict, img_ctx: dict | None = None) -> str:
    rows = []
    for tr in tbl_el.findall(f"{W}tr"):
        cells = []
        for tc in tr.findall(f"{W}tc"):
            cell_lines = [para_to_md(p, stats, img_ctx) for p in tc.findall(f"{W}p")]
            cell_txt = "<br>".join(x for x in cell_lines if x).replace("|", "\\|")
            cells.append(cell_txt)
        if cells:
            rows.append(cells)
    if not rows:
        return ""
    stats["tables"] += 1
    ncols = max(len(r) for r in rows)
    norm = [r + [""] * (ncols - len(r)) for r in rows]
    out = [
        "| " + " | ".join(norm[0]) + " |",
        "| " + " | ".join(["---"] * ncols) + " |",
    ]
    for r in norm[1:]:
        out.append("| " + " | ".join(r) + " |")
    return "\n".join(out)


def parse_docx_rels(zf: zipfile.ZipFile) -> dict[str, str]:
    rels: dict[str, str] = {}
    rel_path = "word/_rels/document.xml.rels"
    if rel_path not in zf.namelist():
        return rels
    try:
        root = ET.fromstring(zf.read(rel_path))
        for rel in root:
            if rel.tag.endswith("Relationship"):
                rid = rel.attrib.get("Id")
                target = rel.attrib.get("Target")
                if rid and target:
                    rels[rid] = target
    except Exception:
        pass
    return rels


def convert_docx_to_md(
    docx_path: Path, assets_dir: Path | None = None, file_stem: str | None = None
) -> tuple[str, dict]:
    stats = {"omml": 0, "tables": 0, "ole_objects": 0, "images": 0}
    with zipfile.ZipFile(docx_path, "r") as zf:
        xml_bytes = zf.read("word/document.xml")
        namelist = set(zf.namelist())
        ole_files = [n for n in namelist if n.startswith("word/embeddings/")]
        stats["ole_objects"] = len(ole_files)
        img_ctx = {
            "zf": zf,
            "namelist": namelist,
            "rels": parse_docx_rels(zf),
            "assets_dir": assets_dir,
            "stem": sanitize_stem(file_stem or docx_path.stem),
            "seq": 0,
            "exported": {},
        }

        root = ET.fromstring(xml_bytes)
        body = root.find(f"{W}body")
        blocks = []
        if body is not None:
            for child in body:
                if child.tag == f"{W}p":
                    txt = para_to_md(child, stats, img_ctx)
                    if txt:
                        blocks.append(txt)
                elif child.tag == f"{W}tbl":
                    tbl = table_to_md(child, stats, img_ctx)
                    if tbl:
                        blocks.append(tbl)
    return "\n\n".join(blocks).strip() + "\n", stats


def convert_doc_to_docx(doc_path: Path, tmp_dir: Path) -> Path:
    out_docx = tmp_dir / (doc_path.stem + ".docx")
    system = platform.system().lower()

    if system == "windows":
        # 1) 优先 pywin32 Word COM
        try:
            import win32com.client  # type: ignore

            word = win32com.client.Dispatch("Word.Application")
            word.Visible = False
            try:
                doc = word.Documents.Open(str(doc_path.resolve()), ReadOnly=True)
                doc.SaveAs2(str(out_docx.resolve()), FileFormat=16)  # wdFormatXMLDocument
                doc.Close(False)
                if out_docx.exists():
                    return out_docx
            finally:
                word.Quit()
        except Exception:
            pass

        # 2) 回退 PowerShell Word COM（零第三方 Python 依赖）
        ps_script = (
            "$w = New-Object -ComObject Word.Application; $w.Visible = $false; "
            f"$d = $w.Documents.Open('{str(doc_path.resolve())}', $false, $true); "
            f"$d.SaveAs([ref]'{str(out_docx.resolve())}', [ref]16); "
            "$d.Close($false); $w.Quit();"
        )
        res = subprocess.run(["powershell", "-NoProfile", "-Command", ps_script], capture_output=True, text=True)
        if res.returncode == 0 and out_docx.exists():
            return out_docx

    # Linux / macOS 或 Windows 安装了 LibreOffice
    soffice = shutil.which("libreoffice") or shutil.which("soffice")
    if soffice:
        res = subprocess.run(
            [soffice, "--headless", "--convert-to", "docx", "--outdir", str(tmp_dir), str(doc_path)],
            capture_output=True,
            text=True,
        )
        if res.returncode == 0 and out_docx.exists():
            return out_docx

    raise RuntimeError(
        f"无法自动转换旧版 .doc 文件：{doc_path.name}。"
        "请在 Windows 安装 Word/WPS，或在 Linux/macOS 安装 LibreOffice（sudo apt-get install libreoffice-writer）。"
    )


def convert_pdf_to_md(
    pdf_path: Path, assets_dir: Path | None = None, file_stem: str | None = None
) -> tuple[str, dict]:
    stats = {"omml": 0, "tables": 0, "ole_objects": 0, "images": 0, "needs_ocr": False}
    text = ""
    safe_stem = sanitize_stem(file_stem or pdf_path.stem)
    try:
        import fitz  # type: ignore

        doc = fitz.open(pdf_path)
        pages = []
        seen_xrefs: set[int] = set()
        img_seq = 0
        for pno, page in enumerate(doc, 1):
            ptxt = page.get_text("text").strip()
            img_links = []
            if assets_dir is not None:
                for img_info in page.get_images(full=True):
                    xref = img_info[0]
                    if xref in seen_xrefs:
                        continue
                    seen_xrefs.add(xref)
                    try:
                        base_img = doc.extract_image(xref)
                        w = base_img.get("width", 0)
                        h = base_img.get("height", 0)
                        ext = "." + str(base_img.get("ext", "png")).lower().lstrip(".")
                        if w < 40 or h < 40 or ext not in WEB_IMAGE_EXTS:
                            continue
                        assets_dir.mkdir(parents=True, exist_ok=True)
                        img_seq += 1
                        out_name = f"{safe_stem}_p{pno:02d}_img{img_seq:02d}{ext}"
                        (assets_dir / out_name).write_bytes(base_img["image"])
                        stats["images"] += 1
                        img_links.append(f"![第{pno}页插图](assets/{out_name})")
                    except Exception:
                        continue
            block = "\n\n".join(x for x in [ptxt, "\n\n".join(img_links)] if x)
            if block:
                pages.append(block)
        text = "\n\n---\n\n".join(pages)
    except ImportError:
        try:
            from pypdf import PdfReader  # type: ignore

            reader = PdfReader(str(pdf_path))
            pages = [(p.extract_text() or "").strip() for p in reader.pages]
            text = "\n\n---\n\n".join(p for p in pages if p)
        except ImportError:
            pdftotext = shutil.which("pdftotext")
            if pdftotext:
                res = subprocess.run([pdftotext, str(pdf_path), "-"], capture_output=True, text=True)
                if res.returncode == 0:
                    text = res.stdout.strip()
            else:
                raise RuntimeError("未检测到 fitz / pypdf / pdftotext，请安装其一或使用视觉转写 PDF。")

    if len(text.strip()) < 40:
        stats["needs_ocr"] = True
        text = (
            f"# {pdf_path.stem}\n\n"
            "> [WARN] 该 PDF 提取出的可选文字极少，疑似扫描版/图片 PDF，请使用 OCR 或多模态视觉模型逐页转写并核验公式。\n"
        )
    return text.strip() + "\n", stats


def quality_scan(md_text: str) -> list[str]:
    issues = []
    if "\ufffd" in md_text:
        issues.append(f"含 {md_text.count(chr(0xFFFD))} 个乱码替换符 (U+FFFD)")
    pua = [ch for ch in md_text if 0xE000 <= ord(ch) <= 0xF8FF]
    if pua:
        issues.append(f"含 {len(pua)} 个私用区(PUA)异常字符")
    if "MERGEFORMAT" in md_text:
        issues.append("含未清理的 Word MERGEFORMAT 域代码")
    # 检查块级 $$ 成对闭合
    if md_text.count("$$") % 2 != 0:
        issues.append("块级公式 $$ 定界符未成对闭合")
    # 去掉 $$...$$ 后检查单行 $ 成对闭合
    no_block = re.sub(r"\$\$[\s\S]*?\$\$", "", md_text)
    unclosed_lines = 0
    for ln in no_block.splitlines():
        if ln.count("$") % 2 != 0:
            unclosed_lines += 1
    if unclosed_lines:
        issues.append(f"有 {unclosed_lines} 行存在未闭合的行内 $ 定界符")
    return issues


def main():
    ap = argparse.ArgumentParser(description="批量将 .doc/.docx/.pdf/.txt/.md 资料转换为 UTF-8 Markdown 并提取内嵌插图")
    ap.add_argument("input_path", help="输入文件或文件夹路径")
    ap.add_argument("--out", default="extracted_md", help="输出目录（默认 extracted_md）")
    ap.add_argument("--no-images", action="store_true", help="禁用 .docx/.pdf 内嵌图片自动提取")
    args = ap.parse_args()

    src = Path(args.input_path).resolve()
    out_dir = Path(args.out).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    assets_dir = None if args.no_images else (out_dir / "assets")

    files = [src] if src.is_file() else sorted(p for p in src.rglob("*") if p.is_file() and not p.name.startswith("~$"))
    tmp_dir = Path(tempfile.mkdtemp(prefix="doc2md_"))

    print(f"扫描到 {len(files)} 个文件，输出目录：{out_dir}\n")
    image_list = []
    converted = 0
    warnings = 0
    total_images = 0

    try:
        for f in files:
            ext = f.suffix.lower()
            if ext in IMAGE_EXTS:
                image_list.append(f)
                continue
            if ext not in {".doc", ".docx", ".pdf", ".txt", ".md"}:
                continue

            try:
                if ext == ".docx":
                    md_text, stats = convert_docx_to_md(f, assets_dir=assets_dir, file_stem=f.stem)
                elif ext == ".doc":
                    docx_tmp = convert_doc_to_docx(f, tmp_dir)
                    md_text, stats = convert_docx_to_md(docx_tmp, assets_dir=assets_dir, file_stem=f.stem)
                elif ext == ".pdf":
                    md_text, stats = convert_pdf_to_md(f, assets_dir=assets_dir, file_stem=f.stem)
                else:
                    md_text = f.read_text(encoding="utf-8", errors="replace")
                    stats = {"omml": 0, "tables": 0, "ole_objects": 0, "images": 0}

                out_file = out_dir / f"{f.stem}.md"
                out_file.write_text(md_text, encoding="utf-8")
                converted += 1
                total_images += stats.get("images", 0)
                issues = quality_scan(md_text)
                if stats.get("ole_objects", 0) > 0:
                    issues.append(f"含 {stats['ole_objects']} 个嵌入 OLE 对象（如旧版公式），请复核是否已完整转为公式")
                if stats.get("needs_ocr"):
                    issues.append("疑似扫描版 PDF，需 OCR/视觉转写")
                status = "PASS" if not issues else "WARN"
                if issues:
                    warnings += 1
                print(
                    f"[{status}] {f.name} -> {out_file.name} "
                    f"(OMML={stats.get('omml', 0)}, 表格={stats.get('tables', 0)}, 插图={stats.get('images', 0)})"
                    + (f" | 注意：{'；'.join(issues)}" if issues else "")
                )
            except Exception as exc:
                warnings += 1
                print(f"[FAIL] {f.name}: {exc}")
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)

    if total_images > 0 and assets_dir:
        print(f"\n已自动提取 {total_images} 张文档内嵌插图至：{assets_dir}（部署网站时请同步复制到 web_app/assets/）")

    if image_list:
        print(f"\n发现 {len(image_list)} 张独立图片资料（需使用视觉模型或 OCR 转为 Markdown 放入 {out_dir}）：")
        for img in image_list:
            print(f"  - {img}")

    print(f"\n转换完成：成功 {converted} 份，告警/待复核 {warnings} 份。")


if __name__ == "__main__":
    main()
