/* 示例题库（建站时由 scripts/extract_questions.py 自动覆盖生成） */
window.QUESTION_BANK = [
  {
    id: 1,
    chapter: "第一章 核心概念与基础方法",
    section: "1-1 基本定义与规则",
    type: "选择题",
    question: "在国际单位制（SI）中，表示能量或功的标准导出单位是（ ）。",
    options: [
      "A. 牛顿（N）",
      "B. 焦耳（J）",
      "C. 瓦特（W）",
      "D. 帕斯卡（Pa）"
    ],
    answer: "B",
    explanation: "考查知识点：国际单位制基本导出单位。功与能量的标准单位为焦耳（1 J = 1 N·m）；N 为力的单位，W 为功率单位，Pa 为压强单位，故正确答案为 B。"
  },
  {
    id: 2,
    chapter: "第一章 核心概念与基础方法",
    section: "1-1 基本定义与规则",
    type: "判断题",
    question: "在误差分析中，精密度高一定意味着准确度高。",
    options: [],
    answer: "×",
    explanation: "考查知识点：精密度与准确度的区别。精密度反映多次平行测定结果之间的接近程度（受随机误差影响），而准确度反映测定值与真值的接近程度；若存在较大系统误差，精密度高但准确度仍可能很低，因此该说法错误。"
  },
  {
    id: 3,
    chapter: "第一章 核心概念与基础方法",
    section: "1-2 常用公式与关系",
    type: "填空题",
    question: "将 0.00450 写成标准科学计数法应为 ______，该数值包含 ______ 位有效数字。",
    options: [],
    answer: "4.50×10<sup>-3</sup>；3",
    explanation: "考查知识点：有效数字修约与科学计数法。数字左侧用于定位的 0 不计为有效数字，右侧末尾的 0 计为有效数字，故 0.00450 有 3 位有效数字，标准写法为 4.50×10<sup>-3</sup>。"
  },
  {
    id: 4,
    chapter: "第一章 核心概念与基础方法",
    section: "1-2 常用公式与关系",
    type: "计算题",
    question: "某实验进行 4 次平行测定，测得结果为 10.12、10.16、10.14、10.18。请计算平均值 $\\overline{x}$ 与样本标准偏差 $s$。",
    options: [],
    answer: "平均值 $\\overline{x} = 10.15$；样本标准偏差 $s \\approx 0.026$。",
    explanation: "步骤 1：计算平均值 $\\overline{x} = \\frac{10.12+10.16+10.14+10.18}{4} = 10.15$。\n步骤 2：计算各偏差平方和 $\\sum (x_i - \\overline{x})^2 = (-0.03)^2 + 0.01^2 + (-0.01)^2 + 0.03^2 = 0.0020$。\n步骤 3：代入样本标准偏差公式 $s = \\sqrt{\\frac{0.0020}{4-1}} \\approx 0.0258 \\approx 0.026$。"
  },
  {
    id: 5,
    chapter: "第二章 综合应用与模型推导",
    section: "2-1 线性模型与函数变换",
    type: "选择题",
    question: "若变量 $y$ 与 $x$ 满足关系 $y = a \\cdot e^{bx}$（$a > 0$），对两边取自然对数后得到的线性方程是（ ）。",
    options: [
      "A. $\\ln y = \\ln a + bx$",
      "B. $\\ln y = a + b\\ln x$",
      "C. $\\lg y = \\lg a + bx$",
      "D. $y = \\ln a + bx$"
    ],
    answer: "A",
    explanation: "考查知识点：指数函数线性化。两边同时取自然对数 $\\ln$，由对数运算法则 $\\ln(a \\cdot e^{bx}) = \\ln a + \\ln(e^{bx}) = \\ln a + bx$，可知选 A。"
  },
  {
    id: 6,
    chapter: "第二章 综合应用与模型推导",
    section: "2-1 线性模型与函数变换",
    type: "判断题",
    question: "当样本容量增大时，在相同置信度下平均值置信区间的宽度通常会变窄。",
    options: [],
    answer: "√",
    explanation: "考查知识点：置信区间宽度影响因素。置信区间半宽为 $\\frac{t \\cdot s}{\\sqrt{n}}$，随着测定次数 $n$ 增大，$\\sqrt{n}$ 增大且临界值 $t$ 减小，因此置信区间会更窄，估计更精确。"
  },
  {
    id: 7,
    chapter: "第二章 综合应用与模型推导",
    section: "2-2 典型综合计算",
    type: "填空题",
    question: "当 $x = 2$ 时，函数 $f(x) = x^3 - 3x + 1$ 的一阶导数 $f'(2)$ 等于 ______。",
    options: [],
    answer: "9",
    explanation: "考查知识点：多项式求导。$f'(x) = 3x^2 - 3$，代入 $x = 2$ 得 $f'(2) = 3 \\times 4 - 3 = 9$。"
  },
  {
    id: 8,
    chapter: "第二章 综合应用与模型推导",
    section: "2-2 典型综合计算",
    type: "计算题",
    question: "已知某过程遵循一级衰减规律 $c(t) = c_0 e^{-kt}$，其中 $k = 0.10\\ \\text{min}^{-1}$。求半衰期 $t_{1/2}$。",
    options: [],
    answer: "$t_{1/2} = \\frac{\\ln 2}{k} \\approx 6.93\\ \\text{min}$",
    explanation: "步骤 1：半衰期定义为 $c(t_{1/2}) = \\frac{1}{2}c_0$。\n步骤 2：代入公式得 $e^{-k t_{1/2}} = 0.5$，两边取自然对数得 $k t_{1/2} = \\ln 2 \\approx 0.693$。\n步骤 3：计算 $t_{1/2} = \\frac{0.693}{0.10} = 6.93\\ \\text{min}$。"
  }
];
