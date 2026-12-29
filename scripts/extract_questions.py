#!/usr/bin/env python3
"""通用 Markdown 题库提取与质检骨架脚本（extract_questions.py）

功能：
1. 读取 extracted_md/ 下的 Markdown 文档，按章/小节/题型提取题目；
2. 统一 Unicode 上下标为闭合 <sub>/<sup> 标签；
3. 输出前端可直接加载的 questions.js（window.QUESTION_BANK = [...]）；
4. 终端打印「按章 × 题型」统计表并执行全量质量校验（0 重复 ID、0 空答案、0 残缺选项、0 未闭合标签）。

说明：不同课程资料的题号、答案位置排版差异较大；运行本脚本可直接解析标准格式，
也可针对新科目调整 parse_markdown_file() 规则后再运行内置的 validate_and_export() 做统一质检。
"""

import argparse
import json
import re
import subprocess
from collections import defaultdict
from pathlib import Path

SUB_MAP = str.maketrans("₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎ₐₑₒₓₔ", "0123456789+-=()aeoxe")
SUP_MAP = str.maketrans("⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿⁱ", "0123456789+-=()ni")

TYPE_HEADING_MAP = [
    ("选择题", ("选择题", "单选题", "单项选择题", "多项选择题")),
    ("判断题", ("判断题", "是非题", "正误判断")),
    ("填空题", ("填空题", "完成并配平", "补全")),
    ("计算题", ("计算题", "求解题", "证明题", "综合题", "分析计算")),
    ("简答题", ("简答题", "问答题", "名词解释")),
    ("论述题", ("论述题", "材料分析题", "案例分析题")),
]


def normalize_sub_sup(text: str) -> str:
    """将常见 Unicode 上下标转为闭合 HTML <sub>/<sup> 标签。"""
    text = re.sub(r"[₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎ₐₑₒₓₔ]+", lambda m: f"<sub>{m.group(0).translate(SUB_MAP)}</sub>", text)
    text = re.sub(r"[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿⁱ]+", lambda m: f"<sup>{m.group(0).translate(SUP_MAP)}</sup>", text)
    return text


def detect_type_heading(line: str) -> str | None:
    cleaned = re.sub(r"^[#*一二三四五六七八九十\d、.\s【】\[\]()（）]+", "", line).strip()
    for canonical, aliases in TYPE_HEADING_MAP:
        if any(cleaned.startswith(a) for a in aliases):
            return canonical
    return None


def parse_markdown_file(md_path: Path, start_id: int) -> list[dict]:
    """通用解析骨架：支持章节标题、题型标题、编号题干、A-D 选项、答案与解析行。"""
    text = md_path.read_text(encoding="utf-8")
    chapter = md_path.stem
    section = "综合练习"
    current_type = "选择题"
    items: list[dict] = []
    cur: dict | None = None

    def flush():
        nonlocal cur
        if cur and cur["question"].strip():
            cur["question"] = normalize_sub_sup(cur["question"].strip())
            cur["options"] = [normalize_sub_sup(o.strip()) for o in cur["options"] if o.strip()]
            cur["answer"] = normalize_sub_sup(cur["answer"].strip())
            cur["explanation"] = normalize_sub_sup(cur["explanation"].strip())
            items.append(cur)
        cur = None

    for raw in text.splitlines():
        line = raw.strip()
        if not line:
            continue

        # 章节 / 小节标题识别
        if re.match(r"^#\s+", line):
            flush()
            chapter = re.sub(r"^#+\s+", "", line).strip()
            continue
        if re.match(r"^##\s+", line):
            flush()
            heading = re.sub(r"^#+\s+", "", line).strip()
            t = detect_type_heading(heading)
            if t:
                current_type = t
            else:
                section = heading
            continue
        t_head = detect_type_heading(line) if len(line) <= 24 else None
        if t_head:
            flush()
            current_type = t_head
            continue

        # 答案与解析行识别
        m_ans = re.match(r"^(?:【?参考答案】?|【?答案】?|答)\s*[:：]\s*(.+)$", line)
        if m_ans and cur:
            cur["answer"] = m_ans.group(1).strip()
            continue
        m_exp = re.match(r"^(?:【?详细解析】?|【?解析】?)\s*[:：]\s*(.+)$", line)
        if m_exp and cur:
            cur["explanation"] = m_exp.group(1).strip()
            continue

        # 选项行识别（支持同行多选项或每行一选项）
        if cur and current_type == "选择题" and re.match(r"^[A-F][.、．)）]\s*", line):
            split_opts = re.split(r"(?=\b[A-F][.、．)）]\s*)", line)
            for opt in split_opts:
                opt = opt.strip()
                if opt:
                    opt = re.sub(r"^([A-F])[、．)）]\s*", r"\1. ", opt)
                    cur["options"].append(opt)
            continue

        # 新题目开始（如 1. / 1、 / （1））
        m_q = re.match(r"^(?:\d+[.、．]|[(（]\d+[)）])\s*(.+)$", line)
        if m_q:
            flush()
            cur = {
                "id": start_id + len(items),
                "chapter": chapter,
                "section": section,
                "type": current_type,
                "question": m_q.group(1).strip(),
                "options": [],
                "answer": "",
                "explanation": "",
            }
            continue

        # 延续上一题题干或解析
        if cur:
            if cur["explanation"]:
                cur["explanation"] += "\n" + line
            elif cur["answer"]:
                cur["answer"] += "\n" + line
            else:
                cur["question"] += "\n" + line

    flush()
    return items


def check_balanced_tags(text: str) -> list[str]:
    errs = []
    for tag in ("sub", "sup", "table"):
        opens = len(re.findall(rf"<{tag}(?:\s[^>]*)?>", text, re.I))
        closes = len(re.findall(rf"</{tag}>", text, re.I))
        if opens != closes:
            errs.append(f"<{tag}> 开闭不配对 ({opens} vs {closes})")
    return errs


def validate_and_export(questions: list[dict], out_js: Path) -> bool:
    """统一质检、终端统计并写入 questions.js。"""
    seen_ids = set()
    errors = []
    no_exp = 0
    by_ch = defaultdict(lambda: defaultdict(int))
    all_types = []

    required = ("id", "chapter", "section", "type", "question", "options", "answer", "explanation")
    for idx, q in enumerate(questions, 1):
        for k in required:
            if k not in q:
                errors.append(f"第 {idx} 题缺少必填字段：{k}")
        qid = q.get("id")
        if qid in seen_ids:
            errors.append(f"重复题目 id={qid}")
        seen_ids.add(qid)
        if not str(q.get("question", "")).strip():
            errors.append(f"id={qid} 题干为空")
        if not str(q.get("answer", "")).strip():
            errors.append(f"id={qid} 答案为空")
        if q.get("type") == "选择题" and len(q.get("options") or []) < 2:
            errors.append(f"id={qid} 选择题选项不足 2 个")
        if not str(q.get("explanation", "")).strip():
            no_exp += 1
        elif "**" in str(q.get("explanation", "")):
            errors.append(f"id={qid} 解析中残留未渲染的 Markdown ** 符号")
        for field in ("question", "answer", "explanation"):
            for err in check_balanced_tags(str(q.get(field, ""))):
                errors.append(f"id={qid} {field} {err}")

        ch = q.get("chapter", "未分类")
        tp = q.get("type", "其他")
        if tp not in all_types:
            all_types.append(tp)
        by_ch[ch][tp] += 1
        by_ch[ch]["__total__"] += 1

    # 写出 questions.js
    payload = "window.QUESTION_BANK = " + json.dumps(questions, ensure_ascii=False, indent=2) + ";\n"
    out_js.parent.mkdir(parents=True, exist_ok=True)
    out_js.write_text(payload, encoding="utf-8")

    # 终端汇总表
    print("\n=== 各章提取题量统计（核对防漏题） ===")
    header = ["章节", "总计"] + all_types
    print(" | ".join(header))
    print("-" * 72)
    grand = defaultdict(int)
    for ch, cnts in by_ch.items():
        row = [ch, str(cnts["__total__"])] + [str(cnts.get(t, 0)) for t in all_types]
        grand["__total__"] += cnts["__total__"]
        for t in all_types:
            grand[t] += cnts.get(t, 0)
        print(" | ".join(row))
    print("-" * 72)
    print(" | ".join(["合计", str(grand["__total__"])] + [str(grand.get(t, 0)) for t in all_types]))
    print(f"\n已写入：{out_js}（共 {len(questions)} 题，缺少解析：{no_exp} 题）")

    # 若系统有 node，校验 JS 语法
    try:
        res = subprocess.run(["node", "--check", str(out_js)], capture_output=True, text=True)
        if res.returncode != 0:
            errors.append(f"JS 语法错误：{res.stderr.strip()}")
    except FileNotFoundError:
        pass

    if errors:
        print(f"\n[FAIL] 发现 {len(errors)} 处质检问题（展示前 20 条）：")
        for e in errors[:20]:
            print("  -", e)
        return False

    print("[PASS] 题库全量质检通过！")
    if no_exp > 0:
        print(f"[WARN] 有 {no_exp} 道题暂缺解析，建议在第 3 步补齐至 100% 覆盖。")
    return True


def main():
    ap = argparse.ArgumentParser(description="从 extracted_md/ 提取题目并生成 questions.js")
    ap.add_argument("input_dir", help="包含 Markdown 资料的目录")
    ap.add_argument("--out", default="web_app/questions.js", help="输出 questions.js 路径")
    args = ap.parse_args()

    md_dir = Path(args.input_dir).resolve()
    md_files = sorted(md_dir.glob("*.md"))
    if not md_files:
        print(f"[FAIL] 未在 {md_dir} 找到 .md 文件")
        raise SystemExit(1)

    all_q: list[dict] = []
    for mf in md_files:
        parsed = parse_markdown_file(mf, start_id=len(all_q) + 1)
        all_q.extend(parsed)

    ok = validate_and_export(all_q, Path(args.out).resolve())
    raise SystemExit(0 if ok else 1)


if __name__ == "__main__":
    main()
