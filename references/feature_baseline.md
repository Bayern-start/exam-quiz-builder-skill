# 原网站功能基线清单（Feature Baseline）

本清单汇总了《刷题网站》全生命周期两轮迭代沉淀出的全部保留功能、交互细节、DOM/代码锚点及验收标准，作为 `scripts/verify_parity.py` 自动比对与回归校验的**唯一基准答案**。

---

## 1. 整体架构、PWA 与多设备响应式

| 编号 | 功能项 | DOM / 代码锚点 | 验收标准 |
| --- | --- | --- | --- |
| F01 | 四大主视图 Tab 切换 | `#view-study`, `#view-exam`, `#view-knowledge`, `#view-dashboard`, `.tab-btn[data-view]` | 点击任一 Tab 平滑切换，正确高亮 `active` 与 `aria-selected`，切换时刷新待保存输入并释放全屏滚动锁 |
| F02 | 浅色 / 深色双主题切换 | `#btnThemeToggle`, `#btnSettingTheme`, `[data-theme="dark"]` | 浅/深色切换持久化保存；深色下画布黑笔自动反色为浅白；同步更新 `meta[name="theme-color"]` |
| F03 | 移动端/iPad PWA 元标签 | `viewport` (`viewport-fit=cover`), `apple-mobile-web-app-capable`, `apple-mobile-web-app-status-bar-style`, `apple-mobile-web-app-title`, `manifest.json`, `icon.svg` | 添加到主屏幕后可全屏独立运行，图标与标题配置正确 |
| F04 | 多设备全端响应式 | `@media (max-width: 1220px)`, `(max-width: 959px)`, `(max-width: 640px)`, `(max-width: 520px)` | 手机（375px）双行顶栏保留 4 个带文字导航标签 + 底部 5 键竖排不裁切；平板（768/820px）单行顶栏不溢出且侧栏改侧滑抽屉；电脑（1280px+）常驻侧栏 + 右侧竖排工具栏不重叠；全视口零横向溢出 |
| F05 | 全相对路径与离线可用 | `./style.css`, `./site.config.js`, `./questions.js`, `./knowledge.js`, `./app.js`, `./manifest.json`, `./icon.svg` | 无绝对路径、无外部硬依赖（KaTeX 不可用时自动降级为内置纯前端公式渲染器） |

---

## 2. 视图一：刷题中心

| 编号 | 功能项 | DOM / 代码锚点 | 验收标准 |
| --- | --- | --- | --- |
| F06 | 多维筛选器 | `#studySearchInput`, `#btnClearSearch`, `#typeChipGroup`, `#statusChipGroup`, `#chapterTree`, `#btnSelectAllCh`, `#btnClearAllCh` | 支持关键词搜题干/选项/答案/解析/笔记、按题型、按状态（未做/错题本/收藏/有笔记）、按章/小节树（含半选态）自由组合筛选 |
| F07 | 三种学习模式 | `#modeGroup .mode-btn[data-mode="practice"|"recite"|"wrong_clear"]` | 刷题（即时判分/自评）、背题（直接展开答案解析）、消灭错题（仅筛错题本）切换正常 |
| F08 | 错题连续答对 2 次移出 | `clearStreak >= 2`, `recordOutcome()` | 错题状态答对第 1 次记 `1/2`，连续答对第 2 次自动转 `mastered` 移出错题本；答错则清零 `clearStreak` 并累加 `wrongCount` |
| F09 | 选择/判断即时判分、回显与重做 | `.option-btn`, `prev.lastChoice`, `#btnRedoQuestion` | 点击选项立刻显示对错高亮与参考答案/解析；切题返回或刷新后仍保留上次选项；点「重做本题」可清零重选 |
| F10 | 主观题 SOP 提示与三档自评 | `#btnShowSopHint`, `#btnRevealSubjAns`, `.rate-btn` (`mastered`/`review`/`wrong`) | 填空/计算/简答等主观题可先看智能匹配的 SOP 模板提示，展开答案后可一键自评 |
| F11 | 题单导航与底部常驻操作栏 | `#studyCounter`, `#btnShuffle`, `#btnOpenQNav`, `#qNavModal`, `#studyBottomBar` (`#btnPrevQ`, `#btnToggleAnswer`, `#btnFavQ`, `#btnQuickScratch`, `#btnNextQ`) | 按钮触控高度 ≥ 48px（手机端紧凑竖排）；支持随机打乱、题号网格按状态着色跳转、收藏切换 |
| F12 | 题干直接圈画批注（持久） | `#btnStemDrawToggle`, `#stemStage`, `#stemDrawCanvas`, `state.stemMarks` | 归一化 `[0..1000]` 矢量画布叠在题干上；5 色画笔 + 荧光笔 + 橡皮 + 细/粗 + 撤销 + 暂隐/显示 + 清空；普通电容笔防滚动选字；切题/刷新/改屏宽仍精准保留 |
| F13 | 答案与解析直接绘画写字（持久） | `#btnExpDrawToggle`, `#expStage`, `#expDrawCanvas`, `state.expMarks` | 展开答案后可直接在参考答案与解析区圈画写字荧光标记，功能与题干圈画完全一致，计入「有笔记」筛选与存储统计 |
| F14 | 单题无限手写笔记 + 文字笔记双模式 | `#handNoteBox`, `#hnCanvas`, `.hn-hud`, `#qNoteInput`, `mountInfiniteCanvasBoard` | 兼容普通电容笔与单点圆点（写小数点不漏点）；支持无限画布双指拖移缩放 + `✋ 拖动` + 滚轮缩放 + HUD（缩放/向下新空间/回原点）+ 4 色/3 粗细/橡皮/撤销/清空/3 种底纹/加高/全屏写（锁定滚动）；文字笔记实时防抖并在 `blur`/切题/退出时立即落盘 |

---

## 3. 视图二：模拟考场

| 编号 | 功能项 | DOM / 代码锚点 | 验收标准 |
| --- | --- | --- | --- |
| F15 | 多套可配置权重组卷 | `SITE_CONFIG.examPresets`, `startNewExam`, `sampleWeighted` | 按配置题型数量、分值与章节权重自动抽题组卷，并展示最近模考历史成绩 |
| F16 | 倒计时、答题卡与标疑 | `#examTimerText`, `.sheet-grid`, `.sheet-num`, `#btnFlagExamQ`, `#btnSubmitExam`, `#btnQuitExam` | 仅在考场视图走字（≤10 分钟标红），支持跳题、标疑、放弃确认、交卷确认 |
| F17 | 主观题无限手写作答板 + 考后缩略预览 | `#examHandBox`, `#exHnCanvas`, `ex.handAnswers`, `.exam-review-hand-canvas`, `renderCompactStrokesPreview` | 考场主观题支持无限手写作答/文字作答切换，交卷后在逐题解析中渲染手写作答缩略图供核对自评 |
| F18 | 成绩诊断报告与一键加错题 | `.exam-report-hero`, `.exam-ch-row`, `[data-sg-idx]`, `#btnAddWrongBatch`, `#btnRetakeExam` | 自动判分并输出各章正确率进度条；主观题三档自评实时更新总分；一键批量将错题加入错题本 |
| F19 | 模拟考断点恢复 | `state.activeExam`, `serializeExam`, `restoreExamFromState` | 考试中途刷新或切出再回，试卷、倒计时、已选答案、文字与手写作答完整恢复 |

---

## 4. 视图三：知识库 & 视图四：复习看板

| 编号 | 功能项 | DOM / 代码锚点 | 验收标准 |
| --- | --- | --- | --- |
| F20 | 知识库双/多文档 + 目录 + 高亮搜索 | `#kbDocSwitch`, `#kbTocList`, `#kbSearchInput`, `#kbSearchNav`, `#btnKbPrev`, `#btnKbNext`, `#kbArticle` | 完整 Markdown + 公式 + 表格渲染；目录（含公式）平滑跳转；关键词高亮及上/下一处定位；窄屏支持目录抽屉 |
| F21 | 复习看板与一键专攻薄弱章 | `#dashboardContainer`, `.kpi-grid`, `.ch-progress-row`, `.wrong-bar-row`, `#btnAttackWeakest` | 展示 4 项 KPI、各章掌握度条、错题分布图；点「一键专攻最薄弱章节」自动切回刷题中心并勾选最薄弱章 |

---

## 5. 右侧悬浮工具栏 & 全屏无限草稿纸

| 编号 | 功能项 | DOM / 代码锚点 | 验收标准 |
| --- | --- | --- | --- |
| F22 | 悬浮工具栏 + 窄屏折叠胶囊 | `#toolDock`, `.dock-btn[data-tool]`, `#btnDockCollapse`, `body.view-study` | 宽屏竖排右侧；窄屏底部横排，可点 `▾` 折叠成 `🧰` 胶囊；非刷题页自动贴底停靠 |
| F23 | 工具抽屉三大学科组件（可配置开关） | `#toolDrawer`, `data-tool="sop"|"reference"|"calc"` | SOP 速查支持过滤且自动置顶推荐当前题模板；速查表点击数值一键填入计算器/复制；科学计算器支持四则/科学函数/EE/历史记录/可配置学科快捷行 |
| F24 | 全屏无限草稿纸 + 存入本题笔记 | `#scratchOverlay`, `#scratchCanvas`, `.scratch-hud`, `#btnScratchSaveToNote`, `body.scroll-locked` | 无限世界坐标画布 + 双指拖放缩放 + `✋ 拖动` + 滚轮缩放 + HUD + 800 笔撤销 + 半透明/纯白切换 + 开启锁定页面滚动 + 包围盒归一化一键存入本题手写笔记 |

---

## 6. 双重本地持久化、备份、手势与快捷键

| 编号 | 功能项 | DOM / 代码锚点 | 验收标准 |
| --- | --- | --- | --- |
| F25 | 双重持久化与独立前缀 | `SITE_CONFIG.storagePrefix`, `IndexedDB` (`IDB_NAME`), `localStorage` (`CORE_STORAGE_KEY`), `navigator.storage.persist()` | 不同科目存储完全隔离；突破 5MB 上限；`blur`/`visibilitychange`/`pagehide`/`beforeunload` 强制落盘；刷新恢复上次题号、筛选、模式、视图与所有笔迹 |
| F26 | 存储状态胶囊、诊断卡与双重备份 | `#saveStatusBadge`, `#settingsModal`, `#storageDiagCard`, `#btnExportJson`, `#inputImportJson`, `#btnCopyBackupCode`, `#btnRestoreBackupCode`, `#btnResetProgress` | 实时诊断存储健康与数据体积；支持 JSON 文件导出导入、一键复制/粘贴文本备份码、二次确认重置 |
| F27 | 手势防误触与键盘快捷键 | `bindSwipeNavigation`, `keydown` (`ArrowLeft`/`ArrowRight`) | 左右滑切题在草稿纸/全屏手写/画板内/开启圈画/输入框/表格自动禁用；键盘左右键切题在输入框聚焦时自动禁用 |

---

## 7. 学习与复习增强模块（F28–F31）

| 编号 | 功能项 | DOM / 代码锚点 | 验收标准 |
| --- | --- | --- | --- |
| F28 | 多选题支持 + 考点标签 + 题库↔知识库锚点跳转 + 同类变式专练 | `isMultiChoiceType`, `#btnSubmitMulti`, `.q-tag-chip`, `#btnJumpKbAnchor`, `#btnPracticeVariants`, `jumpToKnowledgeAnchor`, `findVariantIds` | 刷题中心与模拟考场均支持多选题勾选与全对判分；点击考点标签可一键检索；答完题点「📘 查看对应考点」直达知识库目标标题并闪烁定位；点「🔁 练同类变式」进入变式专练并可一键退出 |
| F29 | 轻量间隔重复复习队列 + 错因一键归类与看板诊断 | `#chipStatusDue`, `isQuestionDueForReview`, `nextReviewAt`, `SITE_CONFIG.errorReasons`, `[data-err-reason]`, `[data-jump-reason]` | 错题/需巩固/已掌握按间隔自动排期并在 `⏰ 待复习` 显示到期数；答错或待巩固时展示错因标签胶囊一键归类，在复习看板统计错因分布并支持点击直达对应错因题组 |
| F30 | 知识库「👁️ 挖空背诵模式（Active Recall）」 | `#btnKbClozeToggle`, `#btnKbClozeToggleM`, `#btnKbClozeRevealAll`, `#kbClozeBanner`, `.kb-article.cloze-mode`, `.cloze-target`, `applyKbClozeUI` | 开启后自动遮盖知识库正文中的加粗关键词、行内代码与公式；点击任一遮盖块单独揭晓/重新遮盖；支持一键全部显示/全部遮盖 |
| F31 | 个人考前急救册一键导出（打印 / 存 PDF） | `#btnPrintCheatSheet`, `#btnDashCheatSheet`, `exportCheatSheet`, `renderOverlayStrokesToDataUrl`, `renderCompactStrokesToDataUrl` | 自动汇总错题、收藏、需巩固与有笔记题目，含文字笔记、手写笔记渲染图、题干/解析圈画缩略图及对应核心考点，生成干净打印排版页供 iPad/电脑一键存 PDF |

---

## 8. 真机人工复核项（自动化测试无法完全替代）

每次交付时应单独提醒用户在真实 iPad / 手机上花 30 秒点检：
1. 普通电容笔在「题干圈画 / 解析圈画 / 单题手写笔记 / 模拟考手写作答 / 全屏草稿纸」中书写是否顺滑、无误滚屏或长按选字弹窗；
2. 双指捏合缩放与拖移画布是否顺手，单点轻触写小数点是否清晰；
3. 题卡空白处左右滑动切题与画板内书写隔离是否自然；
4. iPad Safari「分享 → 添加到主屏幕」后图标、名称与全屏体验是否正常，关闭重开后做题记录与笔迹是否完整保留；
5. 知识库「👁️ 挖空背诵」点按揭晓与「🖨️ 导出考前急救册」在 Safari 打印预览/存 PDF 中的分页效果是否清晰。
