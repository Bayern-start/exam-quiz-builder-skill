#!/usr/bin/env python3
"""刷题网站功能对齐与回归检测脚本（verify_parity.py）

严格对照 references/feature_baseline.md 执行 4 大维度自动检测并输出 parity_report.md：
1. 功能基线静态校验（F01–F27 全项 DOM/CSS/JS 锚点与相对路径校验）
2. 去残留与纯净度校验（拦截未受邀的旧节日词与旧化学学科硬编码）
3. 题库与数据健康校验（JS 语法、8 字段完整性、ID 唯一、选项/标签闭合、知识库注入）
4. 多视口运行态冒烟测试（Playwright 自动测试 手机 375×812 / 平板竖屏 820×1180 /
   平板横屏 1180×820 / 电脑 1280×800 零溢出、零控制台报错及全流程交互；无 Playwright 自动降级）

退出码：存在任意 [FAIL] 返回 1（强制修复后重跑），全部通过返回 0。
"""

import argparse
import functools
import http.server
import json
import os
import re
import shutil
import socketserver
import subprocess
import sys
import threading
from datetime import datetime
from pathlib import Path

HOLIDAY_RESIDUE_PATTERNS = [
    r"圣诞",
    r"christmas",
    r"\bxmas\b",
    r"冬日暖雪",
    r"壁炉夜空",
    r"壁炉",
    r"松柏绿",
    r"冬青叶",
    r"彩灯串",
    r"好运树",
    r"🎅",
    r"🎄",
    r"🦌",
]

CHEM_RESIDUE_PATTERNS = [
    r"无机与分析化学",
    r"ChemExamB",
    r"chem_exam_b",
    r"摩尔质量",
    r"酸碱滴定",
    r"沉淀分离",
    r"配位平衡",
    r"双指示剂",
]


class CheckResult:
    def __init__(self, code: str, category: str, title: str, status: str, detail: str):
        self.code = code
        self.category = category
        self.title = title
        self.status = status  # PASS | FAIL | WARN | MANUAL
        self.detail = detail


def read_text(path: Path) -> str:
    return path.read_text(encoding="utf-8", errors="replace") if path.exists() else ""


def check_static_baseline(web_dir: Path, results: list[CheckResult]) -> None:
    html = read_text(web_dir / "index.html")
    css = read_text(web_dir / "style.css")
    app = read_text(web_dir / "app.js")
    cfg = read_text(web_dir / "site.config.js")
    manifest = read_text(web_dir / "manifest.json")
    combined_js = app + "\n" + html

    def add(code: str, title: str, ok: bool, detail_ok: str, detail_fail: str, warn_only: bool = False):
        status = "PASS" if ok else ("WARN" if warn_only else "FAIL")
        results.append(CheckResult(code, "功能基线", title, status, detail_ok if ok else detail_fail))

    # F01: 四大主视图
    views = ['id="view-study"', 'id="view-exam"', 'id="view-knowledge"', 'id="view-dashboard"']
    missing_views = [v for v in views if v not in html]
    add("F01", "四大主视图与 Tab 切换", not missing_views and "function switchView" in combined_js,
        "四大视图与 switchView 完整存在", f"缺失视图或切换函数：{missing_views}")

    # F02: 语义化 CSS 变量与深浅双主题
    sem_vars = ["--bg-page", "--bg-surface", "--text-main", "--primary", "--danger", "--accent"]
    missing_vars = [v for v in sem_vars if v not in css]
    has_dark = '[data-theme="dark"]' in css and "btnThemeToggle" in html
    add("F02", "语义化主题变量与深浅双模式", not missing_vars and has_dark,
        "语义化 CSS 变量与浅/深色切换齐全", f"缺失变量或深色模式：{missing_vars}")

    # F03: iPad / 移动端 PWA 元标签
    pwa_tokens = [
        "viewport-fit=cover",
        "apple-mobile-web-app-capable",
        "apple-mobile-web-app-status-bar-style",
        "apple-mobile-web-app-title",
        "theme-color",
    ]
    missing_pwa = [t for t in pwa_tokens if t not in html]
    has_manifest = (web_dir / "manifest.json").exists() and '"display": "standalone"' in manifest
    add("F03", "iPad/移动端 PWA 与全屏标签", not missing_pwa and has_manifest,
        "viewport / apple-mobile-web-app / manifest.json / icon 配置完整",
        f"缺失 PWA 项：{missing_pwa}，manifest={has_manifest}")

    # F04: 多设备响应式断点（手机/平板/电脑）
    bp_ok = all(k in css for k in ("max-width: 1220px", "max-width: 959px", "max-width: 640px", "overflow-x: clip"))
    mobile_tabs_ok = ".tab-txt { display: inline; }" in css
    dock_collapse_ok = "btnDockCollapse" in html and "dock-collapse-btn" in css and "body:not(.view-study)" in css
    add("F04", "手机/平板/电脑全端响应式与折叠工具栏", bp_ok and mobile_tabs_ok and dock_collapse_ok,
        "三端断点、手机端带文字四标签与悬浮栏收起机制均完整",
        f"断点={bp_ok}, 手机标签={mobile_tabs_ok}, 悬浮栏收起={dock_collapse_ok}")

    # F05: 相对路径与本地资源完整性
    abs_refs = re.findall(r'(?:src|href)=["\'](?:file://|/[A-Za-z0-9_]|[A-Za-z]:\\)[^"\']*["\']', html)
    local_refs = re.findall(r'(?:src|href)=["\'](\./[^"\'?#]+)["\']', html)
    missing_files = [r for r in local_refs if not (web_dir / r[2:]).exists()]
    add("F05", "全相对路径与本地资源完整性", not abs_refs and not missing_files,
        f"全部 {len(local_refs)} 个相对资源均存在且无绝对路径",
        f"绝对路径={abs_refs}，缺失文件={missing_files}")

    # F06: 多维筛选器与章节树
    filter_ids = ["studySearchInput", "btnClearSearch", "typeChipGroup", "statusChipGroup", "chapterTree", "btnSelectAllCh", "btnClearAllCh"]
    miss_f = [x for x in filter_ids if x not in html]
    add("F06", "多维筛选与章节小节树", not miss_f, "搜索/题型/状态/章节树控件完整", f"缺失：{miss_f}")

    # F07 & F08: 三种模式 + 错题连对 2 次移出
    modes_ok = all(m in html for m in ('data-mode="practice"', 'data-mode="recite"', 'data-mode="wrong_clear"'))
    wrong_clear_ok = "clearStreak >= 2" in combined_js and "recordOutcome" in combined_js
    add("F07-08", "三模式与错题连对 2 次自动移出", modes_ok and wrong_clear_ok,
        "刷题/背题/消灭错题与连对 2 次移出逻辑完整", f"modes={modes_ok}, clearStreak>=2={wrong_clear_ok}")

    # F09 & F10: 作答回显/重做、SOP提示、三档自评
    ans_ok = all(k in combined_js for k in ("lastChoice", "btnRedoQuestion", "btnShowSopHint", "self-rate-row"))
    add("F09-10", "作答回显/重做与主观题 SOP+自评", ans_ok,
        "选项回显、重做本题、SOP 提示与三档自评均存在", "缺少作答回显/重做或主观题自评钩子")

    # F11: 底部常驻 5 键与题号弹窗
    bar_ids = ["studyBottomBar", "btnPrevQ", "btnToggleAnswer", "btnFavQ", "btnQuickScratch", "btnNextQ", "btnOpenQNav", "qNavModal"]
    miss_bar = [x for x in bar_ids if x not in html]
    add("F11", "底部常驻操作栏与题号跳转弹窗", not miss_bar, "底部 5 键与题号网格跳转弹窗完整", f"缺失：{miss_bar}")

    # F12 & F13: 题干圈画 + 解析圈画（持久化）
    stem_ok = all(k in combined_js for k in ("btnStemDrawToggle", "stemDrawCanvas", "stemMarks"))
    exp_ok = all(k in combined_js for k in ("btnExpDrawToggle", "expDrawCanvas", "expMarks"))
    add("F12-13", "题干与解析直接绘画写字圈画（持久）", stem_ok and exp_ok,
        "题干圈画与解析圈画共用矢量批注引擎并持久化", f"stem={stem_ok}, exp={exp_ok}")

    # F14: 单题无限手写笔记 + 文字笔记
    hn_ok = all(k in combined_js for k in ("handNoteBox", "hnCanvas", "hn-hud", "qNoteInput", "mountInfiniteCanvasBoard"))
    add("F14", "单题无限拖动缩放手写笔记 + 文字笔记", hn_ok,
        "无限手写画板、HUD 导航、全屏写与文字笔记双模式完整", "缺少单题无限手写或文字笔记钩子")

    # F15-F19: 模拟考场全链路（含无限手写作答与考后缩略预览）
    exam_tokens = ["startNewExam", "sampleWeighted", "examTimerText", "sheet-grid", "examHandBox", "renderCompactStrokesPreview", "exam-ch-row", "btnAddWrongBatch", "serializeExam"]
    miss_ex = [t for t in exam_tokens if t not in combined_js]
    add("F15-19", "模拟考场全流程（含手写作答/预览/续考）", not miss_ex,
        "权重组卷、倒计时、答题卡、主观题无限手写/预览、诊断报告与续考齐全", f"缺失：{miss_ex}")

    # F20-F21: 知识库 & 复习看板
    kb_ok = all(k in combined_js for k in ("kbDocSwitch", "kbTocList", "kbSearchInput", "kbSearchNav", "markdownToHtmlWithToc"))
    dash_ok = all(k in combined_js for k in ("dashboardContainer", "kpi-grid", "ch-progress-row", "wrong-bar-row", "btnAttackWeakest"))
    add("F20-21", "知识库（目录+高亮搜索）与复习看板", kb_ok and dash_ok,
        "知识库与复习看板核心能力完整", f"kb={kb_ok}, dashboard={dash_ok}")

    # F22-F24: 右侧悬浮工具栏 + 全屏无限草稿纸 + 滚动锁
    dock_ok = all(k in html for k in ("toolDock", "toolDrawer", "scratchOverlay", "scratchCanvas", "btnScratchSaveToNote", "btnScratchMoreSpace"))
    lock_ok = "scroll-locked" in css and "scroll-locked" in combined_js
    add("F22-24", "悬浮工具栏、无限草稿纸与滚动锁定", dock_ok and lock_ok,
        "工具抽屉、无限草稿纸、存入本题笔记与滚动锁定完整", f"dock={dock_ok}, scroll-locked={lock_ok}")

    # F25-F26: 双重本地持久化 + 独立前缀 + 诊断与双重备份
    persist_ok = all(k in combined_js for k in ("indexedDB", "localStorage", "navigator.storage.persist", "pagehide", "visibilitychange", "STORAGE_PREFIX"))
    backup_ok = all(k in html for k in ("saveStatusBadge", "storageDiagCard", "btnExportJson", "inputImportJson", "btnCopyBackupCode", "btnRestoreBackupCode", "btnResetProgress"))
    cfg_prefix_ok = "storagePrefix" in cfg
    add("F25-26", "双重持久化、独立存储前缀与诊断/备份", persist_ok and backup_ok and cfg_prefix_ok,
        "IndexedDB + localStorage 镜像、独立 storagePrefix、诊断卡与 JSON/文本备份码完整",
        f"persist={persist_ok}, backup={backup_ok}, cfgPrefix={cfg_prefix_ok}")

    # F27: 左右滑动切题防误触与键盘快捷键
    gesture_ok = "bindSwipeNavigation" in combined_js and "ArrowLeft" in combined_js and "ArrowRight" in combined_js
    add("F27", "左右滑动切题隔离与键盘快捷键", gesture_ok,
        "滑动切题隔离逻辑与 ArrowLeft/ArrowRight 快捷键完整", "缺少滑动切题或键盘快捷键绑定")

    # F28: 多选题支持 + 考点标签 + 题库↔知识库锚点跳转 + 同类变式专练
    f28_ok = all(k in combined_js for k in ("isMultiChoiceType", "btnJumpKbAnchor", "btnPracticeVariants", "findVariantIds", "jumpToKnowledgeAnchor"))
    add("F28", "多选题、考点锚点联动与同类变式专练", f28_ok,
        "多选题判分、考点标签检索、知识库双向锚点跳转与同类变式专练均完整", "缺少多选题或锚点/变式联动钩子")

    # F29: 轻量间隔重复复习队列 + 错因归类与看板错因诊断
    f29_ok = all(k in combined_js for k in ("chipStatusDue", "isQuestionDueForReview", "data-err-reason", "data-jump-reason")) and "errorReasons" in cfg
    add("F29", "间隔重复待复习队列与错因归类诊断", f29_ok,
        "⏰ 待复习队列、错因一键归类胶囊与看板错因分布诊断均完整", "缺少待复习队列或错因诊断钩子")

    # F30: 知识库挖空背诵模式（Active Recall）
    f30_ok = all(k in combined_js for k in ("btnKbClozeToggle", "btnKbClozeRevealAll", "kbClozeBanner", "applyKbClozeUI")) and "cloze-mode" in css
    add("F30", "知识库挖空背诵模式（Active Recall）", f30_ok,
        "知识库挖空遮盖、点击揭晓与全部显示切换均完整", "缺少知识库挖空背诵模式钩子或样式")

    # F31: 个人考前急救册一键导出（打印 / PDF）
    f31_ok = all(k in combined_js for k in ("btnPrintCheatSheet", "exportCheatSheet", "renderOverlayStrokesToDataUrl"))
    add("F31", "个人考前急救册打印 / 存 PDF 导出", f31_ok,
        "考前急救册汇总导出（含手写笔记与题干/解析圈画图渲染）完整", "缺少考前急救册导出功能")


def check_purity(web_dir: Path, allow_holiday: bool, allow_chem: bool, strict_prefix: bool, results: list[CheckResult]) -> None:
    scan_files = ["index.html", "style.css", "app.js", "site.config.js", "manifest.json", "icon.svg"]
    holiday_hits = []
    chem_hits = []

    for fname in scan_files:
        p = web_dir / fname
        if not p.exists():
            continue
        txt = read_text(p)
        for pat in HOLIDAY_RESIDUE_PATTERNS:
            m = re.search(pat, txt, re.I)
            if m:
                holiday_hits.append(f"{fname}:{m.group(0)}")
        for pat in CHEM_RESIDUE_PATTERNS:
            m = re.search(pat, txt, re.I)
            if m:
                chem_hits.append(f"{fname}:{m.group(0)}")

    if holiday_hits:
        st = "WARN" if allow_holiday else "FAIL"
        results.append(CheckResult(
            "P01", "纯净度校验", "去旧节日元素残留检查", st,
            f"检测到节日相关词（{'已通过 --allow-holiday 放行' if allow_holiday else '需清除'}）：{', '.join(holiday_hits[:10])}"
        ))
    else:
        results.append(CheckResult("P01", "纯净度校验", "去旧节日元素残留检查", "PASS", "0 处圣诞/旧节日硬编码残留"))

    if chem_hits:
        st = "WARN" if allow_chem else "FAIL"
        results.append(CheckResult(
            "P02", "纯净度校验", "去旧化学学科残留检查", st,
            f"检测到旧化学硬编码词（{'已通过 --allow-chem 放行' if allow_chem else '需清除'}）：{', '.join(chem_hits[:10])}"
        ))
    else:
        results.append(CheckResult("P02", "纯净度校验", "去旧化学学科残留检查", "PASS", "0 处旧化学学科硬编码残留"))

    cfg_txt = read_text(web_dir / "site.config.js")
    m_pref = re.search(r'storagePrefix\s*:\s*["\']([^"\']+)["\']', cfg_txt)
    prefix = m_pref.group(1) if m_pref else ""
    if not prefix or not re.match(r"^[A-Za-z0-9_-]{3,64}$", prefix):
        results.append(CheckResult("P03", "纯净度校验", "独立 storagePrefix 规范校验", "FAIL", f"无效的 storagePrefix：{prefix!r}"))
    elif prefix == "demo_course_quiz_v1":
        st = "FAIL" if strict_prefix else "WARN"
        results.append(CheckResult(
            "P03", "纯净度校验", "独立 storagePrefix 规范校验", st,
            "当前仍使用模板演示前缀 demo_course_quiz_v1（正式建站请改为本科目唯一前缀）"
        ))
    else:
        results.append(CheckResult("P03", "纯净度校验", "独立 storagePrefix 规范校验", "PASS", f"已配置独立前缀：{prefix}"))


def check_data_health(web_dir: Path, results: list[CheckResult]) -> None:
    node = shutil.which("node")
    js_files = ["site.config.js", "questions.js", "knowledge.js", "app.js"]

    if not node:
        results.append(CheckResult("D01", "数据健康", "JS 语法与数据结构校验", "WARN", "未检测到 node，跳过 JS 语法与运行时数据解析"))
        return

    syntax_errs = []
    for jf in js_files:
        p = web_dir / jf
        if not p.exists():
            syntax_errs.append(f"缺少 {jf}")
            continue
        r = subprocess.run([node, "--check", str(p)], capture_output=True, text=True)
        if r.returncode != 0:
            syntax_errs.append(f"{jf}: {r.stderr.strip().splitlines()[0]}")

    results.append(CheckResult(
        "D01", "数据健康", "全量 JS 文件语法校验",
        "PASS" if not syntax_errs else "FAIL",
        "4 个核心 JS 文件均通过 node --check" if not syntax_errs else "；".join(syntax_errs),
    ))

    # 在沙盒 Node VM 中加载配置、题库、知识库做深度结构体检
    probe_js = r"""
const fs = require('fs');
const vm = require('vm');
const path = require('path');
const dir = process.argv[1];
const sandbox = { window: {} };
for (const f of ['site.config.js', 'questions.js', 'knowledge.js']) {
  vm.runInNewContext(fs.readFileSync(path.join(dir, f), 'utf8'), sandbox, { filename: f });
}
const cfg = sandbox.window.SITE_CONFIG || {};
const bank = sandbox.window.QUESTION_BANK;
const kb = sandbox.window.SITE_KNOWLEDGE || {};
const errs = [];
const warns = [];

if (!Array.isArray(bank) || bank.length === 0) {
  errs.push('QUESTION_BANK 为空或非数组');
} else {
  const seen = new Set();
  const req = ['id','chapter','section','type','question','options','answer','explanation'];
  let noExp = 0;
  let badBold = 0;
  let unclosed = 0;
  for (let i = 0; i < bank.length; i++) {
    const q = bank[i];
    for (const k of req) {
      if (!(k in q)) errs.push(`第${i+1}题缺字段:${k}`);
    }
    if (seen.has(q.id)) errs.push(`重复id:${q.id}`);
    seen.add(q.id);
    if (!String(q.question || '').trim()) errs.push(`id=${q.id}题干为空`);
    if (!String(q.answer || '').trim()) errs.push(`id=${q.id}答案为空`);
    if ((q.type === '选择题' || q.type === '多选题') && (!Array.isArray(q.options) || q.options.length < 2)) {
      errs.push(`id=${q.id}${q.type}选项不足`);
    }
    if (!String(q.explanation || '').trim()) noExp++;
    if (String(q.explanation || '').includes('**')) badBold++;
    for (const field of ['question','answer','explanation']) {
      const s = String(q[field] || '');
      for (const tag of ['sub','sup','table']) {
        const o = (s.match(new RegExp(`<${tag}(?:\\s[^>]*)?>`, 'gi')) || []).length;
        const c = (s.match(new RegExp(`</${tag}>`, 'gi')) || []).length;
        if (o !== c) unclosed++;
      }
    }
  }
  if (badBold > 0) errs.push(`有 ${badBold} 题解析残留未渲染的 ** 星号`);
  if (unclosed > 0) errs.push(`有 ${unclosed} 处未闭合 <sub>/<sup>/<table> 标签`);
  if (noExp > 0) warns.push(`有 ${noExp}/${bank.length} 题暂缺解析`);
}

const docTabs = Array.isArray(cfg.knowledgeDocs) ? cfg.knowledgeDocs : [];
for (const dt of docTabs) {
  const doc = kb.docs && kb.docs[dt.id];
  if (!doc || !String(doc.content || '').trim()) {
    errs.push(`知识库缺少或内容为空：docs.${dt.id}`);
  }
}
if (!Array.isArray(kb.sopCards) || kb.sopCards.length === 0) {
  warns.push('knowledge.js 中 sopCards 为空（将无推荐解题模板）');
}

console.log(JSON.stringify({
  totalQuestions: Array.isArray(bank) ? bank.length : 0,
  docCount: kb.docs ? Object.keys(kb.docs).length : 0,
  sopCount: Array.isArray(kb.sopCards) ? kb.sopCards.length : 0,
  storagePrefix: cfg.storagePrefix || '',
  errs,
  warns
}));
"""
    r = subprocess.run([node, "-e", probe_js, str(web_dir)], capture_output=True, text=True)
    if r.returncode != 0:
        results.append(CheckResult("D02", "数据健康", "题库与知识库结构校验", "FAIL", r.stderr.strip()[:300]))
        return

    info = json.loads(r.stdout.strip())
    if info["errs"]:
        results.append(CheckResult("D02", "数据健康", "题库与知识库结构校验", "FAIL", "；".join(info["errs"][:12])))
    elif info["warns"]:
        results.append(CheckResult(
            "D02", "数据健康", "题库与知识库结构校验", "WARN",
            f"共 {info['totalQuestions']} 题、{info['docCount']} 篇知识库、{info['sopCount']} 张 SOP 卡；提示：{'；'.join(info['warns'])}"
        ))
    else:
        results.append(CheckResult(
            "D02", "数据健康", "题库与知识库结构校验", "PASS",
            f"共 {info['totalQuestions']} 题（100% 含解析、0 重复 ID、0 残缺标签）、{info['docCount']} 篇知识库、{info['sopCount']} 张 SOP 卡"
        ))


def start_static_server(web_dir: Path):
    class QuietHandler(http.server.SimpleHTTPRequestHandler):
        def log_message(self, format, *args):
            pass

    handler = functools.partial(QuietHandler, directory=str(web_dir))
    httpd = socketserver.ThreadingTCPServer(("127.0.0.1", 0), handler)
    port = httpd.server_address[1]
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()
    return httpd, port


def check_runtime_playwright(web_dir: Path, results: list[CheckResult]) -> None:
    try:
        from playwright.sync_api import sync_playwright  # type: ignore
    except ImportError:
        results.append(CheckResult(
            "R01", "运行态冒烟", "无头浏览器自动冒烟测试", "WARN",
            "当前环境未安装 Playwright，已自动降级，请参考报告末尾人工抽检清单在浏览器中逐项验证。"
        ))
        return

    httpd, port = start_static_server(web_dir)
    base_url = f"http://127.0.0.1:{port}/index.html"
    console_errors: list[str] = []
    page_errors: list[str] = []
    local_404s: list[str] = []

    try:
        with sync_playwright() as p:
            browser = None
            launch_err = None
            for kw in (
                {"headless": True},
                {"headless": True, "executable_path": "/usr/bin/google-chrome"},
                {"headless": True, "executable_path": "/usr/bin/chromium"},
            ):
                try:
                    if "executable_path" in kw and not Path(kw["executable_path"]).exists():
                        continue
                    browser = p.chromium.launch(**kw)
                    break
                except Exception as e:
                    launch_err = e
            if browser is None:
                results.append(CheckResult(
                    "R01", "运行态冒烟", "无头浏览器启动", "WARN",
                    f"检测到 Playwright 但无法启动浏览器（{launch_err}），已降级为人工抽检。"
                ))
                return

            context = browser.new_context(viewport={"width": 1180, "height": 820})
            page = context.new_page()

            # 仅放行本地 127.0.0.1 资源；外部 CDN 用空 200 响应替代（既验证离线公式兜底渲染，又避免浏览器打印人为 abort 的网络报错）
            def route_handler(route):
                url = route.request.url
                if url.startswith(f"http://127.0.0.1:{port}") or url.startswith("data:") or url.startswith("blob:"):
                    route.continue_()
                else:
                    ct = "text/css" if ".css" in url else "application/javascript"
                    route.fulfill(status=200, content_type=ct, body="")

            page.route("**/*", route_handler)
            page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
            page.on("pageerror", lambda err: page_errors.append(str(err)))
            page.on("response", lambda resp: local_404s.append(f"{resp.status} {resp.url}") if (resp.url.startswith(f"http://127.0.0.1:{port}") and resp.status >= 400) else None)
            page.on("dialog", lambda d: d.accept())

            page.goto(base_url, wait_until="domcontentloaded", timeout=15000)
            page.wait_for_selector("#questionCard .q-stem", timeout=8000)

            # 1) 四视口无横向溢出校验（手机 / 平板竖屏 / 平板横屏 / 电脑）
            viewports = [
                ("手机 375×812", 375, 812),
                ("平板竖屏 820×1180", 820, 1180),
                ("平板横屏 1180×820", 1180, 820),
                ("电脑 1280×800", 1280, 800),
            ]
            ovf_fails = []
            for label, vw, vh in viewports:
                page.set_viewport_size({"width": vw, "height": vh})
                page.wait_for_timeout(120)
                metrics = page.evaluate("""() => {
                    const sw = document.documentElement.scrollWidth;
                    const cw = document.documentElement.clientWidth;
                    const tabs = Array.from(document.querySelectorAll('.tab-btn')).map(el => {
                        const r = el.getBoundingClientRect();
                        const txt = el.querySelector('.tab-txt');
                        const txtVis = txt ? getComputedStyle(txt).display !== 'none' : false;
                        return { right: r.right, txtVis };
                    });
                    return { sw, cw, tabs };
                }""")
                if metrics["sw"] > metrics["cw"] + 2:
                    ovf_fails.append(f"{label} 横向溢出({metrics['sw']}>{metrics['cw']})")
                if any(not t["txtVis"] or t["right"] > vw + 2 for t in metrics["tabs"]):
                    ovf_fails.append(f"{label} 顶栏标签裁切或隐藏")

            # 手机端测悬浮工具栏收起/展开
            page.set_viewport_size({"width": 375, "height": 812})
            page.wait_for_timeout(100)
            dock_toggle_ok = False
            if page.locator("#btnDockCollapse").is_visible():
                page.click("#btnDockCollapse")
                collapsed = page.eval_on_selector("#toolDock", "el => el.classList.contains('collapsed')")
                page.click("#btnDockCollapse")
                expanded = page.eval_on_selector("#toolDock", "el => !el.classList.contains('collapsed')")
                dock_toggle_ok = bool(collapsed and expanded)

            results.append(CheckResult(
                "R01", "运行态冒烟", "四端视口排版与手机工具栏折叠",
                "PASS" if (not ovf_fails and dock_toggle_ok) else "FAIL",
                "手机/平板横竖屏/电脑均 0 横向溢出，顶栏标签完整，手机工具栏收起展开正常"
                if (not ovf_fails and dock_toggle_ok)
                else f"溢出/裁切={ovf_fails}，手机折叠={dock_toggle_ok}",
            ))

            # 2) 切回平板横屏执行全流程交互冒烟
            page.set_viewport_size({"width": 1180, "height": 820})
            page.wait_for_timeout(120)

            # Tab 切换
            for v in ("exam", "knowledge", "dashboard", "study"):
                page.click(f'.tab-btn[data-view="{v}"]')
                page.wait_for_timeout(80)
                active_ok = page.eval_on_selector(f"#view-{v}", "el => el.classList.contains('active')")
                if not active_ok:
                    raise RuntimeError(f"切换视图 {v} 失败")

            # 筛选 & 搜索
            page.fill("#studySearchInput", "不会匹配任何题目的关键词XYZ")
            page.wait_for_timeout(80)
            zero_txt = page.text_content("#studyCounter") or ""
            page.click("#btnClearSearch")
            page.wait_for_timeout(80)
            restored_txt = page.text_content("#studyCounter") or ""
            filter_ok = zero_txt.startswith("0 /") and not restored_txt.startswith("0 /")

            # 做题判分 + 写入本地存储（刻意先选一项触发作答保存）
            opt_btns = page.locator("#questionCard .option-btn")
            if opt_btns.count() > 0:
                opt_btns.first.click()
                page.wait_for_timeout(120)
            else:
                page.click("#btnToggleAnswer")
                page.wait_for_timeout(120)

            ls_check = page.evaluate("""() => {
                const pref = (window.SITE_CONFIG && window.SITE_CONFIG.storagePrefix) || '';
                const raw = localStorage.getItem(pref + '_core');
                return { pref, hasCore: !!raw, len: raw ? raw.length : 0 };
            }""")
            persist_ls_ok = bool(ls_check["hasCore"] and ls_check["len"] > 20)

            # 题干圈画 + 解析圈画落笔并刷新验证持久化
            page.locator("#btnStemDrawToggle").scroll_into_view_if_needed()
            page.click("#btnStemDrawToggle")
            page.wait_for_timeout(80)
            page.locator("#stemDrawCanvas").scroll_into_view_if_needed()
            page.wait_for_timeout(60)
            stem_box = page.locator("#stemDrawCanvas").bounding_box()
            if stem_box:
                x0 = stem_box["x"] + min(24, stem_box["width"] * 0.2)
                y0 = stem_box["y"] + stem_box["height"] * 0.5
                page.mouse.move(x0, y0)
                page.mouse.down()
                page.mouse.move(x0 + min(80, stem_box["width"] * 0.4), y0 + 8, steps=6)
                page.mouse.up()
            page.wait_for_timeout(100)
            stem_cnt_before = (page.text_content("#stemCountTag") or "").strip()

            # 确保答案解析区已展开
            if page.locator("#btnExpDrawToggle").count() == 0:
                page.click("#btnToggleAnswer")
                page.wait_for_timeout(80)
            page.locator("#btnExpDrawToggle").scroll_into_view_if_needed()
            page.click("#btnExpDrawToggle")
            page.wait_for_timeout(80)
            page.locator("#expDrawCanvas").scroll_into_view_if_needed()
            page.wait_for_timeout(60)
            exp_box = page.locator("#expDrawCanvas").bounding_box()
            if exp_box:
                x0 = exp_box["x"] + min(24, exp_box["width"] * 0.2)
                y0 = exp_box["y"] + exp_box["height"] * 0.5
                page.mouse.move(x0, y0)
                page.mouse.down()
                page.mouse.move(x0 + min(80, exp_box["width"] * 0.4), y0 + 8, steps=6)
                page.mouse.up()
            page.wait_for_timeout(100)
            exp_cnt_before = (page.text_content("#expCountTag") or "").strip()

            # 刷新页面检查持久化（等异步 IDB/LS 恢复）
            page.reload(wait_until="domcontentloaded", timeout=15000)
            page.wait_for_selector("#questionCard .q-stem", timeout=8000)
            page.wait_for_timeout(200)
            stem_cnt_after = (page.text_content("#stemCountTag") or "").strip()
            if page.locator("#expCountTag").count() == 0:
                page.click("#btnToggleAnswer")
                page.wait_for_timeout(80)
            exp_cnt_after = (page.text_content("#expCountTag") or "").strip()
            marks_ok = "(1笔)" in stem_cnt_before and "(1笔)" in stem_cnt_after and "(1笔)" in exp_cnt_before and "(1笔)" in exp_cnt_after

            # 打开/关闭无限草稿纸与滚动锁定校验
            page.click("#btnQuickScratch")
            page.wait_for_timeout(80)
            locked = page.evaluate("() => document.body.classList.contains('scroll-locked')")
            page.click("#btnCloseScratch")
            page.wait_for_timeout(80)
            unlocked = page.evaluate("() => !document.body.classList.contains('scroll-locked')")
            scratch_ok = bool(locked and unlocked)

            # 模拟考组卷 -> 作答 -> 交卷报告
            page.click('.tab-btn[data-view="exam"]')
            page.wait_for_timeout(100)
            page.click("#btnStartExam")
            page.wait_for_selector("#examTimerText", timeout=5000)
            if page.locator("#examContainer .option-btn").count() > 0:
                page.locator("#examContainer .option-btn").first.click()
                page.wait_for_timeout(80)
            page.click("#btnSubmitExam")
            page.wait_for_selector(".exam-report-hero", timeout=5000)
            exam_ok = page.locator(".exam-ch-row").count() > 0
            if page.locator("#celebrateModal:not(.hidden)").count() > 0:
                page.click("#btnCloseCelebrate")

            # 深浅色主题切换 & 设置诊断弹窗
            page.click("#btnThemeToggle")
            is_dark = page.evaluate("() => document.documentElement.getAttribute('data-theme') === 'dark'")
            page.click("#btnThemeToggle")
            page.click("#btnSettings")
            page.wait_for_selector("#storageDiagCard .diag-row", timeout=5000)
            diag_ok = page.locator("#storageDiagCard .diag-row").count() >= 3
            page.click('#settingsModal .modal-close')
            page.wait_for_timeout(60)

            results.append(CheckResult(
                "R02", "运行态冒烟", "核心交互主流程 E2E 实测",
                "PASS" if all([filter_ok, persist_ls_ok, marks_ok, scratch_ok, exam_ok, is_dark, diag_ok]) else "FAIL",
                f"筛选={filter_ok}, 存储写入({ls_check['pref']})={persist_ls_ok}, 题干/解析圈画刷新持久={marks_ok}, "
                f"草稿纸滚动锁={scratch_ok}, 模考组卷交卷={exam_ok}, 深色切换={is_dark}, 存储诊断={diag_ok}",
            ))

            # 3) 学习增强功能实测（R04：挖空背诵、知识库双向锚点、多选题、错因归类与看板联动、待复习队列）
            page.click('.tab-btn[data-view="study"]')
            page.wait_for_timeout(100)

            # 3a) 若存在多选题，测试多选勾选与提交判分
            multi_chip = page.locator('#typeChipGroup .chip[data-type="多选题"]')
            multi_ok = True
            if multi_chip.count() > 0:
                multi_chip.click()
                page.wait_for_timeout(80)
                m_opts = page.locator("#questionCard [data-multi-key]")
                if m_opts.count() >= 2:
                    m_opts.nth(0).click()
                    m_opts.nth(1).click()
                    page.click("#btnSubmitMulti")
                    page.wait_for_timeout(100)
                    multi_ok = page.locator("#questionCard .answer-box").count() > 0
                page.click('#typeChipGroup .chip[data-type="all"]')
                page.wait_for_timeout(80)

            # 3b) 确认至少有 1 题触发错因胶囊（在当前题若无错因栏则通过「重做本题」选错项或主观题标错）
            if page.locator("#questionCard [data-err-reason]").count() == 0:
                # 切到主观题或重做当前选择题制造错题
                if page.locator("#btnRedoQuestion").count() > 0:
                    page.click("#btnRedoQuestion")
                    page.wait_for_timeout(60)
                if page.locator("#questionCard .option-btn").count() > 0:
                    # 连续尝试选 1 项，如果碰巧选对再重做选另一项
                    page.locator("#questionCard .option-btn").nth(0).click()
                    page.wait_for_timeout(80)
                    if page.locator("#questionCard [data-err-reason]").count() == 0 and page.locator("#btnRedoQuestion").count() > 0:
                        page.click("#btnRedoQuestion")
                        page.wait_for_timeout(60)
                        if page.locator("#questionCard .option-btn").count() > 1:
                            page.locator("#questionCard .option-btn").nth(1).click()
                            page.wait_for_timeout(80)
                elif page.locator("#questionCard [data-rate='wrong']").count() > 0:
                    page.locator("#questionCard [data-rate='wrong']").click()
                    page.wait_for_timeout(80)

            reason_ok = False
            if page.locator("#questionCard [data-err-reason]").count() > 0:
                page.locator("#questionCard [data-err-reason]").first.click()
                page.wait_for_timeout(80)
                page.click('.tab-btn[data-view="dashboard"]')
                page.wait_for_timeout(100)
                if page.locator("[data-jump-reason]").count() > 0:
                    page.locator("[data-jump-reason]").first.click()
                    page.wait_for_timeout(100)
                    reason_ok = page.eval_on_selector("#view-study", "el => el.classList.contains('active')")

            # 3c) 题目 ↔ 知识库双向锚点跳转 & 同类变式
            page.click('#statusChipGroup .chip[data-status="all"]')
            page.wait_for_timeout(80)
            if page.locator("#btnJumpKbAnchor").count() == 0:
                page.click("#btnToggleAnswer")
                page.wait_for_timeout(80)
            kb_anchor_ok = True
            if page.locator("#btnJumpKbAnchor").count() > 0:
                page.locator("#btnJumpKbAnchor").scroll_into_view_if_needed()
                page.click("#btnJumpKbAnchor")
                page.wait_for_timeout(120)
                kb_anchor_ok = page.eval_on_selector("#view-knowledge", "el => el.classList.contains('active')")

            # 3d) 知识库「👁️ 挖空背诵模式」开启 -> 点击揭晓 -> 退出
            page.click('.tab-btn[data-view="knowledge"]')
            page.wait_for_timeout(100)
            page.click("#btnKbClozeToggle")
            page.wait_for_timeout(100)
            cloze_on = page.eval_on_selector("#kbArticle", "el => el.classList.contains('cloze-mode')")
            cloze_targets = page.locator("#kbArticle .cloze-target")
            cloze_reveal_ok = False
            if cloze_targets.count() > 0:
                cloze_targets.first.click()
                page.wait_for_timeout(60)
                cloze_reveal_ok = cloze_targets.first.evaluate("el => el.classList.contains('cloze-revealed')")
            page.click("#btnKbClozeToggle")
            page.wait_for_timeout(60)
            cloze_ok = bool(cloze_on and cloze_reveal_ok)

            # 3e) 待复习队列按钮可正常切换
            page.click('.tab-btn[data-view="study"]')
            page.wait_for_timeout(80)
            page.click("#chipStatusDue")
            page.wait_for_timeout(80)
            due_ok = page.eval_on_selector("#chipStatusDue", "el => el.classList.contains('active')")

            results.append(CheckResult(
                "R04", "运行态冒烟", "学习增强功能 E2E 实测（多选/锚点/挖空/错因/待复习）",
                "PASS" if all([multi_ok, reason_ok, kb_anchor_ok, cloze_ok, due_ok]) else "FAIL",
                f"多选题={multi_ok}, 错因归类与看板联动={reason_ok}, 知识库双向锚点={kb_anchor_ok}, "
                f"知识库挖空背诵={cloze_ok}, 待复习队列={due_ok}",
            ))

            # 4) 零报错 / 零本地 404
            err_ok = not console_errors and not page_errors and not local_404s
            results.append(CheckResult(
                "R03", "运行态冒烟", "控制台零报错与本地资源零 404",
                "PASS" if err_ok else "FAIL",
                "控制台 0 报错、0 未捕获异常、0 本地资源 404（离线公式兜底渲染正常）"
                if err_ok
                else f"console={console_errors[:3]}, pageerror={page_errors[:3]}, 404={local_404s[:3]}",
            ))

            browser.close()
    except Exception as exc:
        results.append(CheckResult("R00", "运行态冒烟", "Playwright 冒烟测试执行异常", "FAIL", str(exc)))
    finally:
        httpd.shutdown()
        httpd.server_close()


def write_report(report_path: Path, web_dir: Path, results: list[CheckResult]) -> tuple[int, int, int]:
    pass_cnt = sum(1 for r in results if r.status == "PASS")
    fail_cnt = sum(1 for r in results if r.status == "FAIL")
    warn_cnt = sum(1 for r in results if r.status == "WARN")

    lines = [
        "# 刷题网站功能对齐与回归检测报告（parity_report）",
        "",
        f"- **检测目标**：`{web_dir}`",
        f"- **检测时间**：{datetime.now().strftime('%Y-%m-%d %H:%M:%S')}",
        f"- **总体结论**：{'✅ 通过（0 FAIL）' if fail_cnt == 0 else f'❌ 未通过（发现 {fail_cnt} 项 FAIL，请修复后重跑）'}",
        f"- **汇总统计**：`PASS={pass_cnt}` | `FAIL={fail_cnt}` | `WARN={warn_cnt}` | `MANUAL=5`",
        "",
        "## 一、自动化检测明细",
        "",
        "| 编号 | 类别 | 检查项 | 结果 | 详情 |",
        "| --- | --- | --- | --- | --- |",
    ]
    for r in results:
        lines.append(f"| {r.code} | {r.category} | {r.title} | `[{r.status}]` | {r.detail.replace('|', '/')} |")

    if fail_cnt > 0:
        lines.extend(["", "## 二、阻断修复项（必须清零）", ""])
        for r in results:
            if r.status == "FAIL":
                lines.append(f"- **[FAIL] {r.code} {r.title}**：{r.detail}")

    lines.extend([
        "",
        "## 三、真机人工复核项（`[MANUAL]`，请在 iPad / 手机上点检 30 秒）",
        "",
        "- `[MANUAL]` **普通电容笔书写手感**：分别在「题干圈画 / 解析圈画 / 单题手写笔记 / 模拟考手写作答 / 悬浮草稿纸」中落笔，确认无页面误滚动、无长按选字弹窗、轻点小数点清晰可见。",
        "- `[MANUAL]` **双指缩放与无限画布拖动**：在手写笔记与草稿纸中双指捏合缩放、拖动及点击「⬇️ 向下新空间」「📍 回原点」，确认无首指误点残留。",
        "- `[MANUAL]` **左右滑动切题隔离**：在题目空白处左右滑可切题，在画板/圈画/公式表格/输入框内滑动不会误触发切题。",
        "- `[MANUAL]` **PWA 添加到主屏幕与持久化**：在 iPad Safari 点分享 →「添加到主屏幕」，做 1 题并圈画后彻底划掉后台重进，确认记录与笔迹完整保留。",
        "- `[MANUAL]` **知识库挖空背诵与急救册 PDF 打印**：在知识库开启「👁️ 挖空背诵」点按揭晓，在设置/看板点击「🖨️ 导出个人考前急救册」确认打印预览分页清晰。",
        "",
    ])

    report_path.parent.mkdir(parents=True, exist_ok=True)
    report_path.write_text("\n".join(lines), encoding="utf-8")
    return pass_cnt, fail_cnt, warn_cnt


def main():
    ap = argparse.ArgumentParser(description="刷题网站功能基线对齐与回归检测脚本")
    ap.add_argument("web_app_dir", help="待检测的 web_app 目录路径")
    ap.add_argument("--report", default="", help="输出 parity_report.md 路径（默认写入目标目录内）")
    ap.add_argument("--allow-holiday", action="store_true", help="仅当用户第 0 步主动选了节日主题时放行节日词")
    ap.add_argument("--allow-chem", action="store_true", help="仅当本次制作的是化学科目时放行化学专属词")
    ap.add_argument("--strict-prefix", action="store_true", help="正式建站模式：若仍为演示 storagePrefix 则判 FAIL")
    ap.add_argument("--skip-runtime", action="store_true", help="跳过 Playwright 运行态冒烟测试")
    args = ap.parse_args()

    web_dir = Path(args.web_app_dir).resolve()
    if not (web_dir / "index.html").exists():
        print(f"[FAIL] 目标目录 {web_dir} 中不存在 index.html")
        raise SystemExit(1)

    report_path = Path(args.report).resolve() if args.report else (web_dir / "parity_report.md")
    results: list[CheckResult] = []

    check_static_baseline(web_dir, results)
    check_purity(web_dir, args.allow_holiday, args.allow_chem, args.strict_prefix, results)
    check_data_health(web_dir, results)
    if args.skip_runtime:
        results.append(CheckResult("R00", "运行态冒烟", "运行态测试", "WARN", "已通过 --skip-runtime 跳过"))
    else:
        check_runtime_playwright(web_dir, results)

    pass_cnt, fail_cnt, warn_cnt = write_report(report_path, web_dir, results)
    print(f"\n=== verify_parity.py 检测完成 ===")
    for r in results:
        print(f"  [{r.status}] {r.code} {r.title} — {r.detail}")
    print(f"\n统计：PASS={pass_cnt}, FAIL={fail_cnt}, WARN={warn_cnt}")
    print(f"完整报告已生成：{report_path}")
    raise SystemExit(0 if fail_cnt == 0 else 1)


if __name__ == "__main__":
    main()
