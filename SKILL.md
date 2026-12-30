---
name: exam-quiz-builder
description: 从任意科目的复习文档（.doc/.docx/.pdf/图片/Markdown）一键构建全端适配（手机/平板/电脑）、支持普通电容笔手写笔记、题干与解析圈画、无限草稿纸、多选题、考点锚点联动、同类变式专练、间隔复习与错因诊断、知识库挖空背诵、模拟考场、考前急救册导出与双重本地持久化的静态刷题复习网站，并完成自动功能对齐校验、公网 HTTPS 部署与二维码生成。
---

# Exam Quiz Builder（跨科目通用刷题与复习网站构建 Skill）

本 Skill 将课程复习资料（习题集、历年卷、作业答案、讲义、PDF、图片等）标准化加工为**纯前端、离线可开、支持手机 / iPad（含普通电容笔）/ 电脑全端适配**的刷题与复习网站，并强制执行**风格前置确认**、**题库交叉验算**与**上线前功能对齐回归检测**。

---

## 核心铁律（执行前必读）

1. **禁止跳过第 0 步风格与学科询问**：在未收到用户明确回复之前，**严禁**套用任何固定风格、默认旧主题或开始编写 `web_app` 代码。
2. **彻底去旧主题与去旧学科残留**：模板默认采用纯净中性护眼配色与通用配置，**严禁**出现未受邀的节日元素（如圣诞/飘雪/彩灯/礼盒）或无关学科的旧题库、旧公式、旧存储前缀。
3. **同域名存储必须隔离**：每次建站必须在 `site.config.js` 中设置**随科目唯一的 `storagePrefix`**（例如 `linear_algebra_2026_v1`、`anatomy_final_v1`），防止同一域名（如 `*.github.io`）下多科目的 `localStorage` 与 `IndexedDB` 数据串台。
4. **必须通过 `verify_parity.py` 闭环**：建站完成后必须运行 `scripts/verify_parity.py`，只要存在任何 `[FAIL]`，必须先修复并重跑直至全部核心项通过，方可交付上线。
5. **100% 无损省额铁律（零质量折损 · 仅砍冗余 Token）**：
   - **绝不因省额而缩水网站功能或内容质量**（仍保证 F01–F31 全功能、100% 4 段式结构化解析、完整双知识库与全量验算）；
   - **严禁读取大模板全文**：禁止 `read_file` / `view_file` 读取 `templates/web_app/app.js`（220KB+）或 `style.css`（74KB+）全文，复制模板后直接用 `scripts/apply_theme.py` 一键套配色与基础配置（仅当校验报具体行号错误时才局部查看报错附近 50 行）；
   - **知识库只写一遍**：写完 Markdown 后直接用 `scripts/build_knowledge.py`（或 PowerShell/Node 序列化）打包为 `web_app/knowledge.js`，严禁把几万字正文再重复输出一遍到 JS 字符串中；
   - **长文档视觉读图 8–10 页小分片（消灭历史图片滚雪球）**：遇到旧版 MathType OLE `.docx` 或公式密集/扫描 `.pdf` 必须走 `page_image` 视觉读取时，超过 10 页的文档**严禁**让同一个子 Agent 分 5–6 轮连续读取 20+ 张页面图（否则后期每轮都在重算前面几十张图片 Token），必须按每 **8–10 页** 拆分为短生命周期子 Agent（1–2 轮读完即落盘退出）；
   - **视觉读图单步直出 JSON（消除二次抄写搬运）**：对于结构清晰的套卷/章节练习（尤其需 `page_image` 读取的资料），先由主控定好统一的 `chapter`/`section`/`kbAnchor`/`variantGroup` 白名单，直接由分片子 Agent **一步输出标准题目 JSON**（含题干、选项、答案与 4 段式解析），避免先转 `extracted_md/` 再另起一批子 Agent 把全部题干重新读一遍、抄一遍；可由本地脚本 0-Token 提取的纯文本/OMML 文档仍优先走 `convert_docs_to_md.py` + `extract_questions.py` + `patch_questions.py` 差量管线；
   - **重复题前置去重**：合并分片或初提题库后，**先按标准化题干去重，再对唯一题目补齐 4 段式解析**，绝不为完全重复的题目重复生成解析；
   - **精准模型分级路由（质量红线不降级）**：
     - **保留高配模型（质量红线）**：复杂数理公式视觉读图（防上下限负号/上下标裁切漏看）、计算大题/证明题独立验算与原卷勘误、双知识库与大题 SOP 提炼、疑难 Bug 排查；
     - **安全下放 `flash` 模型**：清晰纯文字/文科背诵类资料提取、常规基础客观题的 4 段式解析与标签补齐、四端浏览器 E2E 回归测试；
   - **先体检后动手 + 零依赖脚本自动回退 + 减少主控空转唤醒**：
     - 具备 Python 3 / Node.js 时优先调用 `scripts/*.py`；
     - **Windows 无 Python/Node 时直接调用内置免依赖 `scripts/*.ps1` 0-Token 脚本套组**（`analyze_materials.ps1`、`apply_theme.ps1`、`build_knowledge.ps1`、`merge_questions.ps1`、`verify_parity.ps1`、`serve_local.ps1`、`deploy_and_qr.ps1`），**严禁现场从零手写重复的 PowerShell 合并/校验/打包/部署脚本**；
     - 大批量并行子任务尽量整批派发或用 `run_workflow` 汇总，避免主控在 300KB+ 长上下文下被零碎唤醒重算。

---

## 完整 6+1 步标准作业流程（SOP）

### 第 0 步：本地资料体检 + 交互询问风格与学科配置（强制阻塞关卡 · 不可跳过）

收到建站请求后，**先暂停写网页/改样式**，可并行先运行纯本地体检脚本（0 AI 额度）扫描原始资料目录：
```bash
# 有 Python 时：
python3 scripts/analyze_materials.py <原始资料目录或文件>
# Windows 无 Python 时（自动检测 .docx OMML vs MathType OLE 及 .pdf 页数）：
powershell -ExecutionPolicy Bypass -File scripts/analyze_materials.ps1 <原始资料目录或文件>
```
随后向用户汇报扫描到的资料清单，并一次性清晰确认以下 2 组配置（可附带 `references/theme_presets.md` 中的预设供快速挑选）：

1. **视觉风格与氛围（必问）**
   - 想要哪种视觉风格/配色？给出以下预设方向供选（也可自由描述或指定任意节日主题）：
     - **A. 极简护眼纸感风**（米白纸张底 + 柔和墨绿/暖灰点缀，长时间刷题不累眼）
     - **B. 清冷学术风**（淡灰白底 + 深海学院蓝，理性克制、高对比清晰）
     - **C. 深邃暗黑专注风**（默认深色低眩光底 + 柔亮青蓝强调，适合夜读）
     - **D. 柔和莫兰迪风**（雾霾蓝/燕麦米/鼠尾草绿，温和治愈）
     - **E. 自定义描述 / 特定节日主题**（由用户自由指定）
   - 是否需要**轻量背景动效**（默认关闭）？
   - 是否需要**答对鼓励语 Toast 与阶段庆祝弹窗**（默认仅保留简洁中性里程碑弹窗，不弹冗余鼓励语）？

2. **学科画像与功能配置（顺手确认）**
   - **科目名称**（以及希望显示在浏览器标签/主屏幕的简称）
   - **学科类型**（决定知识库结构与工具栏重点）：
     - **理工计算型**（数学/物理/化学/力学/电路等：侧重公式边界、计算 SOP、Python 验算与科学计算器）
     - **概念记忆与文科型**（政治/医学/法学/管理/历史等：侧重易混概念对比表、口诀、采分点骨架、挖空背诵与多选题）
     - **计算机工程型**（数据结构/OS/计网/编程等：侧重复杂度速查、状态图/流程图、代码追踪）
   - **题型构成**：确认是否含**多选题**、**带图/图表题**、简答/论述题等
   - **公式渲染方式**：`katex`（KaTeX + 离线纯 HTML 双保险）还是 `html`（仅 HTML `<sub>/<sup>` 上下标）
   - **右侧悬浮工具栏启用组件**：公式 & SOP 速查 / 学科常用速查表 / 迷你科学计算器（及学科专属快捷按键）/ 无限手写草稿纸
   - **模拟考场题型与组卷比例**（默认提供「标准全真卷」+「考前速测卷」，可按该科目真实试卷分值调整）

> **阻塞条件**：未拿到用户的风格与学科确认前，**禁止**实例化 `web_app` 或改动样式。

---

### 第 1 步：多格式文档转换、插图提取与乱码质检

将原始复习资料统一转为 UTF-8 编码的 Markdown 存入 `extracted_md/`：

- 运行通用转换脚本（自动提取 `.docx`/`.pdf` 内嵌图片至 `extracted_md/assets/` 并生成相对 Markdown 链接）：
  ```bash
  python3 scripts/convert_docs_to_md.py <输入目录或文件> --out extracted_md
  python3 scripts/analyze_materials.py extracted_md
  ```
- **格式兼容与无损读图策略**：
  - `.docx`：纯标准库 XML + OMML 公式解析（兼容自动编号、表格、`<sub>/<sup>`、Symbol/Webdings 符号，以及 `word/media/*` 题干插图自动提取）。**关键检查**：若检测到 `omml=0` 且含大量 `word/embeddings/*.bin`（旧版 MathType OLE 对象），纯 XML 文本会丢失公式，必须切换 `page_image` 视觉读取并按 **8–10 页小分片** 派发短生命周期子 Agent（复杂数理公式保留高配模型，清晰纯文字可下放 `flash`）。
  - `.doc`：Windows 优先调用 Word/WPS COM（`pywin32` 或自动回退 PowerShell COM）；Linux/macOS 自动调用 `libreoffice --headless --convert-to docx` 后再走 `.docx` 管线；内置旧版 Equation Native 提示检测。
  - `.pdf`：优先调用 `pymupdf` (`fitz`，同步提取页内插图) / `pypdf` / `pdftotext` 提取文本；扫描版或复杂公式排版 PDF（纯文本易乱序）走 `page_image` 视觉读取，同样遵守 **8–10 页小分片** 原则；结构清晰的真题卷/习题册可在定好章节与锚点白名单后**一步直出结构化题目 JSON**，省去先转 Markdown 再二次抄写的双倍 Token。
- **质量门禁**：确认 0 个乱码替换符（`\ufffd`）、0 个私用区乱码字符、0 处未闭合公式定界符（`$` / `$$`）或残缺标签。若生成了 `extracted_md/assets/`，第 4 步需同步复制到 `web_app/assets/`。

---

### 第 2 步：分学科生成高密度知识库并无损打包（`knowledge.js`）

通读 `extracted_md/` 全部资料，按第 0 步确认的**学科类型**生成两份（或用户指定的）高密度复习文档（只写一遍 `.md`，随后用脚本无损打包，杜绝双倍输出 Token）：

1. **多源考情频次分析（当同时有考纲 / 历年卷 / 作业 / 习题时必做）**：在文档顶部增加 **「考情频次热力图 / S-A-B 权重表」**，统计每个考点在作业与真题中的出现频次，并把权重同步写入 `site.config.js` 的 `chapterWeights`。
2. **`01_核心考点与高频总结.md`**（重点关键术语与公式用 `**加粗**`、`行内代码` 或 `$公式$` 标注，天然兼容前端 **👁️ 挖空背诵模式**）：
   - 理工类：按 S / A / B 权重汇总必背公式（注明适用边界与单位陷阱）、高频概念判断避坑清单；
   - 记忆/文科/医学类：侧重**易混概念对比表**、**高频记忆口诀**、时间轴与典型干扰项辨析；
   - 计算机类：侧重核心定理、复杂度表、协议/状态机对比。
3. **`02_大题解题SOP模板.md`**（文科类可改为《主观大题采分点与答题模板》）：
   - 将大题分类，每类严格按 **「题干识别关键词 → 傻瓜式解题/踩点步骤 → 1 道原题保姆级拆解」** 编写；
   - 涉及数值计算的例题**必须用 Python 脚本逐一验算**，杜绝原稿印错数字。
4. **一键无损打包为 `web_app/knowledge.js`**（配合整理好的 `sop_cards.json` / `ref_groups.json`，或自动从 SOP 标题抽取）：
   ```bash
   # 有 Python 时：
   python3 scripts/build_knowledge.py \
     --doc summary=01_核心考点与高频总结.md \
     --doc sop=02_大题解题SOP模板.md \
     --sop-cards sop_cards.json --ref-groups ref_groups.json \
     --out web_app/knowledge.js
   # Windows 无 Python 时：
   powershell -ExecutionPolicy Bypass -File scripts/build_knowledge.ps1 \
     -Docs @{ summary="01_核心考点与高频总结.md"; sop="02_大题解题SOP模板.md" } \
     -SopCardsJson sop_cards.json -RefGroupsJson ref_groups.json -OutJs web_app/knowledge.js
   ```

---

### 第 3 步：全量提取题库、差量补全 4 段式解析与交叉验算（`questions.js`）

1. **本地全量提取 / 分片直出合并 + 前置去重 + 变式聚类（0 AI 额度）**：
   - 走本地提取管线时运行：
     ```bash
     python3 scripts/extract_questions.py extracted_md --out web_app/questions.js --audit-out question_audit_report.md
     ```
   - 走视觉读图一步直出 JSON 分片时，直接调用免依赖 `scripts/merge_questions.ps1` 合并全部 `scratch/q_parts/*.json` 并**前置去重**、统一编号、校验 8 字段 + 3 增强字段、校验 `$` 与 `<sub>/<sup>/<table>` 闭合及 `kbAnchor` 命中率：
     ```powershell
     powershell -ExecutionPolicy Bypass -File scripts/merge_questions.ps1 -PartsDir scratch/q_parts -OutJs web_app/questions.js -AuditOut question_audit_report.md -KnowledgeJs web_app/knowledge.js
     ```
2. **无损差量切片补全 100% 4 段式解析、`tags` 与 `kbAnchor`**（仅对尚未补全解析的唯一题目补齐，绝不反复读写整本 `questions.js`；常规简单客观题解析批次可安全下放 `flash` 模型，计算大题/证明题验算与勘误保留高配模型）：
   ```bash
   python3 scripts/patch_questions.py export web_app/questions.js --out-dir scratch/q_batches --batch-size 25
   ```
   - 逐批读取 `scratch/q_batches/batch_*.json`，仅为该批缺项输出紧凑补丁 JSON（如 `scratch/q_patches/patch_01.json`），字段规范见 `references/data_schema.md`；
   - 每道题的 `explanation` 严格达到 **4 段式结构**（纯中文+闭合 `<sub>/<sup>`/LaTeX，**禁止裸 `**` 符号**）：
     1. `【考查考点】` 一句话点明所属知识点
     2. `【题眼突破】` 抓住题干最关键的触发条件/关键词
     3. `【核心推导】` 清晰列式或分点推理，得出结论
     4. `【干扰项排雷】`（选择题/多选题/判断题必写）逐项说明错项错在哪，防止换皮再错
   - 全部批次写完后一键无损合并并全量质检：
     ```bash
     python3 scripts/patch_questions.py merge web_app/questions.js scratch/q_patches --audit-out question_audit_report.md
     ```
3. **答案交叉核验与题量门禁**：
   - 查看 `question_audit_report.md`，核对所有重题告警、单选/多选选项匹配异常及疑似笔误（如 `×0^-n`）；
   - 所有计算题与核心概念题做独立推导/Python 验算，若发现原卷答案勘误，在解析中明确标注「已验算勘误」；
   - 确认终端统计表 **0 漏题、0 重复 ID、0 空答案、0 残缺选项、100% 4 段式解析覆盖**。

---

### 第 4 步：零 Token 实例化模板并应用用户选定风格（`web_app/`）

1. 直接整包复制 `templates/web_app/` 到目标目录（**严禁读取 `app.js` 与 `style.css` 全文**；若第 1 步提取了插图，同步复制 `extracted_md/assets/` 至 `web_app/assets/`）。
2. 使用 `scripts/apply_theme.py`（Windows 无 Python 时用 `scripts/apply_theme.ps1`，自带整包复制与 `.nojekyll` 生成）一键套用用户在第 0 步选定的护眼预设、`storagePrefix`、科目名称、`manifest.json` 与 `index.html` 元信息（0 Token 改皮肤）：
   ```bash
   # 有 Python 时：
   python3 scripts/apply_theme.py web_app \
     --preset <warm-paper|academic-slate|midnight-focus|soft-morandi> \
     --subject "<课程全称>" --short-title "<主屏幕简称>" \
     --storage-prefix "<本科目唯一前缀>" --formula-mode <katex|html>
   # Windows 无 Python 时：
   powershell -ExecutionPolicy Bypass -File scripts/apply_theme.ps1 web_app -Preset warm-paper -Subject "<课程全称>" -ShortTitle "<主屏幕简称>" -StoragePrefix "<本科目唯一前缀>" -FormulaMode katex
   ```
   > 若用户选择自定义/节日风格，才局部编辑 `style.css` 顶部前 85 行变量块。
3. 仅按需微调 `site.config.js` 中的 `questionTypes`、`chapterWeights`、`examPresets`、`errorReasons`、`tools` 与 `icon.svg`。
4. 确认第 2、3 步生成的 `knowledge.js` 与 `questions.js` 已就位于 `web_app/`。
5. 如需单文件离线版或打包上传，可运行 `python3 scripts/bundle_single_file.py <web_app_dir>`。

---

### 第 5 步：功能对齐与回归检测（必做 · 自动闭环）

对照 `references/feature_baseline.md`（F01–F31），运行自动化校验脚本：

```bash
# 有 Python 时（含 Playwright 四视口回归）：
python3 scripts/verify_parity.py <web_app_dir> --strict-prefix --report <web_app_dir>/parity_report.md
# Windows 无 Python 时（静态 F01-F31 + 纯净度 + 数据健康全检，再配合 scripts/serve_local.ps1 + flash 浏览器子 Agent 做四视口冒烟）：
powershell -ExecutionPolicy Bypass -File scripts/verify_parity.ps1 <web_app_dir> -StrictPrefix -ReportOut <web_app_dir>/parity_report.md
```
> 若用户在第 0 步**主动要求**节日风格（如圣诞风），才可附加 `--allow-holiday` 参数；若当前科目本身是化学，可附加 `--allow-chem`；否则默认严格拦截任何残留词。

校验覆盖 5 大维度：
1. **功能基线静态校验（F01–F31）**：核对四大视图、全部筛选器（含 `⏰ 待复习`）、三模式（含错题连对 2 次移除）、单选/多选/判断/主观题、考点标签与题库↔知识库双向跳转、同类变式专练、错因归类与看板错因诊断、知识库挖空背诵模式、单题文字+无限手写笔记、题干与解析持久化圈画、模拟考倒计时/答题卡/无限手写作答/交卷预览与报告、考前急救册导出（打印/PDF）、右侧工具栏与移动端折叠按钮、无限草稿纸与滚动锁定、双重本地存储（IndexedDB + localStorage）与存储诊断、JSON/备份码导出导入、PWA 元标签、手势隔离、键盘快捷键、独立 `storagePrefix`、全相对路径。
2. **去残留与纯净度校验**：拦截误留的旧节日词（圣诞/Christmas/冬日暖雪/壁炉等）及旧化学硬编码残留。
3. **题库与数据健康校验**：验证 JS 语法（`node --check`）、`id` 唯一性、8 字段齐全、单选/多选题选项完整、HTML 标签闭合、知识库与 SOP 已注入。
4. **多视口运行态冒烟测试**：若环境安装了 Playwright，自动起本地临时 HTTP 服务，在 **手机（`375×812`）、平板竖屏（`820×1180`）、平板横屏（`1180×820`）、电脑（`1280×800`）** 4 个视口下校验 **0 控制台报错 / 0 资源 404 / 0 横向溢出**，并实测主流程与学习增强交互（多选题、知识库挖空背诵、锚点跳转、错因归类与看板联动、题干/解析圈画刷新持久化、草稿纸滚动锁、模拟考交卷）；无 Playwright 时自动降级并输出人工抽检清单。
5. **修复闭环**：只要 `parity_report.md` 中存在任意 `[FAIL]`，**必须先修复代码并重跑 `verify_parity.py` 直到核心项 0 `[FAIL]`**；最后将报告与需要用户在真机上确认的手感项单独列出交付。

---

### 第 6 步：公网免费 HTTPS 部署与二维码生成

参照 `references/deploy_guide.md` 将 `web_app/` 部署至手机/iPad 移动流量可直连的免费 HTTPS 静态托管平台（优先 **GitHub Pages**，自带 `.nojekyll` 与长期稳定个人链接；也支持 EdgeOne Pages / Netlify Drop）：

1. 部署完成后探活验证主页面及关键资源返回 **HTTP 200** 且无缺失资源（若已安装 GitHub 插件但本机无本地 `git` 客户端，可直接通过插件自带 `gh repo create` + `gh api -X PUT repos/<owner>/<repo>/contents/<path> --input <json>` + `gh api -X POST repos/<owner>/<repo>/pages` 免 `git` 完成全量推送与开启 Pages）。
2. 运行二维码脚本打印终端 ASCII 二维码并保存高清图片 `web_app_qrcode.png`（Windows 无 Python/git 时可直接用 `scripts/deploy_and_qr.ps1` 一条命令完成离线打包 + GitHub Pages REST 部署 + 高清 PNG & 终端二维码生成）：
   ```bash
   # 有 Python 时：
   python3 scripts/generate_qr.py "https://your-site-url/" --png web_app_qrcode.png
   # Windows 免 Python/git 一键打包部署与二维码：
   powershell -ExecutionPolicy Bypass -File scripts/deploy_and_qr.ps1 web_app -Owner <owner> -Repo <repo> -ZipOut web_app.zip -OfflineHtmlOut quiz_offline.html -QrPngOut web_app_qrcode.png -QrAsciiOut scratch/qr_ascii.txt
   ```
3. 向用户交付：**永久公网链接 + 终端二维码 + 高清二维码图片路径 + `parity_report.md` 摘要 + 真机复核项**。

---

## 内置资源索引

- 前端干净模板：`templates/web_app/`（`index.html`、`style.css`、`app.js`、`site.config.js`、`questions.js`、`knowledge.js`、`manifest.json`、`icon.svg`）
- 自动化与无损省额脚本（双栈齐备：有 Python 用 `.py`，Windows 无 Python/Node 直接用免依赖 `.ps1`）：
  - `scripts/analyze_materials.py` / `scripts/analyze_materials.ps1`（0 额度本地资料体检、OMML/MathType 探测与分批规划）
  - `scripts/convert_docs_to_md.py`（多格式转 Markdown + `.docx`/`.pdf` 内嵌插图提取）
  - `scripts/build_knowledge.py` / `scripts/build_knowledge.ps1`（Markdown 无损打包 `knowledge.js`，消除双倍输出）
  - `scripts/extract_questions.py` & `scripts/patch_questions.py`（本地题库初提 + 无损差量补丁合并）
  - `scripts/merge_questions.ps1`（分片 JSON 合并 + 题干前置去重 + 8字段/公式/锚点全量质检）
  - `scripts/apply_theme.py` / `scripts/apply_theme.ps1`（0 Token 模板实例化、套护眼主题、manifest 与基础配置）
  - `scripts/verify_parity.py` / `scripts/verify_parity.ps1`（F01–F31 功能对齐 + 纯净度 + 数据健康回归校验）
  - `scripts/serve_local.ps1`（0 依赖本地 HTTP 静态预览服务，供四视口 E2E 冒烟测试）
  - `scripts/generate_qr.py` & `scripts/bundle_single_file.py` / `scripts/deploy_and_qr.ps1`（离线 zip/单文件 HTML 打包、免 `git` GitHub Pages REST 部署、高清 PNG & 终端 ASCII 二维码）
- 参考规范：`references/feature_baseline.md`、`references/data_schema.md`、`references/theme_presets.md`、`references/deploy_guide.md`
