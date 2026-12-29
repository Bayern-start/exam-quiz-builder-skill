---
name: exam-quiz-builder
description: 从任意科目的复习文档（.doc/.docx/.pdf/图片/Markdown）一键构建全端适配（手机/平板/电脑）、支持普通电容笔手写笔记、题干与解析圈画、无限草稿纸、模拟考场、知识库与双重本地持久化的静态刷题复习网站，并完成自动功能对齐校验、公网 HTTPS 部署与二维码生成。
---

# Exam Quiz Builder（跨科目通用刷题与复习网站构建 Skill）

本 Skill 将课程复习资料（习题集、作业答案、讲义、PDF、图片等）标准化加工为**纯前端、离线可开、支持手机 / iPad（含普通电容笔）/ 电脑全端适配**的刷题与复习网站，并强制执行**风格前置确认**与**上线前功能对齐回归检测**。

---

## 核心铁律（执行前必读）

1. **禁止跳过第 0 步风格与学科询问**：在未收到用户明确回复之前，**严禁**套用任何固定风格、默认旧主题或开始编写 `web_app` 代码。
2. **彻底去旧主题与去旧学科残留**：模板默认采用纯净中性护眼配色与通用配置，**严禁**出现未受邀的节日元素（如圣诞/飘雪/彩灯/礼盒）或无关学科的旧题库、旧公式、旧存储前缀。
3. **同域名存储必须隔离**：每次建站必须在 `site.config.js` 中设置**随科目唯一的 `storagePrefix`**（例如 `linear_algebra_2026_v1`、`anatomy_final_v1`），防止同一域名（如 `*.github.io`）下多科目的 `localStorage` 与 `IndexedDB` 数据串台。
4. **必须通过 `verify_parity.py` 闭环**：建站完成后必须运行 `scripts/verify_parity.py`，只要存在任何 `[FAIL]`，必须先修复并重跑直至全部核心项通过，方可交付上线。

---

## 完整 6+1 步标准作业流程（SOP）

### 第 0 步：交互询问风格与学科配置（强制阻塞关卡 · 不可跳过）

收到建站请求后，**先暂停写网页/改样式**，向用户一次性清晰确认以下 2 组配置（可附带 `references/theme_presets.md` 中的预设供快速挑选）：

1. **视觉风格与氛围（必问）**
   - 想要哪种视觉风格/配色？给出以下预设方向供选（也可自由描述或指定任意节日主题）：
     - **A. 极简护眼纸感风**（米白纸张底 + 柔和墨绿/暖灰点缀，长时间刷题不累眼）
     - **B. 清冷学术风**（淡灰白底 + 深海学院蓝，理性克制、高对比清晰）
     - **C. 深邃暗黑专注风**（默认深色低眩光底 + 柔亮青蓝强调，适合夜读）
     - **D. 柔和莫兰迪风**（雾霾蓝/燕麦米/鼠尾草绿，温和治愈）
     - **E. 自定义描述 / 特定节日主题**（由用户自由指定）
   - 是否需要**轻量背景动效**（默认关闭）？
   - 是否需要**答对鼓励语 Toast 与阶段庆祝弹窗**（默认仅保留简洁中性里程碑弹窗，不弹冗余鼓励语）？

2. **学科与功能配置（顺手确认）**
   - **科目名称**（以及希望显示在浏览器标签/主屏幕的简称）
   - **公式渲染方式**：`katex`（KaTeX + 离线纯 HTML 双保险，适合理/工/医/经管公式）还是 `html`（仅 HTML `<sub>/<sup>` 上下标，适合文史/法学/语言类）
   - **右侧悬浮工具栏启用组件**：公式 & SOP 速查 / 学科常用速查表 / 迷你科学计算器（及是否需要学科专属快捷按键）/ 无限手写草稿纸
   - **模拟考场题型与组卷比例**（默认提供「标准全真卷」+「考前速测卷」，可按该科目真实试卷分值调整）

> **阻塞条件**：未拿到用户的风格与学科确认前，**禁止**实例化 `web_app` 或改动样式；可以并行先扫描工作区里有哪些待转换的原始资料文件，并在提问时一并列出供用户确认。

---

### 第 1 步：多格式文档转换与乱码质检

将原始复习资料统一转为 UTF-8 编码的 Markdown 存入 `extracted_md/`：

- 运行通用转换脚本：
  ```bash
  python3 scripts/convert_docs_to_md.py <输入目录或文件> --out extracted_md
  ```
- **格式兼容策略**：
  - `.docx`：优先标准库 XML + OMML 公式解析（兼容自动编号、表格、`<sub>/<sup>`、Symbol/Webdings 符号）。
  - `.doc`：Windows 优先调用 Word/WPS COM（`pywin32` 或自动回退 PowerShell COM）；Linux/macOS 自动调用 `libreoffice --headless --convert-to docx` 后再走 `.docx` 管线；内置旧版 Equation Native 提示检测。
  - `.pdf`：优先调用 `pymupdf` (`fitz`) / `pypdf` / `pdftotext` 提取文本；扫描版图片 PDF 或图片题目（`.png`/`.jpg`）先做 OCR 或由模型视觉逐页转写为 Markdown 并人工核验公式。
- **质量门禁**：确认 0 个乱码替换符（`\ufffd`）、0 个私用区乱码字符、0 处未闭合公式定界符（`$` / `$$`）或残缺标签。

---

### 第 2 步：生成结构化知识库（`knowledge.js`）

通读 `extracted_md/` 全部资料，在项目目录生成两份（或用户指定的）高密度复习文档并注入 `web_app/knowledge.js`（字段规范见 `references/data_schema.md`）：

1. **`01_核心公式与高频考点.md`**：按考试分值权重（S / A / B 级）排序，汇总必背公式/核心结论、高频概念判断避坑清单、单位与易错陷阱。
2. **`02_计算大题SOP模板.md`**（文科类可改为《主观大题答题模板与 SOP》）：将大题分类，每类严格按 **「题干识别关键词 → 傻瓜式解题步骤 → 1 道原题保姆级拆解」** 编写；涉及数值计算的例题必须用 Python 脚本逐一验算。
3. 同步整理：
   - `sopCards`：供刷题页自动匹配推荐与右侧抽屉速查；
   - `referenceGroups`：按学科整理的速查表（常数、换算、公式速记、时间轴等，数值支持一键填入计算器）。

---

### 第 3 步：全量提取题库与 100% 解析校验（`questions.js`）

使用 `scripts/extract_questions.py` 作为提取骨架（或按当前资料的题号排版定制解析规则），输出 `web_app/questions.js`（格式为 `window.QUESTION_BANK = [...]`）：

- 每道题严格包含 8 个字段：`id`、`chapter`、`section`、`type`、`question`、`options`、`answer`、`explanation`（详细规范见 `references/data_schema.md`）。
- 统一公式与上下标排版（简单上下标用闭合的 `<sub>/<sup>`，复杂分式/根式/多行推导用标准 LaTeX `$...$` / `$$...$$`，表格用干净 HTML `<table>`）。
- **全量解析补齐**：检查 `explanation` 为空的题目，结合原资料与课程知识逐题补写清晰、准确、无裸 `**` 符号的中文解析，确保答完每道题都能直接看懂思路。
- **终端题量核对**：按章 × 题型打印统计表，与原文档逐节比对确认 **0 漏题、0 重复 ID、0 空答案、0 残缺选项**。

---

### 第 4 步：实例化模板并应用用户选定风格（`web_app/`）

1. 复制 `templates/web_app/` 全部文件到目标站点目录（保留全相对路径结构：`index.html`、`style.css`、`app.js`、`site.config.js`、`questions.js`、`knowledge.js`、`manifest.json`、`icon.svg`）。
2. 修改 `site.config.js`：
   - 填写 `subject`（课程名、简称、标题、搜索占位提示、可选徽章）；
   - **设置全科目唯一的 `storagePrefix`**（例如 `organic_chem_2026_v1`）；
   - 配置 `formulaMode`、`questionTypes`、`subjectiveTypes`、`chapterOrder`、`chapterWeights`、`examPresets`、`knowledgeDocs`、`tools` 与 `effects`。
3. 按用户在第 0 步选定的风格，参照 `references/theme_presets.md` 更新 `style.css` 的浅/深双模式 CSS 变量、`manifest.json`（名称与主题色）及 `icon.svg`（简洁贴合学科的图标）。
4. 替换 `questions.js` 与 `knowledge.js` 为第 2、3 步生成的真实科目数据。
5. 如需单文件离线版或打包上传，可运行 `python3 scripts/bundle_single_file.py <web_app_dir>`。

---

### 第 5 步：功能对齐与回归检测（必做 · 自动闭环）

对照 `references/feature_baseline.md`，运行自动化校验脚本：

```bash
python3 scripts/verify_parity.py <web_app_dir> --report <web_app_dir>/parity_report.md
```
> 若用户在第 0 步**主动要求**节日风格（如圣诞风），才可附加 `--allow-holiday` 参数；否则默认严格拦截任何节日残留词。

校验覆盖 5 大维度：
1. **功能基线静态校验**：核对四大视图、全部筛选器、三模式（含错题连对 2 次移除）、单题文字+无限手写笔记、题干与解析持久化圈画、模拟考倒计时/答题卡/无限手写作答/交卷预览与报告、知识库目录/搜索、复习看板、右侧工具栏与移动端折叠按钮、无限草稿纸与滚动锁定、双重本地存储（IndexedDB + localStorage）与存储诊断、JSON/备份码导出导入、PWA 元标签、手势隔离、键盘快捷键、独立 `storagePrefix`、全相对路径。
2. **去残留与纯净度校验**：拦截误留的旧节日词（圣诞/Christmas/冬日暖雪/壁炉等）及旧化学硬编码残留（除非当前科目本身就是化学）。
3. **题库与数据健康校验**：验证 JS 语法（`node --check`）、`id` 唯一性、8 字段齐全、选择题选项完整、HTML 标签闭合、知识库与 SOP 已注入。
4. **多视口运行态冒烟测试**：若环境安装了 Playwright，自动起本地临时 HTTP 服务，在 **手机（`375×812`）、平板竖屏（`820×1180`）、平板横屏（`1180×820`）、电脑（`1280×800`）** 4 个视口下校验 **0 控制台报错 / 0 资源 404 / 0 横向溢出**，并实测切换 Tab、筛选、判分、错题本写入本地存储、题干/解析圈画、无限手写笔记、打开/关闭草稿纸、模拟考组卷与交卷全流程；无 Playwright 时自动降级并输出人工抽检清单。
5. **修复闭环**：只要 `parity_report.md` 中存在任意 `[FAIL]`，**必须先修复代码并重跑 `verify_parity.py` 直到核心项 0 `[FAIL]`**；最后将报告与需要用户在真机上确认的手感项（电容笔流畅度、双指拖动缩放、左右滑切题隔离、添加到主屏幕）单独列出交付。

---

### 第 6 步：公网免费 HTTPS 部署与二维码生成

参照 `references/deploy_guide.md` 将 `web_app/` 部署至手机/iPad 移动流量可直连的免费 HTTPS 静态托管平台（优先 **GitHub Pages**，自带 `.nojekyll` 与长期稳定个人链接；也支持 EdgeOne Pages / Netlify Drop）：

1. 部署完成后探活验证主页面返回 **HTTP 200** 且无缺失资源。
2. 运行二维码脚本打印终端 ASCII 二维码并保存高清图片 `web_app_qrcode.png`：
   ```bash
   python3 scripts/generate_qr.py "https://your-site-url/" --png web_app_qrcode.png
   ```
3. 向用户交付：**永久公网链接 + 终端二维码 + 高清二维码图片路径 + `parity_report.md` 摘要 + 真机复核项**。

---

## 内置资源索引

- 前端干净模板：`templates/web_app/`（`index.html`、`style.css`、`app.js`、`site.config.js`、`questions.js`、`knowledge.js`、`manifest.json`、`icon.svg`）
- 自动化脚本：`scripts/convert_docs_to_md.py`、`scripts/extract_questions.py`、`scripts/verify_parity.py`、`scripts/generate_qr.py`、`scripts/bundle_single_file.py`
- 参考规范：`references/feature_baseline.md`、`references/data_schema.md`、`references/theme_presets.md`、`references/deploy_guide.md`
