# exam-quiz-builder Skill

可跨任意科目复用的**静态刷题与期末复习网站**通用构建 Skill，沉淀自多轮真实学习场景迭代，开箱即带全套前端干净骨架、自动化文档/题库/二维码脚本与上线前功能对齐回归检测闭环。

## 核心亮点

- **彻底去旧节日与旧学科耦合**：默认纯净中性护眼配色与语义化 CSS 变量体系，所有学科配置收口于 `site.config.js`（强制独立 `storagePrefix` 防止同域多科目串台）。
- **第 0 步强制风格询问关卡**：每次建站前必先询问视觉风格/配色（含 4 套护眼预设或自定义）、轻动效与鼓励语偏好、科目名称、公式模式、悬浮工具栏组件及模考组卷比例。
- **全功能基线完整保留**：
  - 四大视图（刷题中心 / 模拟考场 / 知识库 / 复习看板）+ 浅/深双主题
  - 多维筛选（关键词 / 题型 / 状态 / 章节小节树）+ 三模式（刷题 / 背题 / 连对 2 次移出错题消灭）
  - **题干直接圈画 + 答案与解析直接绘画写字**（5 色画笔 + 荧光笔 + 橡皮 + 撤销/显隐/清空，归一化矢量持久化）
  - **无限可拖动缩放手写画板**（单题手写笔记、模拟考主观题作答 + 交卷缩略预览、全屏悬浮草稿纸 + 一键存入本题笔记），专为**普通电容笔**与触控防误触优化
  - **双重本地持久化**（IndexedDB 大容量主存 + localStorage 轻量秒开镜像 + 断点恢复 + 存储诊断 + JSON/文本备份码）
  - **手机 / 平板 / 电脑全端响应式**（手机双行带文字导航、竖排底栏、可折叠悬浮工具栏、零横向溢出）
- **自动化功能对齐与回归检测（`scripts/verify_parity.py`）**：静态基线 F01–F27 + 去残留纯净度 + 数据健康 + Playwright 四视口运行态 E2E 冒烟，自动输出 `parity_report.md`。

## 目录结构

```text
exam-quiz-builder/
├── SKILL.md                        # 触发描述、强制第 0 步关卡与完整 6 步 SOP
├── templates/web_app/              # 干净无节日/无旧学科硬编码的前端骨架
│   ├── index.html
│   ├── style.css
│   ├── app.js
│   ├── site.config.js
│   ├── questions.js                # 可独立运行的通用示例题库
│   ├── knowledge.js                # 可独立运行的通用示例知识库
│   ├── manifest.json
│   └── icon.svg
├── scripts/
│   ├── convert_docs_to_md.py       # .doc/.docx/.pdf/图片清单 -> UTF-8 Markdown
│   ├── extract_questions.py        # Markdown -> questions.js 提取骨架与质检
│   ├── verify_parity.py            # 功能对齐与回归自动检测脚本
│   ├── generate_qr.py              # 零依赖终端 ASCII + 高清 PNG 二维码生成
│   └── bundle_single_file.py       # 打包 zip / 单文件离线 HTML
└── references/
    ├── feature_baseline.md         # 原网站 F01–F27 功能基线与真机抽检标准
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
