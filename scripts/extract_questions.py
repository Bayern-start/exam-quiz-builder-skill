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
    ("多选题", ("多选题", "多项选择题", "不定项选择题")),
    ("选择题", ("选择题", "单选题", "单项选择题")),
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
    """通用解析骨架：支持章节标题、题型标题（含多选题）、编号题干、A-F 选项、答案、解析及可选元数据行。"""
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

        # 答案、解析及可选元数据行识别
        m_ans = re.match(r"^(?:【?参考答案】?|【?答案】?|答)\s*[:：]\s*(.+)$", line)
        if m_ans and cur:
            cur["answer"] = m_ans.group(1).strip()
            continue
        m_exp = re.match(r"^(?:【?详细解析】?|【?解析】?)\s*[:：]\s*(.+)$", line)
        if m_exp and cur:
            cur["explanation"] = m_exp.group(1).strip()
            continue
        m_tags = re.match(r"^(?:【?考点标签】?|【?标签】?)\s*[:：]\s*(.+)$", line)
        if m_tags and cur:
            cur["tags"] = [t.strip() for t in re.split(r"[,，、;；/]+", m_tags.group(1)) if t.strip()]
            continue
        m_kb = re.match(r"^(?:【?知识库锚点】?|【?对应考点】?)\s*[:：]\s*(.+)$", line)
        if m_kb and cur:
            raw_kb = m_kb.group(1).strip()
            if "#" in raw_kb:
                doc_id, heading_hint = raw_kb.split("#", 1)
                cur["kbAnchor"] = {"docId": doc_id.strip(), "heading": heading_hint.strip()}
            else:
                cur["kbAnchor"] = {"docId": "core", "heading": raw_kb}
            continue
        m_vg = re.match(r"^(?:【?同类变式】?|【?变式组】?)\s*[:：]\s*(.+)$", line)
        if m_vg and cur:
            cur["variantGroup"] = m_vg.group(1).strip()
            continue

        # 选项行识别（支持单选与多选，支持同行多选项或每行一选项）
        if cur and current_type in ("选择题", "多选题") and re.match(r"^[A-F][.、．)）]\s*", line):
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


def normalize_stem_for_compare(text: str, mask_numbers: bool = False) -> str:
    s = re.sub(r"<[^>]+>", "", str(text or ""))
    if mask_numbers:
        s = re.sub(r"\d+(?:\.\d+)?", "#", s)
    s = re.sub(r"[\s，。、；：！？（）()\[\]【】“”\"'`·,.?!;:/\\-]+", "", s).lower()
    return s


def char_bigrams(s: str) -> set[str]:
    if len(s) < 2:
        return {s} if s else set()
    return {s[i : i + 2] for i in range(len(s) - 1)}


def detect_duplicates_and_variants(
    questions: list[dict], sim_threshold: float = 0.72, assign_groups: bool = True
) -> tuple[list[tuple[int, int, str]], list[list[int]]]:
    """检测完全重题与高相似变式题簇，并可自动回填 variantGroup。"""
    exact_map: dict[str, list[int]] = defaultdict(list)
    exact_dups: list[tuple[int, int, str]] = []
    norm_entries: list[tuple[int, str, set[str]]] = []

    for idx, q in enumerate(questions):
        qid = q.get("id", idx + 1)
        exact_key = normalize_stem_for_compare(q.get("question", ""), mask_numbers=False)
        if len(exact_key) >= 10:
            if exact_map[exact_key]:
                exact_dups.append((exact_map[exact_key][0], qid, exact_key[:40]))
            exact_map[exact_key].append(qid)

        masked = normalize_stem_for_compare(q.get("question", ""), mask_numbers=True)
        if len(masked) >= 12:
            norm_entries.append((idx, masked, char_bigrams(masked)))

    # Union-Find 聚类高相似变式题
    parent = list(range(len(questions)))

    def find(x: int) -> int:
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def union(a: int, b: int):
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[rb] = ra

    for i in range(len(norm_entries)):
        idx_a, str_a, bg_a = norm_entries[i]
        len_a = len(str_a)
        for j in range(i + 1, len(norm_entries)):
            idx_b, str_b, bg_b = norm_entries[j]
            # 长度差距过大直接剪枝
            if min(len_a, len(str_b)) / max(len_a, len(str_b)) < 0.65:
                continue
            inter = len(bg_a & bg_b)
            union_sz = len(bg_a | bg_b)
            if union_sz > 0 and (inter / union_sz) >= sim_threshold:
                union(idx_a, idx_b)

    clusters_by_root: dict[int, list[int]] = defaultdict(list)
    for idx in range(len(questions)):
        clusters_by_root[find(idx)].append(idx)

    variant_clusters: list[list[int]] = []
    vg_seq = 0
    for members in clusters_by_root.values():
        if len(members) < 2:
            continue
        qids = [questions[i].get("id") for i in members]
        variant_clusters.append(qids)
        if assign_groups:
            existing = next((questions[i].get("variantGroup") for i in members if questions[i].get("variantGroup")), None)
            if not existing:
                vg_seq += 1
                existing = f"vg_{vg_seq:03d}"
            for i in members:
                if not questions[i].get("variantGroup"):
                    questions[i]["variantGroup"] = existing

    return exact_dups, variant_clusters


def audit_questions(
    questions: list[dict],
    exact_dups: list[tuple[int, int, str]],
    variant_clusters: list[list[int]],
    audit_out: Path | None = None,
) -> list[str]:
    """交叉复核答案格式、疑似原稿笔误、结构化解析覆盖率，并可选导出复核报告。"""
    warnings: list[str] = []
    structured_cnt = 0
    tagged_cnt = 0
    anchored_cnt = 0

    for q in questions:
        qid = q.get("id")
        qtype = str(q.get("type", ""))
        ans = str(q.get("answer", "")).strip()
        exp = str(q.get("explanation", "")).strip()
        stem = str(q.get("question", "")).strip()
        opts = q.get("options") or []

        if "【考查考点】" in exp and ("【核心推导】" in exp or "【题眼突破】" in exp):
            structured_cnt += 1
        if isinstance(q.get("tags"), list) and len(q["tags"]) > 0:
            tagged_cnt += 1
        if q.get("kbAnchor"):
            anchored_cnt += 1

        # 1) 单选 / 多选答案与选项前缀交叉校验
        opt_letters = set()
        for o in opts:
            m = re.match(r"^\s*([A-F])[.、．)）\s]", str(o))
            if m:
                opt_letters.add(m.group(1).upper())

        if qtype == "选择题":
            letters = re.findall(r"[A-F]", ans.upper())
            if not letters:
                warnings.append(f"id={qid} 单选题答案「{ans}」未包含 A-F 选项字母")
            elif opt_letters and letters[0] not in opt_letters:
                warnings.append(f"id={qid} 单选题答案 {letters[0]} 不在选项集合 {sorted(opt_letters)} 中")
            elif len(set(letters)) > 1 and re.fullmatch(r"[A-F、,，\s]+", ans.upper()):
                warnings.append(f"id={qid} 单选题答案含多个字母「{ans}」，请确认是否应改为「多选题」")
        elif qtype == "多选题":
            letters = sorted(set(re.findall(r"[A-F]", ans.upper())))
            if len(letters) < 2:
                warnings.append(f"id={qid} 多选题答案「{ans}」有效选项少于 2 个，请核实")
            elif opt_letters and any(ch not in opt_letters for ch in letters):
                warnings.append(f"id={qid} 多选题答案 {''.join(letters)} 包含不存在的选项")
        elif qtype == "判断题":
            if not re.search(r"[√×对错TF正确错误]", ans, re.I):
                warnings.append(f"id={qid} 判断题答案「{ans}」无法识别为对/错")

        # 2) 常见原稿笔误 / 乱码探测（例如 7.0×0^-9、U+FFFD、未闭合 $）
        combined = f"{stem}\n{ans}\n{exp}"
        if re.search(r"[×x\*]\s*0\s*(?:\^|<sup>)", combined, re.I):
            warnings.append(f"id={qid} 检测到疑似科学计数法笔误（如 ×0^-n 漏写 10），请人工复核")
        if "\ufffd" in combined:
            warnings.append(f"id={qid} 含有乱码替换符 U+FFFD")
        no_block = re.sub(r"\$\$[\s\S]*?\$\$", "", combined)
        if no_block.count("$") % 2 != 0:
            warnings.append(f"id={qid} 行内 LaTeX $ 定界符数量为奇数，请核对是否漏写配对 $")

    for q1, q2, preview in exact_dups:
        warnings.append(f"疑似完全重题：id={q1} 与 id={q2}（题干前缀：{preview}...）")

    total = max(len(questions), 1)
    print(
        f"\n=== 复习增强元数据覆盖率 ===\n"
        f"- 4 段式结构化解析：{structured_cnt}/{len(questions)} ({structured_cnt * 100 // total}%)\n"
        f"- 考点标签 tags：{tagged_cnt}/{len(questions)} ({tagged_cnt * 100 // total}%)\n"
        f"- 知识库双向锚点 kbAnchor：{anchored_cnt}/{len(questions)} ({anchored_cnt * 100 // total}%)\n"
        f"- 自动识别同类变式簇：{len(variant_clusters)} 组（重题告警 {len(exact_dups)} 对）"
    )

    if warnings:
        print(f"\n[AUDIT WARN] 发现 {len(warnings)} 条建议复核项（展示前 15 条）：")
        for w in warnings[:15]:
            print("  -", w)
    else:
        print("\n[AUDIT PASS] 答案格式、重题与常见原稿笔误交叉检查全部通过！")

    if audit_out is not None:
        lines = [
            "# 题库交叉复核与去重报告",
            "",
            f"- 题目总数：**{len(questions)}**",
            f"- 4 段式结构化解析覆盖：**{structured_cnt}/{len(questions)}**",
            f"- 考点标签 `tags` 覆盖：**{tagged_cnt}/{len(questions)}**",
            f"- 知识库双向锚点 `kbAnchor` 覆盖：**{anchored_cnt}/{len(questions)}**",
            f"- 识别同类变式簇：**{len(variant_clusters)}** 组",
            f"- 交叉复核告警：**{len(warnings)}** 条",
            "",
            "## 1. 待复核项（建议用 Python 或对照原卷逐条核验）",
            "",
        ]
        if warnings:
            lines.extend(f"- {w}" for w in warnings)
        else:
            lines.append("- 无异常告警。")
        lines.extend(["", "## 2. 自动归类的同类变式簇（`variantGroup`）", ""])
        if variant_clusters:
            for idx, qids in enumerate(variant_clusters, 1):
                lines.append(f"- 簇 {idx}：`{qids}`")
        else:
            lines.append("- 暂无高相似变式簇（也可通过共享 `tags` 在前端自动触发「练同类变式」）。")
        audit_out.parent.mkdir(parents=True, exist_ok=True)
        audit_out.write_text("\n".join(lines) + "\n", encoding="utf-8")
        print(f"已写入交叉复核报告：{audit_out}")

    return warnings


def validate_and_export(
    questions: list[dict],
    out_js: Path,
    audit_out: Path | None = None,
    auto_variants: bool = True,
) -> bool:
    """统一质检、去重变式聚类、交叉复核、终端统计并写入 questions.js。"""
    seen_ids = set()
    errors = []
    no_exp = 0
    by_ch = defaultdict(lambda: defaultdict(int))
    all_types = []

    exact_dups, variant_clusters = detect_duplicates_and_variants(
        questions, assign_groups=auto_variants
    )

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
        if q.get("type") in ("选择题", "多选题") and len(q.get("options") or []) < 2:
            errors.append(f"id={qid} {q.get('type')}选项不足 2 个")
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

    # 交叉复核 & 重题/变式报告
    audit_questions(questions, exact_dups, variant_clusters, audit_out=audit_out)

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
    ap = argparse.ArgumentParser(description="从 extracted_md/ 提取题目并生成 questions.js（含去重变式聚类与交叉复核）")
    ap.add_argument("input_dir", help="包含 Markdown 资料的目录")
    ap.add_argument("--out", default="web_app/questions.js", help="输出 questions.js 路径")
    ap.add_argument("--audit-out", default="", help="可选：输出交叉复核与重题报告路径（如 question_audit_report.md）")
    ap.add_argument("--no-auto-variants", action="store_true", help="禁用自动回填高相似题 variantGroup")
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

    audit_path = Path(args.audit_out).resolve() if args.audit_out else None
    ok = validate_and_export(
        all_q,
        Path(args.out).resolve(),
        audit_out=audit_path,
        auto_variants=not args.no_auto_variants,
    )
    raise SystemExit(0 if ok else 1)


if __name__ == "__main__":
    main()
