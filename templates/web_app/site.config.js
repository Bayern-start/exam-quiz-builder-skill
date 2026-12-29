/* ==========================================================================
   通用跨科目刷题网站配置 — site.config.js
   每次建站必须按科目修改 storagePrefix（防止同域名下不同科目数据串台），
   并根据用户在第 0 步选定的风格与功能配置修改主题与工具栏。
   ========================================================================== */
window.SITE_CONFIG = {
  // 科目基础信息
  subject: {
    name: "通用课程期末复习",
    shortTitle: "期末刷题",
    pageTitle: "通用课程期末复习 · 刷题与自测系统",
    searchPlaceholder: "搜索题干、公式、关键词、答案…",
    headerBadge: "", // 留空则不显示徽章；仅在用户明确要求时填写（如 "期末冲刺"）
  },

  // 独立本地存储前缀（必填！不同科目必须唯一，仅限字母/数字/下划线）
  storagePrefix: "demo_course_quiz_v1",

  // 主题标签与浏览器地址栏颜色（需与 style.css 中的配色保持一致）
  theme: {
    presetName: "neutral-paper",
    lightLabel: "浅色护眼",
    darkLabel: "深色专注",
    lightThemeColor: "#F6F7F9",
    darkThemeColor: "#11161D",
  },

  // 公式渲染模式: "katex"（KaTeX + 离线纯 HTML 双保险）| "html"（仅 HTML <sub>/<sup>）
  formulaMode: "katex",

  // 装饰动效与鼓励语（默认纯净无节日特效；仅在用户第 0 步明确启用时开启）
  effects: {
    ambient: "none", // "none" | "particles"
    ambientToggleLabel: "轻动效",
    ambientToggleIcon: "✨",
    sparkles: false,
    sparkleIcons: ["✨", "⭐", "🎯"],
    celebrationModal: true,
    encouragements: [],
    streakMilestone: 5,
  },

  // 题型配置（subjectiveTypes 中的题型启用无限手写作答板 + SOP 提示 + 三档自评；多选题自动启用多选提交）
  questionTypes: ["选择题", "多选题", "判断题", "填空题", "计算题"],
  subjectiveTypes: ["填空题", "计算题", "简答题", "论述题"],
  typeShortLabels: {
    选择题: "单选",
    多选题: "多选",
    判断题: "判断",
    填空题: "填空",
    计算题: "计算",
    简答题: "简答",
    论述题: "论述",
  },

  // 错因归类标签（可按学科微调，例如文科可把“公式用错”改为“要点遗漏”）
  errorReasons: [
    { key: "concept", label: "概念记混" },
    { key: "formula", label: "公式/方法用错" },
    { key: "reading", label: "审题漏条件" },
    { key: "careless", label: "计算/细节粗心" },
  ],

  // 轻量间隔重复复习节奏（单位：分钟；分别对应：刚做错 / 需巩固 / 错题首次答对 / 掌握后巩固）
  spacedRepetitionMin: {
    wrong: 20,
    review: 120,
    clearing: 720,
    mastered: 4320,
  },

  // 章节排序与权重（留空则按题库出现顺序自动归集，权重默认为 10）
  chapterOrder: [],
  chapterWeights: {},
  defaultExpandedChapters: 1, // 默认展开前 N 个章节

  // 模拟考场组卷预设（可按科目考试结构自由修改）
  examPresets: [
    {
      key: "standard",
      name: "📝 标准全真模拟卷",
      desc: "按核心题型与章节权重自动组卷，限时 90 分钟，完整还原考场节奏。",
      durationMin: 90,
      rules: [
        { type: "选择题", count: 15, points: 2 },
        { type: "判断题", count: 10, points: 1 },
        { type: "填空题", count: 10, points: 2 },
        { type: "计算题", count: 4, points: 10 },
      ],
    },
    {
      key: "sprint",
      name: "⚡ 考前速测冲刺卷",
      desc: "精选高频题型快速摸底，限时 30 分钟，适合碎片时间自测。",
      durationMin: 30,
      rules: [
        { type: "选择题", count: 8, points: 2 },
        { type: "判断题", count: 4, points: 1 },
        { type: "填空题", count: 4, points: 3 },
        { type: "计算题", count: 1, points: 10 },
      ],
    },
  ],

  // 知识库文档 Tab 配置（需与 knowledge.js 中 docs 的键一致）
  knowledgeDocs: [
    { id: "summary", label: "📘 核心考点与公式", mobileLabel: "核心考点" },
    { id: "sop", label: "📗 解题 SOP 模板", mobileLabel: "解题SOP" },
  ],

  // 右侧悬浮工具栏组件开关与计算器快捷按键
  tools: {
    sop: { enabled: true, icon: "📖", label: "速查", tabLabel: "📖 公式&SOP" },
    reference: { enabled: true, icon: "📋", label: "速查表", tabLabel: "📋 常用表" },
    calc: {
      enabled: true,
      icon: "🧮",
      label: "计算",
      tabLabel: "🧮 计算器",
      // 学科专属快捷行（可按学科自定义；设为 [] 则隐藏该行）
      quickKeys: [
        { label: "×10^ (EE)", insert: "e" },
        { label: "π", insert: "π" },
        { label: "1/x", unary: "inv" },
      ],
    },
    scratch: { enabled: true, icon: "✏️", label: "草稿" },
  },
};
