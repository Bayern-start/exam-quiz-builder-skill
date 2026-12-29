# 数据与配置规范（Data & Config Schema）

本模板由 3 个独立 JS 数据/配置文件驱动，全部通过相对路径在 `index.html` 中按顺序加载：
1. `./site.config.js` → `window.SITE_CONFIG`
2. `./questions.js` → `window.QUESTION_BANK`
3. `./knowledge.js` → `window.SITE_KNOWLEDGE`

---

## 1. `site.config.js`（`window.SITE_CONFIG`）

```js
window.SITE_CONFIG = {
  subject: {
    name: "课程全称",                  // 必填：顶栏与看板标题
    shortTitle: "课程简称",            // 必填：iPad 主屏幕短名称（≤6字最佳）
    pageTitle: "浏览器标签页标题",
    searchPlaceholder: "搜索题干、公式、关键词、答案…",
    headerBadge: ""                    // 可选：默认留空；仅用户要求时填写
  },

  // 【必填且必须每科唯一】仅限字母、数字、下划线、连字符
  // 系统自动派生 localStorage 键名与 IndexedDB 库名，杜绝同域名多科目串台
  storagePrefix: "course_slug_2026_v1",

  theme: {
    presetName: "academic-slate",      // 参考 references/theme_presets.md
    lightLabel: "浅色护眼",
    darkLabel: "深色专注",
    lightThemeColor: "#F6F7F9",        // 同步到 <meta name="theme-color">
    darkThemeColor: "#11161D"
  },

  formulaMode: "katex",                // "katex" | "html"

  effects: {
    ambient: "none",                   // "none"（默认纯净）| "particles"（柔和微粒）
    ambientToggleLabel: "轻动效",
    ambientToggleIcon: "✨",
    sparkles: false,                   // 答对粒子反馈，默认 false
    sparkleIcons: ["✨", "⭐", "🎯"],
    celebrationModal: true,            // 阶段里程碑弹窗（连对/通关/交卷）
    encouragements: [],                // 答对鼓励语数组，留空则不弹
    streakMilestone: 5                 // 每连对 N 题弹出里程碑弹窗（0 表示关闭）
  },

  questionTypes: ["选择题", "多选题", "判断题", "填空题", "计算题"],
  subjectiveTypes: ["填空题", "计算题", "简答题", "论述题"],
  typeShortLabels: { 选择题: "选择", 多选题: "多选", 判断题: "判断", 填空题: "填空", 计算题: "计算" },

  // 错题一键归类标签（用于错题本与看板错因分布诊断）
  errorReasons: ["概念混淆", "公式记错", "计算粗心", "审题漏条件", "思路卡壳"],

  // 轻量间隔复习队列间隔（单位：分钟）
  spacedRepetitionMin: {
    wrong: 10,         // 答错后 10 分钟进入待复习
    wrongClear1: 60,   // 错题消灭进度 1/2 后 1 小时再复测
    review: 720,       // 标记「需巩固」后 12 小时复测
    mastered: 4320     // 已掌握后 3 天回炉巩固
  },

  chapterOrder: [],                    // 可选：指定章节排序；留空按题库出现顺序
  chapterWeights: {},                  // 可选：{ "第一章 ...": 20 }，用于模拟考加权抽题
  defaultExpandedChapters: 1,

  examPresets: [
    {
      key: "standard",
      name: "📝 标准全真模拟卷",
      desc: "覆盖全部重点章节。",
      durationMin: 90,
      rules: [
        { type: "选择题", count: 15, points: 2 },
        { type: "多选题", count: 5, points: 3 },
        { type: "判断题", count: 10, points: 1 },
        { type: "填空题", count: 10, points: 2 },
        { type: "计算题", count: 4, points: 10 }
      ]
    }
  ],

  knowledgeDocs: [
    { id: "summary", label: "📘 核心考点与公式", mobileLabel: "核心考点" },
    { id: "sop", label: "📗 解题 SOP 模板", mobileLabel: "解题SOP" }
  ],

  tools: {
    sop: { enabled: true, icon: "📖", label: "速查", tabLabel: "📖 公式&SOP" },
    reference: { enabled: true, icon: "📋", label: "速查表", tabLabel: "📋 常用表" },
    calc: {
      enabled: true,
      icon: "🧮",
      label: "计算",
      tabLabel: "🧮 计算器",
      quickKeys: [                     // 最多 4 个；支持 insert（插入字符）或 unary（内置一元函数）
        { label: "×10^ (EE)", insert: "e" },
        { label: "π", insert: "π" },
        { label: "1/x", unary: "inv" }
      ]
      // 内置 unary 支持：lg, ln, tenx, sqrt, cbrt, sq, inv, neg, neg_lg, sub14
    },
    scratch: { enabled: true, icon: "✏️", label: "草稿" }
  }
};
```

---

## 2. `questions.js`（`window.QUESTION_BANK`）

数组形式，每条题目对象必须包含以下 **8 个必填字段**，并强烈建议补充 **3 个学习增强字段**：

| 字段 | 类型 | 必填 | 规范说明 |
| --- | --- | --- | --- |
| `id` | `number` | 必填 | 全局唯一正整数，推荐从 `1` 连续递增 |
| `chapter` | `string` | 必填 | 所属章名（如 `"第一章 误差与数据处理"`），用于左侧树、看板与权重抽题 |
| `section` | `string` | 必填 | 所属小节名（如 `"1-1 基本概念"`），不可为空 |
| `type` | `string` | 必填 | 题型名称（`"选择题"` / `"多选题"` / `"判断题"` / `"填空题"` / `"计算题"` / `"简答题"` / `"论述题"`），需与 `site.config.js` 对齐 |
| `question` | `string` | 必填 | 题干正文；上下标用闭合 `<sub>`/`<sup>`，复杂公式用 `$...$` / `$$...$$`，表格用干净 `<table>`，配图用相对路径 `<img src="./assets/...">` |
| `options` | `string[]` | 必填 | 单选/多选题为非空字符串数组（如 `["A. ...", "B. ...", "C. ...", "D. ..."]`）；判断题与主观题为 `[]` |
| `answer` | `string` | 必填 | 单选题为单个大写字母（如 `"B"`）；多选题为排序大写字母串（如 `"ABD"`）；判断题为 `"√"` 或 `"×"`；主观题为完整参考答案 |
| `explanation` | `string` | 必填 | 详细中文解析（推荐 100% 覆盖），推荐采用 **4 段式结构**：`【考查考点】`/`【题眼突破】`/`【核心推导】`/`【干扰项排雷】`；禁止残留未渲染的 Markdown `**` 符号 |
| `tags` | `string[]` | 推荐 | 1~3 个精准考点标签（如 `["间隔重复", "主动回忆"]`），前端渲染为可点击标签并支持搜索与自动关联同类题 |
| `kbAnchor` | `object` | 推荐 | `{ docId: "summary", heading: "目标小节标题片段" }`，前端答完题可直接点「📘 查看对应考点」直达知识库对应标题并高亮脉冲提示 |
| `variantGroup` | `string` | 推荐 | 同类变式组标识（如 `"vg_001"`，可由 `extract_questions.py` 自动聚类回填），前端可一键「🔁 练同类变式」举一反三 |

---

## 3. `knowledge.js`（`window.SITE_KNOWLEDGE`）

```js
window.SITE_KNOWLEDGE = {
  // 键名须与 site.config.js 中 knowledgeDocs[].id 一一对应
  docs: {
    summary: {
      title: "核心考点与公式汇总",
      content: "# Markdown 正文（支持标题、表格、引用、清单、行内 $...$ 与块级 $$...$$ 公式）"
    },
    sop: {
      title: "大题解题 SOP 模板",
      content: "# Markdown 正文"
    }
  },
  // 右侧抽屉「公式&SOP速查」卡片 + 主观题自动智能匹配
  sopCards: [
    {
      id: "sop_1",
      title: "模板名称",
      chapters: ["第一章"],            // 匹配 chapter.startsWith(...)
      keywords: ["关键词1", "关键词2"], // 匹配题干关键词
      steps: ["第 1 步：...", "第 2 步：..."]
    }
  ],
  // 右侧抽屉「常用速查表」分组（任意学科通用）
  referenceGroups: [
    {
      title: "📌 分组标题",
      items: [
        // 带 value 时渲染为可点击按钮（一键填入计算器或复制）；不带 value 时右侧显示 note
        { label: "条目名", value: "3.14159", display: "3.14159", unit: "" },
        { label: "纯文字速记条目", note: "右侧补充说明" }
      ]
    }
  ]
};
```
