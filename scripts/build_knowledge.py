#!/usr/bin/env python3
"""Markdown 知识库无损打包脚本（build_knowledge.py）

功能：
将已写好的 Markdown 复习文档（如 01_核心考点与高频总结.md、02_大题解题SOP模板.md）
以及可选的 sopCards / referenceGroups JSON 一键无损打包为 web_app/knowledge.js，
彻底消除「先写一遍 Markdown，再让 AI 重复输出一遍塞进 JS 字符串」的双倍输出额度浪费，
同时保证最终知识库内容 100% 完整且 0 转义语法错误。
"""

import argparse
import json
import re
import shutil
import subprocess
from pathlib import Path


def load_existing_knowledge(path: Path) -> dict:
    if not path.exists():
        return {"docs": {}, "sopCards": [], "referenceGroups": []}
    node = shutil.which("node")
    if node:
        probe = (
            "const fs=require('fs'),vm=require('vm');const sb={window:{}};"
            "vm.runInNewContext(fs.readFileSync(process.argv[1],'utf8'),sb);"
            "console.log(JSON.stringify(sb.window.SITE_KNOWLEDGE||{}));"
        )
        res = subprocess.run([node, "-e", probe, str(path)], capture_output=True, text=True)
        if res.returncode == 0 and res.stdout.strip():
            return json.loads(res.stdout.strip())
    raw = path.read_text(encoding="utf-8")
    raw = re.sub(r"^\s*window\.SITE_KNOWLEDGE\s*=\s*", "", raw).strip().rstrip(";").strip()
    try:
        return json.loads(raw)
    except Exception:
        return {"docs": {}, "sopCards": [], "referenceGroups": []}


def extract_title_from_md(md_text: str, fallback: str) -> str:
    for line in md_text.splitlines():
        m = re.match(r"^#\s+(.+)$", line.strip())
        if m:
            return m.group(1).strip()
    return fallback


def auto_extract_sop_cards(md_text: str) -> list[dict]:
    """当未提供 --sop-cards 时，从 SOP 文档的二级标题自动提取速查卡片作为兜底。"""
    cards: list[dict] = []
    sections = re.split(r"(?m)^##\s+", md_text)
    for idx, sec in enumerate(sections[1:], 1):
        lines = [ln.strip() for ln in sec.splitlines() if ln.strip()]
        if not lines:
            continue
        title = re.sub(r"^[一二三四五六七八九十\d、.\s【】]+", "", lines[0]).strip() or lines[0]
        # 提取步骤列表或关键句（最多 6 步）
        steps = []
        keywords = []
        for ln in lines[1:]:
            if re.match(r"^(?:[-*]|\d+[.、．])\s+", ln):
                step_txt = re.sub(r"^(?:[-*]|\d+[.、．])\s+", "", ln)
                step_txt = re.sub(r"\*\*([^*]+)\*\*", r"\1", step_txt)
                if len(steps) < 6:
                    steps.append(step_txt)
            m_kw = re.search(r"(?:识别关键词|关键词|触发词)[：:]\s*(.+)", ln)
            if m_kw:
                raw_kw = re.sub(r"[*`]", "", m_kw.group(1))
                keywords.extend(k.strip() for k in re.split(r"[,，、;；/|]+", raw_kw) if k.strip())
        if not steps:
            continue
        cards.append({
            "id": f"sop_{idx}",
            "title": title[:40],
            "chapters": [],
            "keywords": keywords[:8] or [title[:10]],
            "steps": steps,
        })
    return cards


def main():
    ap = argparse.ArgumentParser(description="将 Markdown 文档与速查表 JSON 无损打包为 web_app/knowledge.js")
    ap.add_argument(
        "--doc",
        action="append",
        required=True,
        help="格式 id=path/to/file.md（可多次传入，如 --doc summary=01_核心考点.md --doc sop=02_解题SOP.md）",
    )
    ap.add_argument("--sop-cards", default="", help="可选：sopCards JSON 文件路径")
    ap.add_argument("--ref-groups", default="", help="可选：referenceGroups JSON 文件路径")
    ap.add_argument("--out", default="web_app/knowledge.js", help="输出 knowledge.js 路径")
    ap.add_argument("--auto-sop-from", default="sop", help="未传 --sop-cards 时自动从该 doc id 提取 SOP 卡（默认 sop）")
    args = ap.parse_args()

    out_path = Path(args.out).resolve()
    existing = load_existing_knowledge(out_path)

    docs: dict[str, dict] = {}
    for spec in args.doc:
        if "=" not in spec:
            raise SystemExit(f"[FAIL] --doc 参数格式错误（应为 id=文件路径）：{spec}")
        doc_id, file_str = spec.split("=", 1)
        doc_id = doc_id.strip()
        md_path = Path(file_str.strip()).resolve()
        if not md_path.exists():
            raise SystemExit(f"[FAIL] 找不到知识库文件：{md_path}")
        content = md_path.read_text(encoding="utf-8").strip() + "\n"
        title = extract_title_from_md(content, fallback=md_path.stem)
        docs[doc_id] = {"title": title, "content": content}

    if args.sop_cards:
        sop_cards = json.loads(Path(args.sop_cards).resolve().read_text(encoding="utf-8"))
    elif args.auto_sop_from in docs and not existing.get("sopCards"):
        sop_cards = auto_extract_sop_cards(docs[args.auto_sop_from]["content"])
    elif args.auto_sop_from in docs:
        extracted = auto_extract_sop_cards(docs[args.auto_sop_from]["content"])
        sop_cards = extracted if extracted else existing.get("sopCards", [])
    else:
        sop_cards = existing.get("sopCards", [])

    if args.ref_groups:
        ref_groups = json.loads(Path(args.ref_groups).resolve().read_text(encoding="utf-8"))
    else:
        ref_groups = existing.get("referenceGroups", [])

    payload_obj = {
        "docs": docs,
        "sopCards": sop_cards,
        "referenceGroups": ref_groups,
    }
    js_text = (
        "// 自动由 scripts/build_knowledge.py 从 Markdown 无损打包生成\n"
        "window.SITE_KNOWLEDGE = "
        + json.dumps(payload_obj, ensure_ascii=False, indent=2)
        + ";\n"
    )
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(js_text, encoding="utf-8")

    node = shutil.which("node")
    if node:
        res = subprocess.run([node, "--check", str(out_path)], capture_output=True, text=True)
        if res.returncode != 0:
            raise SystemExit(f"[FAIL] knowledge.js 语法校验失败：{res.stderr.strip()}")

    total_chars = sum(len(d["content"]) for d in docs.values())
    print(
        f"[PASS] 已无损打包 knowledge.js -> {out_path}\n"
        f"  - 文档：{list(docs.keys())}（共 {total_chars:,} 字，0 重复输出 Token）\n"
        f"  - SOP 速查卡：{len(sop_cards)} 张，常用速查表分组：{len(ref_groups)} 组"
    )


if __name__ == "__main__":
    main()
