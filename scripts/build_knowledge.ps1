<#
.SYNOPSIS
  0-Token 知识库无损打包脚本（Windows PowerShell 原生版，免 Python）
  将 Markdown 文档、SOP 卡片 JSON 与速查表 JSON 一次性无损打包为 web_app/knowledge.js。
#>
param(
    [Parameter(Mandatory=$true)]
    [hashtable]$Docs,
    [hashtable]$DocTitles = @{},
    [string]$SopCardsJson = "",
    [string]$RefGroupsJson = "",
    [Parameter(Mandatory=$true)]
    [string]$OutJs
)
$ErrorActionPreference = "Stop"
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)

$docsOut = [ordered]@{}
$totalChars = 0

foreach ($key in $Docs.Keys) {
    $mdPath = $Docs[$key]
    if (!(Test-Path $mdPath)) { throw "Knowledge Markdown not found: $mdPath" }
    $content = [System.IO.File]::ReadAllText($mdPath, $utf8NoBom)
    if ($content.Contains([char]0xFFFD)) { throw "Garbled U+FFFD found in $mdPath" }
    $noDisp = $content -replace '\$\$', ''
    $dCnt = ([regex]::Matches($noDisp, '(?<!\\)\$')).Count
    if ($dCnt % 2 -ne 0) {
        Write-Warning "Unbalanced `$ count ($dCnt) in $mdPath"
    }
    $title = if ($DocTitles.ContainsKey($key)) {
        $DocTitles[$key]
    } elseif ($content -match '(?m)^#\s+(.+)$') {
        $Matches[1].Trim()
    } else {
        $key
    }
    $docsOut[$key] = [ordered]@{ title = $title; content = $content }
    $totalChars += $content.Length
}

$sopCards = @()
if ($SopCardsJson -and (Test-Path $SopCardsJson)) {
    $sopCards = @([System.IO.File]::ReadAllText($SopCardsJson, $utf8NoBom) | ConvertFrom-Json)
}

$refGroups = @()
if ($RefGroupsJson -and (Test-Path $RefGroupsJson)) {
    $refGroups = @([System.IO.File]::ReadAllText($RefGroupsJson, $utf8NoBom) | ConvertFrom-Json)
}

$kbObj = [ordered]@{
    docs            = $docsOut
    sopCards        = $sopCards
    referenceGroups = $refGroups
}

$outParent = Split-Path $OutJs -Parent
if ($outParent -and !(Test-Path $outParent)) { New-Item -ItemType Directory -Path $outParent -Force | Out-Null }

$json = ConvertTo-Json -InputObject $kbObj -Depth 12 -Compress
$js = "/* 自动无损打包生成的知识库 — 请勿手工修改转义，修改原 Markdown 后重跑 build_knowledge.ps1 */`nwindow.SITE_KNOWLEDGE = $json;`n"
[System.IO.File]::WriteAllText($OutJs, $js, $utf8NoBom)
Write-Output "KNOWLEDGE_BUILT out=$OutJs docs=$($docsOut.Count) chars=$totalChars sopCards=$($sopCards.Count) refGroups=$($refGroups.Count)"
