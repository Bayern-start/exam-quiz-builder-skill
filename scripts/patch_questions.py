#!/usr/bin/env python3
"""题库无损差量切片与补丁合并脚本（patch_questions.py）

功能：
彻底消除 AI 反复读取/重写整份大体积 web_app/questions.js（往往 200KB+）的 Token 浪费，
同时保证最终题库 100% 达到满配质量（全量 4 段式结构化解析、考点标签 tags、知识库锚点 kbAnchor）：

1. `export` 子命令：
   - 仅筛选出「缺解析 / 非 4 段式结构化解析 / 缺 tags / 缺 kbAnchor」的题目（已完整的题自动跳过，0 消耗）；
   - 按 `--batch-size`（默认 25 题）导出紧凑 JSON 批次文件（仅含必要字段），供 AI 分批补齐。

2. `merge` 子命令：
   - 读取一个或多个紧凑补丁 JSON 文件（或目录），按 `id` 无损合并回 `web_app/questions.js`；
   - 自动清理可能误混入的裸 `**` 符号、统一闭合标签检验、重跑变式聚类并执行 `node --check`；
   - 打印最新 4 段式解析 / tags / kbAnchor 覆盖率进度。
"""

import argparse
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

# 复用同目录 extract_questions.py 的统一质检与导出函数
SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from extract_questions import normalize_sub_sup, validate_and_export  # noqa: E402


def load_question_bank(js_path: Path) -> list[dict]:
    if not js_path.exists():
        raise SystemExit(f"[FAIL] 找不到题库文件：{js_path}")
    node = shutil.which("node")
    if node:
        probe = (
            "const fs=require('fs'),vm=require('vm');const sb={window:{}};"
            "vm.runInNewContext(fs.readFileSync(process.argv[1],'utf8'),sb);"
            "console.log(JSON.stringify(sb.window.QUESTION_BANK||[]));"
        )
        res = subprocess.run([node, "-e", probe, str(js_path)], capture_output=True, text=True)
        if res.returncode == 0 and res.stdout.strip():
            return json.loads(res.stdout.strip())
    raw = js_path.read_text(encoding="utf-8")
    raw = re.sub(r"^\s*window\.QUESTION_BANK\s*=\s*", "", raw).strip().rstrip(";").strip()
    return json.loads(raw)


def is_structured_explanation(exp: str) -> bool:
    s = str(exp or "").strip()
    return bool(s) and ("【考查考点】" in s) and ("【核心推导】" in s or "【题眼突破】" in s)


def needs_enrichment(q: dict, mode: str) -> list[str]:
    missing = []
    exp = str(q.get("explanation", "")).strip()
    tags = q.get("tags")
    kb = q.get("kbAnchor")

    if mode == "all":
        return ["all"]
    if mode == "missing-exp":
        if not exp:
            missing.append("explanation")
        return missing

    # 默认 incomplete 模式：检查 4 段式解析 + tags + kbAnchor（满配标准，绝不缩水）
    if not exp:
        missing.append("explanation")
    elif not is_structured_explanation(exp):
        missing.append("upgrade_4part_exp")
    if not (isinstance(tags, list) and len(tags) > 0):
        missing.append("tags")
    if not kb:
        missing.append("kbAnchor")
    return missing


def cmd_export(args) -> None:
    bank = load_question_bank(Path(args.questions_js).resolve())
    out_dir = Path(args.out_dir).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)

    # 清理旧批次文件，避免残留混淆
    for old in out_dir.glob("batch_*.json"):
        old.unlink()

    pending = []
    skipped = 0
    for q in bank:
        miss = needs_enrichment(q, args.mode)
        if not miss:
            skipped += 1
            continue
        compact = {
            "id": q["id"],
            "chapter": q.get("chapter", ""),
            "section": q.get("section", ""),
            "type": q.get("type", ""),
            "question": q.get("question", ""),
            "answer": q.get("answer", ""),
            "_missing": miss,
        }
        if q.get("options"):
            compact["options"] = q["options"]
        if str(q.get("explanation", "")).strip():
            compact["existing_explanation"] = q["explanation"]
        pending.append(compact)

    batch_size = max(1, int(args.batch_size))
    batches = [pending[i : i + batch_size] for i in range(0, len(pending), batch_size)]

    for idx, batch in enumerate(batches, 1):
        bp = out_dir / f"batch_{idx:02d}.json"
        bp.write_text(json.dumps(batch, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    print(
        f"=== 题库无损差量切片完成（mode={args.mode}） ===\n"
        f"- 题库总计：{len(bank)} 题\n"
        f"- 已达满配标准直接跳过（0 额度消耗）：{skipped} 题\n"
        f"- 待补齐/升级：{len(pending)} 题 -> 已切分为 {len(batches)} 批（每批最多 {batch_size} 题）\n"
        f"- 输出目录：{out_dir}"
    )
    if batches:
        print(
            "\n补丁 JSON 输出格式示例（每批保存为 patch_01.json，仅输出需要更新的字段）：\n"
            '  [{"id": 1, "explanation": "【考查考点】...\\n【题眼突破】...\\n【核心推导】...\\n【干扰项排雷】...", '
            '"tags": ["考点1", "考点2"], "kbAnchor": {"docId": "summary", "heading": "对应小节标题"}}]'
        )


def load_patches(patch_inputs: list[str]) -> list[dict]:
    patches: list[dict] = []
    for raw_p in patch_inputs:
        p = Path(raw_p).resolve()
        files = sorted(p.glob("*.json")) if p.is_dir() else [p]
        for f in files:
            data = json.loads(f.read_text(encoding="utf-8"))
            if isinstance(data, dict) and isinstance(data.get("patches"), list):
                items = data["patches"]
            elif isinstance(data, list):
                items = data
            else:
                raise SystemExit(f"[FAIL] 补丁文件 {f} 格式须为 JSON 数组或含 patches 数组的对象")
            patches.extend(items)
    return patches


def sanitize_explanation(text: str) -> str:
    # 防止补丁中误带裸 Markdown ** 粗体星号
    s = re.sub(r"\*\*([^*\n]+)\*\*", r"\1", str(text or "").strip())
    return normalize_sub_sup(s)


def cmd_merge(args) -> None:
    q_path = Path(args.questions_js).resolve()
    bank = load_question_bank(q_path)
    by_id = {q["id"]: q for q in bank}

    patches = load_patches(args.patches)
    updated_ids = set()
    unknown_ids = []
    allowed_fields = ("explanation", "tags", "kbAnchor", "variantGroup", "answer", "question", "options", "type")

    for item in patches:
        qid = item.get("id")
        if qid not in by_id:
            unknown_ids.append(qid)
            continue
        target = by_id[qid]
        changed = False
        for k in allowed_fields:
            if k not in item:
                continue
            val = item[k]
            if val is None or (isinstance(val, str) and not val.strip() and not args.allow_empty):
                continue
            if k == "explanation":
                val = sanitize_explanation(val)
            elif k in ("question", "answer"):
                val = normalize_sub_sup(str(val).strip())
            elif k == "options" and isinstance(val, list):
                val = [normalize_sub_sup(str(o).strip()) for o in val if str(o).strip()]
            target[k] = val
            changed = True
        if changed:
            updated_ids.add(qid)

    print(f"已应用补丁：更新 {len(updated_ids)} 题" + (f"（忽略未知 ID：{unknown_ids[:10]}）" if unknown_ids else ""))

    audit_path = Path(args.audit_out).resolve() if args.audit_out else None
    ok = validate_and_export(bank, q_path, audit_out=audit_path, auto_variants=not args.no_auto_variants)
    raise SystemExit(0 if ok else 1)


def main():
    ap = argparse.ArgumentParser(description="题库无损差量切片与补丁合并工具（节省大文件上下文 Token）")
    sub = ap.add_subparsers(dest="cmd", required=True)

    p_exp = sub.add_parser("export", help="导出待补解析/标签/锚点的紧凑分批 JSON")
    p_exp.add_argument("questions_js", help="目标 web_app/questions.js 路径")
    p_exp.add_argument("--out-dir", default="scratch/q_batches", help="批次 JSON 输出目录")
    p_exp.add_argument("--batch-size", type=int, default=25, help="每批题数（默认 25）")
    p_exp.add_argument(
        "--mode",
        choices=["incomplete", "missing-exp", "all"],
        default="incomplete",
        help="筛选范围：incomplete（缺 4 段式解析/tags/kbAnchor，默认）| missing-exp（仅空解析）| all",
    )
    p_exp.set_defaults(func=cmd_export)

    p_mrg = sub.add_parser("merge", help="将补丁 JSON 无损合并回 web_app/questions.js 并全量质检")
    p_mrg.add_argument("questions_js", help="目标 web_app/questions.js 路径")
    p_mrg.add_argument("patches", nargs="+", help="补丁 JSON 文件或包含补丁 JSON 的目录")
    p_mrg.add_argument("--audit-out", default="", help="可选：输出交叉复核报告路径")
    p_mrg.add_argument("--allow-empty", action="store_true", help="允许空字符串覆盖原字段")
    p_mrg.add_argument("--no-auto-variants", action="store_true", help="禁用自动变式聚类回填")
    p_mrg.set_defaults(func=cmd_merge)

    args = ap.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
