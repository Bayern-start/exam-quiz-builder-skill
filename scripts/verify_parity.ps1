<#
.SYNOPSIS
  0-Token 功能对齐与数据健康回归校验脚本（Windows PowerShell 原生版，免 Python/Node）
  对照 references/feature_baseline.md 执行 F01-F31 静态基线、纯净度与数据健康检查，输出 parity_report.md。
#>
param(
    [Parameter(Mandatory=$true, Position=0)]
    [string]$WebDir,
    [string]$ReportOut = "",
    [switch]$AllowHoliday,
    [switch]$AllowChem,
    [switch]$StrictPrefix
)
$ErrorActionPreference = "Stop"
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)

if (!(Test-Path $WebDir)) { throw "WebDir not found: $WebDir" }
if ([string]::IsNullOrWhiteSpace($ReportOut)) { $ReportOut = Join-Path $WebDir "parity_report.md" }

function Read-WebFile($name) {
    $p = Join-Path $WebDir $name
    if (Test-Path $p) { return [System.IO.File]::ReadAllText($p, $utf8NoBom) }
    return ""
}

$html = Read-WebFile "index.html"
$css = Read-WebFile "style.css"
$app = Read-WebFile "app.js"
$cfg = Read-WebFile "site.config.js"
$manifest = Read-WebFile "manifest.json"
$kb = Read-WebFile "knowledge.js"
$qjs = Read-WebFile "questions.js"
$combined = $app + "`n" + $html

$results = New-Object System.Collections.ArrayList
function Add-Res($code, $cat, $title, $ok, $okMsg, $failMsg, $warnOnly = $false) {
    $st = if ($ok) { "PASS" } elseif ($warnOnly) { "WARN" } else { "FAIL" }
    $msg = if ($ok) { $okMsg } else { $failMsg }
    [void]$results.Add([pscustomobject]@{ Code=$code; Cat=$cat; Title=$title; Status=$st; Detail=$msg })
}

# F01-F31 Static Baseline
$f01 = ($html.Contains('id="view-study"') -and $html.Contains('id="view-exam"') -and $html.Contains('id="view-knowledge"') -and $html.Contains('id="view-dashboard"') -and $combined.Contains('function switchView'))
Add-Res "F01" "功能基线" "四大主视图与 Tab 切换" $f01 "四大视图与 switchView 完整存在" "缺失主视图或 switchView"

$f02 = ($css.Contains('--bg-page') -and $css.Contains('--bg-surface') -and $css.Contains('--text-main') -and $css.Contains('--primary') -and $css.Contains('--danger') -and $css.Contains('--accent') -and $css.Contains('[data-theme="dark"]') -and $html.Contains('btnThemeToggle'))
Add-Res "F02" "功能基线" "语义化主题变量与深浅双模式" $f02 "语义化 CSS 变量与浅/深色切换齐全" "缺失变量或深色主题"

$f03 = ($html.Contains('viewport-fit=cover') -and $html.Contains('apple-mobile-web-app-capable') -and $html.Contains('apple-mobile-web-app-status-bar-style') -and $html.Contains('apple-mobile-web-app-title') -and $html.Contains('theme-color') -and $manifest.Contains('"display": "standalone"'))
Add-Res "F03" "功能基线" "iPad/移动端 PWA 与全屏标签" $f03 "PWA 元标签、manifest.json 与 icon 配置完整" "缺失 PWA 项"

$f04 = ($css.Contains('max-width: 1220px') -and $css.Contains('max-width: 959px') -and $css.Contains('max-width: 640px') -and $css.Contains('overflow-x: clip') -and $css.Contains('.tab-txt { display: inline; }') -and $html.Contains('btnDockCollapse') -and $css.Contains('dock-collapse-btn') -and $css.Contains('body:not(.view-study)'))
Add-Res "F04" "功能基线" "手机/平板/电脑全端响应式与折叠工具栏" $f04 "三端断点、手机端四标签与悬浮栏收起机制完整" "响应式或折叠栏缺失"

$absRefs = [regex]::Matches($html, '(?:src|href)=["''](?:file://|/[A-Za-z0-9_]|[A-Za-z]:\\)[^"'']*["'']')
$localRefs = [regex]::Matches($html, '(?:src|href)=["''](\./[^"'']+)["'']')
$missingLocal = @()
foreach ($m in $localRefs) {
    $rel = $m.Groups[1].Value.Substring(2) -replace '/', '\'
    if (!(Test-Path (Join-Path $WebDir $rel))) { $missingLocal += $rel }
}
$qImgs = [regex]::Matches($qjs, 'src=\\?"(\./assets/[^"\\]+)\\?"')
foreach ($m in $qImgs) {
    $rel = $m.Groups[1].Value.Substring(2) -replace '/', '\'
    if (!(Test-Path (Join-Path $WebDir $rel))) { $missingLocal += $rel }
}
Add-Res "F05" "功能基线" "全相对路径与本地资源完整性" ($absRefs.Count -eq 0 -and $missingLocal.Count -eq 0) "全部 $($localRefs.Count) 个入口资源及 $($qImgs.Count) 个题目插图均存在且为相对路径" "缺失资源或存在绝对路径: $($missingLocal -join ', ')"

$f06Miss = @("studySearchInput","btnClearSearch","typeChipGroup","statusChipGroup","chapterTree","btnSelectAllCh","btnClearAllCh") | Where-Object { -not $html.Contains($_) }
Add-Res "F06" "功能基线" "多维筛选与章节小节树" ($f06Miss.Count -eq 0) "搜索/题型/状态/章节树控件完整" "缺失: $($f06Miss -join ',')"

$f07 = ($html.Contains('data-mode="practice"') -and $html.Contains('data-mode="recite"') -and $html.Contains('data-mode="wrong_clear"') -and $combined.Contains('clearStreak >= 2') -and $combined.Contains('recordOutcome'))
Add-Res "F07-08" "功能基线" "三模式与错题连对 2 次自动移出" $f07 "刷题/背题/消灭错题与连对 2 次移出逻辑完整" "缺失模式或移出逻辑"

$f09 = ($combined.Contains('lastChoice') -and $combined.Contains('btnRedoQuestion') -and $combined.Contains('btnShowSopHint') -and $combined.Contains('self-rate-row'))
Add-Res "F09-10" "功能基线" "作答回显/重做与主观题 SOP+自评" $f09 "选项回显、重做、SOP 提示与三档自评完整" "缺失作答或主观题自评钩子"

$f11Miss = @("studyBottomBar","btnPrevQ","btnToggleAnswer","btnFavQ","btnQuickScratch","btnNextQ","btnOpenQNav","qNavModal") | Where-Object { -not $html.Contains($_) }
Add-Res "F11" "功能基线" "底部常驻操作栏与题号跳转弹窗" ($f11Miss.Count -eq 0) "底部 5 键与题号网格跳转弹窗完整" "缺失: $($f11Miss -join ',')"

$f12 = ($combined.Contains('btnStemDrawToggle') -and $combined.Contains('stemDrawCanvas') -and $combined.Contains('stemMarks') -and $combined.Contains('btnExpDrawToggle') -and $combined.Contains('expDrawCanvas') -and $combined.Contains('expMarks'))
Add-Res "F12-13" "功能基线" "题干与解析直接绘画写字圈画（持久）" $f12 "题干与解析矢量圈画引擎完整" "缺失圈画钩子"

$f14 = ($combined.Contains('handNoteBox') -and $combined.Contains('hnCanvas') -and $combined.Contains('hn-hud') -and $combined.Contains('qNoteInput') -and $combined.Contains('mountInfiniteCanvasBoard'))
Add-Res "F14" "功能基线" "单题无限拖动缩放手写笔记 + 文字笔记" $f14 "无限手写画板、HUD 与文字笔记完整" "缺失单题笔记钩子"

$f15Miss = @("startNewExam","sampleWeighted","examTimerText","sheet-grid","examHandBox","renderCompactStrokesPreview","exam-ch-row","btnAddWrongBatch","serializeExam") | Where-Object { -not $combined.Contains($_) }
Add-Res "F15-19" "功能基线" "模拟考场全流程（含手写作答/预览/续考）" ($f15Miss.Count -eq 0) "权重组卷、倒计时、答题卡、主观题手写/预览与续考齐全" "缺失: $($f15Miss -join ',')"

$f20 = ($combined.Contains('kbDocSwitch') -and $combined.Contains('kbTocList') -and $combined.Contains('kbSearchInput') -and $combined.Contains('kbSearchNav') -and $combined.Contains('markdownToHtmlWithToc') -and $combined.Contains('dashboardContainer') -and $combined.Contains('kpi-grid') -and $combined.Contains('ch-progress-row') -and $combined.Contains('wrong-bar-row') -and $combined.Contains('btnAttackWeakest'))
Add-Res "F20-21" "功能基线" "知识库（目录+高亮搜索）与复习看板" $f20 "知识库与复习看板核心能力完整" "缺失知识库或看板钩子"

$f22 = ($html.Contains('toolDock') -and $html.Contains('toolDrawer') -and $html.Contains('scratchOverlay') -and $html.Contains('scratchCanvas') -and $html.Contains('btnScratchSaveToNote') -and $html.Contains('btnScratchMoreSpace') -and $css.Contains('scroll-locked') -and $combined.Contains('scroll-locked'))
Add-Res "F22-24" "功能基线" "悬浮工具栏、无限草稿纸与滚动锁定" $f22 "工具抽屉、无限草稿纸、存入本题笔记与滚动锁定完整" "缺失悬浮栏或草稿纸钩子"

$f25 = ($combined.Contains('indexedDB') -and $combined.Contains('localStorage') -and $combined.Contains('navigator.storage.persist') -and $combined.Contains('pagehide') -and $combined.Contains('visibilitychange') -and $combined.Contains('STORAGE_PREFIX') -and $html.Contains('saveStatusBadge') -and $html.Contains('storageDiagCard') -and $html.Contains('btnExportJson') -and $html.Contains('inputImportJson') -and $html.Contains('btnCopyBackupCode') -and $html.Contains('btnRestoreBackupCode') -and $html.Contains('btnResetProgress'))
Add-Res "F25-26" "功能基线" "双重持久化、独立存储前缀与诊断/备份" $f25 "IndexedDB + localStorage 镜像、独立前缀与双重备份完整" "缺失持久化或备份控件"

$f27 = ($combined.Contains('bindSwipeNavigation') -and $combined.Contains('ArrowLeft') -and $combined.Contains('ArrowRight'))
Add-Res "F27" "功能基线" "左右滑动切题隔离与键盘快捷键" $f27 "滑动切题隔离与键盘快捷键完整" "缺失手势或快捷键"

$f28 = ($combined.Contains('isMultiChoiceType') -and $combined.Contains('btnJumpKbAnchor') -and $combined.Contains('btnPracticeVariants') -and $combined.Contains('findVariantIds') -and $combined.Contains('jumpToKnowledgeAnchor'))
Add-Res "F28" "功能基线" "多选题、考点锚点联动与同类变式专练" $f28 "多选、考点标签、知识库双向锚点跳转与变式专练完整" "缺失 F28 钩子"

$f29 = ($combined.Contains('chipStatusDue') -and $combined.Contains('isQuestionDueForReview') -and $combined.Contains('data-err-reason') -and $combined.Contains('data-jump-reason') -and $cfg.Contains('errorReasons'))
Add-Res "F29" "功能基线" "间隔重复待复习队列与错因归类诊断" $f29 "待复习队列与错因一键归类/看板诊断完整" "缺失 F29 钩子"

$f30 = ($combined.Contains('btnKbClozeToggle') -and $combined.Contains('btnKbClozeRevealAll') -and $combined.Contains('kbClozeBanner') -and $combined.Contains('applyKbClozeUI') -and $css.Contains('cloze-mode'))
Add-Res "F30" "功能基线" "知识库挖空背诵模式（Active Recall）" $f30 "知识库挖空遮盖、点击揭晓与全部显示完整" "缺失 F30 钩子"

$f31 = ($combined.Contains('btnPrintCheatSheet') -and $combined.Contains('exportCheatSheet') -and $combined.Contains('renderOverlayStrokesToDataUrl'))
Add-Res "F31" "功能基线" "个人考前急救册打印 / 存 PDF 导出" $f31 "考前急救册导出（含手写与圈画渲染）完整" "缺失 F31 钩子"

# Purity P01-P03
$scanFiles = @("index.html", "style.css", "app.js", "site.config.js", "manifest.json", "icon.svg")
$oldHolidayPats = @("圣诞","christmas","\bxmas\b","冬日暖雪","壁炉夜空","壁炉","松柏绿","冬青叶","彩灯串","好运树","🎅","🎄","🦌")
$chemPats = @("无机与分析化学","ChemExamB","chem_exam_b","摩尔质量","酸碱滴定","沉淀分离","配位平衡","双指示剂")
$hHits = @()
$cHits = @()
foreach ($fn in $scanFiles) {
    $t = Read-WebFile $fn
    foreach ($p in $oldHolidayPats) { if ($t -imatch $p) { $hHits += "${fn}:$p" } }
    foreach ($p in $chemPats) { if ($t -imatch $p) { $cHits += "${fn}:$p" } }
}
Add-Res "P01" "纯净度校验" "去旧节日元素残留检查" ($hHits.Count -eq 0) "0 处旧圣诞/节日硬编码残留" ("残留: " + ($hHits -join ', ')) $AllowHoliday
Add-Res "P02" "纯净度校验" "去旧化学学科残留检查" ($cHits.Count -eq 0) "0 处旧化学硬编码残留" ("残留: " + ($cHits -join ', ')) $AllowChem

$mPref = [regex]::Match($cfg, 'storagePrefix\s*:\s*["'']([^"'']+)["'']')
$pref = if ($mPref.Success) { $mPref.Groups[1].Value } else { "" }
$p03Valid = ($pref -match '^[A-Za-z0-9_-]{3,64}$')
$p03NonDefault = ($pref -ne 'demo_course_quiz_v1')
if (-not $p03Valid) {
    Add-Res "P03" "纯净度校验" "独立 storagePrefix 规范校验" $false "" "无效前缀：$pref"
} elseif (-not $p03NonDefault) {
    Add-Res "P03" "纯净度校验" "独立 storagePrefix 规范校验" $false "" "仍使用默认前缀 demo_course_quiz_v1" (-not $StrictPrefix)
} else {
    Add-Res "P03" "纯净度校验" "独立 storagePrefix 规范校验" $true "已配置独立前缀：$pref" ""
}

# Data Health D01-D02
$qJsonRaw = ($qjs -replace '(?s)^.*?window\.QUESTION_BANK\s*=\s*', '') -replace ';\s*$', ''
$bank = $null
$qParseOk = $false
try {
    $bank = $qJsonRaw | ConvertFrom-Json
    $qParseOk = ($bank -ne $null -and $bank.Count -gt 0)
} catch { $qParseOk = $false }

$kbOk = ($kb.Contains('window.SITE_KNOWLEDGE') -and $kb.Contains('docs') -and $kb.Contains('sopCards'))
Add-Res "D01" "数据健康" "核心数据文件解析校验" ($qParseOk -and $kbOk) "questions.js（共 $($bank.Count) 题）与 knowledge.js 结构完整" "questions.js 或 knowledge.js 解析异常"

$dErrs = @()
if ($qParseOk) {
    $seenIds = @{}
    $badBold = 0
    $noExp = 0
    $unclosed = 0
    foreach ($q in $bank) {
        if ($seenIds.ContainsKey($q.id)) { $dErrs += "dup id $($q.id)" }
        $seenIds[$q.id] = $true
        if ([string]::IsNullOrWhiteSpace($q.question)) { $dErrs += "id $($q.id) empty q" }
        if ([string]::IsNullOrWhiteSpace($q.answer)) { $dErrs += "id $($q.id) empty a" }
        if ([string]::IsNullOrWhiteSpace($q.explanation)) { $noExp++ }
        if ([string]$q.explanation -match '\*\*') { $badBold++ }
        if (($q.type -eq "选择题" -or $q.type -eq "多选题") -and $q.options.Count -lt 2) { $dErrs += "id $($q.id) opts<2" }
        foreach ($fld in @("question", "answer", "explanation")) {
            $s = [string]$q.$fld
            foreach ($tag in @("sub", "sup", "table")) {
                $oc = ([regex]::Matches($s, "<$tag(?:\s[^>]*)?>", "IgnoreCase")).Count
                $cc = ([regex]::Matches($s, "</$tag>", "IgnoreCase")).Count
                if ($oc -ne $cc) { $unclosed++ }
            }
        }
    }
    if ($badBold -gt 0) { $dErrs += "$badBold 题解析残留 **" }
    if ($unclosed -gt 0) { $dErrs += "$unclosed 处未闭合 HTML 标签" }
    if ($noExp -gt 0) { $dErrs += "$noExp 题缺解析" }
}
Add-Res "D02" "数据健康" "题库 8 字段、解析纯净度与标签闭合校验" ($qParseOk -and $dErrs.Count -eq 0) "共 $($bank.Count) 题（100% 含解析、0 重复 ID、0 裸 **、0 残缺标签）" ($dErrs -join '；')

$passCnt = ($results | Where-Object Status -eq "PASS").Count
$failCnt = ($results | Where-Object Status -eq "FAIL").Count
$warnCnt = ($results | Where-Object Status -eq "WARN").Count

$sb = New-Object System.Text.StringBuilder
[void]$sb.AppendLine("# 刷题网站功能对齐与回归检测报告（PowerShell Parity Report）")
[void]$sb.AppendLine("")
[void]$sb.AppendLine("- 检测时间：$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')")
[void]$sb.AppendLine("- 目标目录：``$WebDir``")
[void]$sb.AppendLine("- 汇总：**PASS $passCnt** / **WARN $warnCnt** / **FAIL $failCnt**")
[void]$sb.AppendLine("")
[void]$sb.AppendLine("| 编号 | 维度 | 检查项 | 状态 | 详情 |")
[void]$sb.AppendLine("| --- | --- | --- | :---: | --- |")
foreach ($r in $results) {
    [void]$sb.AppendLine("| $($r.Code) | $($r.Cat) | $($r.Title) | [$($r.Status)] | $($r.Detail) |")
}
[System.IO.File]::WriteAllText($ReportOut, $sb.ToString(), $utf8NoBom)

Write-Output "PARITY SUMMARY: PASS=$passCnt WARN=$warnCnt FAIL=$failCnt (Report: $ReportOut)"
$results | Where-Object Status -ne "PASS" | ForEach-Object { Write-Output "[$($_.Status)] $($_.Code) $($_.Title): $($_.Detail)" }
if ($failCnt -gt 0) { exit 1 }
