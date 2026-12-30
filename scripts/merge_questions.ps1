<#
.SYNOPSIS
  0-Token 题库分片合并、前置去重与全量质检脚本（Windows PowerShell 原生版，免 Python）
#>
param(
    [Parameter(Mandatory=$true)]
    [string]$PartsDir,
    [Parameter(Mandatory=$true)]
    [string]$OutJs,
    [string]$AuditOut = "",
    [string]$KnowledgeJs = "",
    [string]$KeepIntactChapterRegex = ""
)
$ErrorActionPreference = "Stop"
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)

if (!(Test-Path $PartsDir)) { throw "PartsDir not found: $PartsDir" }
$partFiles = Get-ChildItem -Path $PartsDir -Filter "*.json" | Sort-Object Name
if ($partFiles.Count -eq 0) { throw "No .json files found in $PartsDir" }

$allRaw = New-Object System.Collections.ArrayList
foreach ($pf in $partFiles) {
    $items = [System.IO.File]::ReadAllText($pf.FullName, $utf8NoBom) | ConvertFrom-Json
    if ($items -isnot [System.Array]) { $items = @($items) }
    Write-Output "Loaded $($pf.Name): $($items.Count) items"
    foreach ($it in $items) { [void]$allRaw.Add($it) }
}

function Normalize-Stem([string]$s) {
    $n = $s -replace '\s+', ''
    $n = $n -replace '[，。；：、（）\(\)\.\,\;]', ''
    return $n.ToLowerInvariant()
}

$seenTopic = @{}
$allNormMap = @{}
$finalList = New-Object System.Collections.ArrayList
$dedupedList = New-Object System.Collections.ArrayList
$crossMatches = New-Object System.Collections.ArrayList

$nextId = 1
foreach ($q in $allRaw) {
    $ch = [string]$q.chapter
    $isKeepIntact = ($KeepIntactChapterRegex -and ($ch -match $KeepIntactChapterRegex))
    $norm = Normalize-Stem ([string]$q.question)
    $key = "$($q.type)|$norm"

    if (-not $isKeepIntact) {
        if ($seenTopic.ContainsKey($key)) {
            [void]$dedupedList.Add("去重跳过: [$($q.source)] $($q.question.Substring(0, [Math]::Min(55, $q.question.Length)))")
            continue
        }
        $seenTopic[$key] = $true
    } elseif ($allNormMap.ContainsKey($key)) {
        [void]$crossMatches.Add("跨套卷保留重合: [$($q.source)] <-> [$($allNormMap[$key])]")
    }
    if (-not $allNormMap.ContainsKey($key)) {
        $allNormMap[$key] = if ($q.source) { [string]$q.source } else { $ch }
    }

    $opts = @()
    if ($null -ne $q.options) { foreach ($o in $q.options) { $opts += [string]$o } }
    $tags = @()
    if ($null -ne $q.tags) { foreach ($t in $q.tags) { $tags += [string]$t } }

    $exp = ([string]$q.explanation) -replace '\*\*', ''
    $docVal = ""
    $headingVal = ""
    if ($null -ne $q.kbAnchor) {
        $docVal = if ($q.kbAnchor.docId) { [string]$q.kbAnchor.docId } elseif ($q.kbAnchor.doc) { [string]$q.kbAnchor.doc } else { "" }
        $headingVal = if ($q.kbAnchor.heading) { [string]$q.kbAnchor.heading } else { "" }
    }

    $obj = [ordered]@{
        id           = $nextId
        chapter      = $ch
        section      = [string]$q.section
        type         = [string]$q.type
        question     = [string]$q.question
        options      = $opts
        answer       = [string]$q.answer
        explanation  = $exp
        tags         = $tags
        kbAnchor     = [ordered]@{ doc = $docVal; docId = $docVal; heading = $headingVal }
        variantGroup = if ($q.variantGroup) { [string]$q.variantGroup } else { "" }
    }
    [void]$finalList.Add($obj)
    $nextId++
}

# Full quality audit
$errors = New-Object System.Collections.ArrayList
$warns = New-Object System.Collections.ArrayList
$typeCounts = [ordered]@{}
$chapterCounts = [ordered]@{}
$kbText = if ($KnowledgeJs -and (Test-Path $KnowledgeJs)) { [System.IO.File]::ReadAllText($KnowledgeJs, $utf8NoBom) } else { "" }

foreach ($q in $finalList) {
    if (-not $typeCounts.Contains($q.type)) { $typeCounts[$q.type] = 0 }
    $typeCounts[$q.type]++
    if (-not $chapterCounts.Contains($q.chapter)) { $chapterCounts[$q.chapter] = 0 }
    $chapterCounts[$q.chapter]++

    if ([string]::IsNullOrWhiteSpace($q.question)) { [void]$errors.Add("id=$($q.id) 题干为空") }
    if ([string]::IsNullOrWhiteSpace($q.answer)) { [void]$errors.Add("id=$($q.id) 答案为空") }
    if ([string]::IsNullOrWhiteSpace($q.explanation)) { [void]$warns.Add("id=$($q.id) 缺少解析") }
    if ($q.explanation -match '\*\*') { [void]$errors.Add("id=$($q.id) 解析残留 **") }
    if (($q.type -eq "选择题" -or $q.type -eq "多选题") -and $q.options.Count -lt 2) { [void]$errors.Add("id=$($q.id) 选项不足") }
    if ($q.type -eq "选择题" -and $q.answer -notmatch '^[A-Z]$') { [void]$errors.Add("id=$($q.id) 单选答案非法 '$($q.answer)'") }
    if ($q.type -eq "多选题" -and $q.answer -notmatch '^[A-Z]{2,}$') { [void]$errors.Add("id=$($q.id) 多选答案非法 '$($q.answer)'") }
    if ($q.type -eq "判断题" -and ($q.answer -ne "√" -and $q.answer -ne "×")) { [void]$errors.Add("id=$($q.id) 判断答案非法 '$($q.answer)'") }
    if ($q.type -ne "选择题" -and $q.type -ne "多选题" -and $q.options.Count -gt 0) { [void]$errors.Add("id=$($q.id) 非选择题不应含 options") }

    foreach ($fld in @("question", "answer", "explanation")) {
        $s = [string]$q[$fld]
        if ($s.Contains([char]0xFFFD)) { [void]$errors.Add("id=$($q.id) $fld 含乱码 U+FFFD") }
        foreach ($tag in @("sub", "sup", "table")) {
            $oc = ([regex]::Matches($s, "<$tag(?:\s[^>]*)?>", "IgnoreCase")).Count
            $cc = ([regex]::Matches($s, "</$tag>", "IgnoreCase")).Count
            if ($oc -ne $cc) { [void]$errors.Add("id=$($q.id) $fld 未闭合 <$tag>") }
        }
        $noDisp = $s -replace '\$\$', ''
        $dCnt = ([regex]::Matches($noDisp, '(?<!\\)\$')).Count
        if ($dCnt % 2 -ne 0) { [void]$warns.Add("id=$($q.id) $fld 公式定界符 `$ 数量为奇数($dCnt)") }
    }

    if ($kbText -and $q.kbAnchor.heading -and -not $kbText.Contains($q.kbAnchor.heading)) {
        [void]$warns.Add("id=$($q.id) kbAnchor.heading 未命中 knowledge.js: $($q.kbAnchor.heading)")
    }
}

$outParent = Split-Path $OutJs -Parent
if ($outParent -and !(Test-Path $outParent)) { New-Item -ItemType Directory -Path $outParent -Force | Out-Null }
$jsonStr = ConvertTo-Json -InputObject @($finalList) -Depth 10 -Compress
[System.IO.File]::WriteAllText($OutJs, ("/* 自动合并质检题库 — 共 $($finalList.Count) 题 */`nwindow.QUESTION_BANK = $jsonStr;`n"), $utf8NoBom)

if ($AuditOut) {
    $sb = New-Object System.Text.StringBuilder
    [void]$sb.AppendLine("# 题库合并与交叉质检报告")
    [void]$sb.AppendLine("")
    [void]$sb.AppendLine("- **原始导入**：$($allRaw.Count) 题 | **前置去重**：$($dedupedList.Count) 题 | **最终入库**：**$($finalList.Count) 题**")
    [void]$sb.AppendLine("- **硬错误**：$($errors.Count) | **警告**：$($warns.Count)")
    [void]$sb.AppendLine("")
    [void]$sb.AppendLine("## 按题型分布")
    foreach ($k in $typeCounts.Keys) { [void]$sb.AppendLine("- ${k}：$($typeCounts[$k]) 题") }
    [void]$sb.AppendLine("")
    [void]$sb.AppendLine("## 按章节分布")
    foreach ($k in $chapterCounts.Keys) { [void]$sb.AppendLine("- ${k}：$($chapterCounts[$k]) 题") }
    if ($errors.Count -gt 0) {
        [void]$sb.AppendLine("`n## 硬错误")
        foreach ($e in $errors) { [void]$sb.AppendLine("- [ERR] $e") }
    }
    if ($warns.Count -gt 0) {
        [void]$sb.AppendLine("`n## 警告")
        foreach ($w in $warns) { [void]$sb.AppendLine("- [WARN] $w") }
    }
    if ($dedupedList.Count -gt 0) {
        [void]$sb.AppendLine("`n## 前置去重记录 ($($dedupedList.Count))")
        foreach ($d in $dedupedList) { [void]$sb.AppendLine("- $d") }
    }
    [System.IO.File]::WriteAllText($AuditOut, $sb.ToString(), $utf8NoBom)
}

Write-Output "MERGED=$($finalList.Count) | DEDUPED=$($dedupedList.Count) | ERRORS=$($errors.Count) | WARNS=$($warns.Count)"
if ($errors.Count -gt 0) {
    $errors | ForEach-Object { Write-Output "ERR: $_" }
    exit 1
}
