#!/usr/bin/env python3
"""纯本地复习资料体检与无损分批规划脚本（analyze_materials.py）

0 AI 额度消耗：在 AI 正式阅读原文或建站之前运行，自动盘点资料目录（支持原始文档目录或
extracted_md/ 目录），输出精简体检清单，帮助 AI 跳过盲目试探读取、精准按批处理，
在不损失任何内容的前提下大幅节省输入 Token。
"""

import argparse
import json
import re
import zipfile
from collections import Counter
from pathlib import Path

DOC_EXTS = {".doc", ".docx", ".pdf", ".md", ".txt"}
IMG_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".bmp", ".gif"}


def estimate_docx_chars(path: Path) -> tuple[int, int]:
    """估算 .docx 纯文本字数与内嵌图片数（纯标准库，不解压到磁盘）。"""
    try:
        with zipfile.ZipFile(path, "r") as zf:
            xml = zf.read("word/document.xml").decode("utf-8", errors="ignore")
            text = re.sub(r"<[^>]+>", "", xml)
            imgs = sum(
                1
                for n in zf.namelist()
                if n.startswith("word/media/")
                and Path(n).suffix.lower() in {".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg"}
            )
            return len(text.strip()), imgs
    except Exception:
        return 0, 0


def analyze_md_text(text: str) -> dict:
    """估算单个 Markdown 文件的题量、已有答案/解析覆盖率与公式密度。"""
    q_lines = re.findall(r"(?m)^\s*(?:\d+[.、．]|[(（]\d+[)）])\s+\S+", text)
    ans_lines = re.findall(r"(?m)^\s*(?:【?参考答案】?|【?答案】?|答)\s*[:：]", text)
    exp_lines = re.findall(r"(?m)^\s*(?:【?详细解析】?|【?解析】?)\s*[:：]", text)
    structured_exp = len(re.findall(r"【考查考点】", text))
    math_inline = len(re.findall(r"(?<!\$)\$(?!\$)[^$\n]+\$(?!\$)", text))
    math_block = text.count("$$") // 2
    img_links = len(re.findall(r"!\[[^\]]*\]\([^)]+\)", text))
    headings = re.findall(r"(?m)^#{1,3}\s+(.+)$", text)
    return {
        "chars": len(text),
        "est_questions": len(q_lines),
        "est_answers": len(ans_lines),
        "est_explanations": len(exp_lines),
        "structured_explanations": structured_exp,
        "math_count": math_inline + math_block,
        "img_links": img_links,
        "headings_preview": [h.strip() for h in headings[:6]],
    }


def main():
    ap = argparse.ArgumentParser(description="纯本地资料体检与无损分批规划（0 AI 消耗）")
    ap.add_argument("input_path", help="待体检的原始资料目录、extracted_md 目录或单个文件")
    ap.add_argument("--batch-size", type=int, default=25, help="建议补解析每批题数（默认 25）")
    ap.add_argument("--json-out", default="", help="可选：输出结构化 JSON 报告路径")
    args = ap.parse_args()

    src = Path(args.input_path).resolve()
    if not src.exists():
        print(f"[FAIL] 路径不存在：{src}")
        raise SystemExit(1)

    files = [src] if src.is_file() else sorted(
        p for p in src.rglob("*")
        if p.is_file() and not p.name.startswith("~$") and not any(part.startswith(".") for part in p.parts)
    )

    ext_counter = Counter()
    doc_rows = []
    img_files = []
    total_chars = 0
    total_est_q = 0
    total_est_exp = 0
    total_embedded_imgs = 0
    total_math = 0

    for f in files:
        ext = f.suffix.lower()
        if ext in IMG_EXTS:
            # 跳过 assets/ 中已提取的插图，避免重复计入原始图片题
            if "assets" in f.parts:
                continue
            ext_counter[ext] += 1
            img_files.append(f)
            continue
        if ext not in DOC_EXTS:
            continue

        ext_counter[ext] += 1
        size_kb = round(f.stat().st_size / 1024, 1)
        row = {
            "file": str(f.relative_to(src)) if src.is_dir() else f.name,
            "ext": ext,
            "size_kb": size_kb,
            "chars": 0,
            "est_questions": 0,
            "est_explanations": 0,
            "embedded_images": 0,
            "math_count": 0,
        }

        if ext in {".md", ".txt"}:
            txt = f.read_text(encoding="utf-8", errors="replace")
            info = analyze_md_text(txt)
            row["chars"] = info["chars"]
            row["est_questions"] = info["est_questions"]
            row["est_explanations"] = info["est_explanations"]
            row["embedded_images"] = info["img_links"]
            row["math_count"] = info["math_count"]
            total_chars += info["chars"]
            total_est_q += info["est_questions"]
            total_est_exp += info["est_explanations"]
            total_embedded_imgs += info["img_links"]
            total_math += info["math_count"]
        elif ext == ".docx":
            chars, imgs = estimate_docx_chars(f)
            row["chars"] = chars
            row["embedded_images"] = imgs
            total_chars += chars
            total_embedded_imgs += imgs

        doc_rows.append(row)

    missing_exp_est = max(0, total_est_q - total_est_exp)
    est_batches = (missing_exp_est + args.batch_size - 1) // args.batch_size if missing_exp_est else 0
    needs_convert = sum(ext_counter[e] for e in (".doc", ".docx", ".pdf"))

    print("=== 复习资料本地体检报告（0 AI 额度消耗） ===")
    print(f"- 扫描路径：{src}")
    print(f"- 文档总数：{len(doc_rows)} 份（分布：{dict(ext_counter) or '无'}），独立图片资料：{len(img_files)} 张")
    if total_chars:
        print(f"- 可读取文本总字数：约 {total_chars:,} 字（公式出现约 {total_math} 处，插图 {total_embedded_imgs} 处）")
    if total_est_q:
        print(
            f"- 预估题目数：约 {total_est_q} 题（原稿已含解析约 {total_est_exp} 题，"
            f"需补齐/升级约 {missing_exp_est} 题 → 建议 `patch_questions.py` 分 {est_batches} 批处理，每批 {args.batch_size} 题）"
        )
    print("\n文件明细：")
    for r in doc_rows:
        extra = []
        if r["chars"]:
            extra.append(f"{r['chars']:,}字")
        if r["est_questions"]:
            extra.append(f"约{r['est_questions']}题/含解析{r['est_explanations']}")
        if r["embedded_images"]:
            extra.append(f"插图{r['embedded_images']}")
        suffix = f" ({', '.join(extra)})" if extra else ""
        print(f"  - {r['file']} [{r['size_kb']} KB]{suffix}")

    if img_files:
        print(f"\n独立图片（需 OCR/视觉转写）：{len(img_files)} 张")
        for im in img_files[:10]:
            print(f"  - {im.name}")
        if len(img_files) > 10:
            print(f"  ... 等共 {len(img_files)} 张")

    print("\n=== 无损省额执行路线建议（100% 保留完整功能与 4 段式精讲） ===")
    if needs_convert:
        print("1. 先本地运行 `scripts/convert_docs_to_md.py` 批量转为 UTF-8 Markdown 并提取插图（0 额度），再对 `extracted_md/` 复跑本脚本。")
    else:
        print("1. 已是纯文本/Markdown，直接进入知识库提炼与 `scripts/extract_questions.py` 提取（0 额度）。")
    print("2. 知识库写完 `.md` 后直接运行 `scripts/build_knowledge.py` 打包进 `knowledge.js`（避免双倍输出 Token）。")
    print("3. 补解析与打标签必走 `scripts/patch_questions.py export` -> 逐批输出紧凑 JSON -> `merge`（跳过已完整题目、不读写整份 `questions.js`）。")
    print("4. 模板直接复制后运行 `scripts/apply_theme.py` 一键套配色与配置（严禁读取 `app.js` / `style.css` 全文）。")

    if args.json_out:
        out_p = Path(args.json_out).resolve()
        out_p.parent.mkdir(parents=True, exist_ok=True)
        summary = {
            "source": str(src),
            "file_counts": dict(ext_counter),
            "doc_count": len(doc_rows),
            "standalone_images": len(img_files),
            "total_chars": total_chars,
            "est_questions": total_est_q,
            "est_explanations": total_est_exp,
            "missing_exp_est": missing_exp_est,
            "recommended_batches": est_batches,
            "batch_size": args.batch_size,
            "files": doc_rows,
        }
        out_p.write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
        print(f"\n已写入结构化体检 JSON：{out_p}")


if __name__ == "__main__":
    main()
