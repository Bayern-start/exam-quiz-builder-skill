# exam-quiz-builder Skill

可跨任意科目复用的**静态刷题与期末复习网站**通用构建 Skill，沉淀自多轮真实学习场景迭代，开箱即带全套前端干净骨架、自动化文档/题库/二维码脚本与上线前功能对齐回归检测闭环。

## 核心亮点

- **彻底去旧节日与旧学科耦合**：默认纯净中性护眼配色与语义化 CSS 变量体系，所有学科配置收口于 `site.config.js`（强制独立 `storagePrefix` 防止同域多科目串台）。
- **第 0 步强制风格与学科画像询问关卡**：每次建站前必先询问视觉风格/配色（含 4 套护眼预设或自定义）、轻动效与鼓励语偏好、科目名称、**学科类型**（理工计算型 / 概念记忆与文科型 / 计算机工程型）、题型构成（含多选题/带图题）、公式模式、悬浮工具栏组件及模考组卷比例。
- **全功能基线 + 4 大复习增强升级（F01–F31）**：
  - 四大视图（刷题中心 / 模拟考场 / 知识库 / 复习看板）+ 浅/深双主题
  - 多维筛选（关键词 / 题型含**多选题** / 状态含 **`⏰ 待复习` 间隔重复队列** / 章节小节树）+ 三模式（刷题 / 背题 / 连对 2 次移出错题消灭）
  - **考点双向联动与举一反三**：每题支持 `tags` 考点标签、**4 段式结构化解析**（`【考查考点】/【题眼突破】/【核心推导】/【干扰项排雷】`）、一键「📘 查看对应考点」直达知识库原文脉冲定位、一键「🔁 练同类变式」专练同簇变式题
  - **错因一键归类与看板诊断**：答错或待巩固可一键标记错因（概念混淆 / 公式记错 / 计算粗心 / 审题漏条件 / 思路卡壳），在复习看板生成「🏷️ 错因分布诊断」并支持点击直达对应错因题组
  - **知识库「👁️ 挖空背诵模式（Active Recall）」**：一键遮盖加粗关键词、代码与公式，点击单块揭晓或全部显示/遮盖，把知识库变成主动回忆背诵卡
  - **考前急救册一键导出（打印 / 存 PDF）**：自动汇总错题、收藏、需巩固与有笔记题目，内嵌文字笔记、手写笔记与题干/解析圈画缩略图，一键打印或另存 PDF
  - **题干直接圈画 + 答案与解析直接绘画写字**（5 色画笔 + 荧光笔 + 橡皮 + 撤销/显隐/清空，归一化矢量持久化）
  - **无限可拖动缩放手写画板**（单题手写笔记、模拟考主观题作答 + 交卷缩略预览、全屏悬浮草稿纸 + 一键存入本题笔记），专为**普通电容笔**与触控防误触优化
  - **双重本地持久化**（IndexedDB 大容量主存 + localStorage 轻量秒开镜像 + 断点恢复 + 存储诊断 + JSON/文本备份码）
  - **手机 / 平板 / 电脑全端响应式**（手机双行带文字导航、竖排底栏、可折叠悬浮工具栏、零横向溢出）
- **100% 无损省额引擎（零功能/零内容折损）**：
  - `analyze_materials.py`：0 AI 额度先做本地资料体检（字数/题量/已有解析占比/推荐批次数），避免 AI 盲目试探读取；
  - `apply_theme.py`：0 Token 一键套护眼主题预设、`manifest.json`、`index.html` 与 `site.config.js`，彻底省掉读取 220KB `app.js` 与 74KB `style.css` 全文的输入开销；
  - `build_knowledge.py`：Markdown 知识库写完一键无损打包进 `knowledge.js`，砍掉 50% 重复输出 Token 且 0 转义 bug；
  - `patch_questions.py`：自动跳过原稿已完整题目，仅把缺 4 段式解析/`tags`/`kbAnchor` 的题目按 25 题紧凑切片，补完一键合并并全量质检，杜绝反复读写整份大体积 `questions.js`。
- **上游文档/题库质检 + 上线前自动对齐检测**：
  - `convert_docs_to_md.py` 自动提取 `.docx`/`.pdf` 内嵌插图至 `assets/` 并生成相对 Markdown 链接；
  - `extract_questions.py` 支持多选题、自动重题检测、高相似变式聚类（自动回填 `variantGroup`）及 `--audit-out` 交叉复核报告；
  - `verify_parity.py` 自动执行静态基线 F01–F31 + 去残留纯净度 + 数据健康 + Playwright 四视口运行态 E2E 冒烟，自动输出 `parity_report.md`。

## 目录结构

```text
exam-quiz-builder/
├── SKILL.md                        # 触发描述、强制第 0 步关卡、无损省额铁律与完整 6 步 SOP
├── templates/web_app/              # 干净无节日/无旧学科硬编码的前端骨架
│   ├── index.html
│   ├── style.css
│   ├── app.js
│   ├── site.config.js
│   ├── questions.js                # 含多选题、tags、kbAnchor、variantGroup 与 4 段式解析的示例题库
│   ├── knowledge.js                # 可独立运行的通用示例知识库
│   ├── manifest.json
│   └── icon.svg
├── scripts/
│   ├── analyze_materials.py        # 0 额度本地资料体检与分批规划
│   ├── convert_docs_to_md.py       # .doc/.docx/.pdf/图片清单 -> UTF-8 Markdown（含自动提取内嵌插图）
│   ├── build_knowledge.py          # Markdown 无损打包 knowledge.js（消除双倍输出 Token）
│   ├── extract_questions.py        # Markdown -> questions.js 提取、变式聚类与 --audit-out 交叉复核
│   ├── patch_questions.py          # 题库无损差量切片导出与紧凑补丁合并质检
│   ├── apply_theme.py              # 0 Token 一键套主题预设与基础站点配置
│   ├── verify_parity.py            # 功能对齐（F01–F31）与四视口 E2E 回归自动检测脚本
│   ├── generate_qr.py              # 零依赖终端 ASCII + 高清 PNG 二维码生成
│   └── bundle_single_file.py       # 打包 zip / 单文件离线 HTML
└── references/
    ├── feature_baseline.md         # 功能基线（F01–F31）与真机抽检标准
    ├── data_schema.md              # site.config.js / questions.js / knowledge.js 规范
    ├── theme_presets.md            # 4 套护眼浅/深色主题变量预设
    └── deploy_guide.md             # GitHub Pages / EdgeOne / Netlify 部署备忘
```

## 快速安装与自检

1. **安装到本机 Antigravity 全局 Skill 目录**：将整个目录放入 `~/.gemini/config/skills/exam-quiz-builder/`（或工作区 `.agents/skills/exam-quiz-builder/`）。
2. **运行功能对齐自检（以内置模板为基准）**：
   ```bash
   python3 scripts/verify_parity.py templates/web_app --report parity_report.md
   ```
3. **生成公网链接二维码**：
   ```bash
   python3 scripts/generate_qr.py "https://your-site.github.io/your-quiz/" --png qrcode.png
   ```
