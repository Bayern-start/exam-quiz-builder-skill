<#
.SYNOPSIS
  0-Token 本地资料体检脚本（Windows PowerShell 原生版，免 Python）
  扫描原始复习资料目录，统计文件分布、.docx OMML/MathType OLE 占比及 .pdf 页数，给出分片读图规划。
#>
param(
    [Parameter(Mandatory=$true, Position=0)]
    [string]$TargetPath
)
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.IO.Compression.FileSystem

if (!(Test-Path $TargetPath)) {
    throw "Path not found: $TargetPath"
}

$item = Get-Item $TargetPath
$files = if ($item.PSIsContainer) {
    Get-ChildItem -Path $TargetPath -Recurse -File | Where-Object { $_.FullName -notmatch '\\(web_app|scratch|extracted_md|\.git)\\' }
} else {
    @($item)
}

$extCounts = @{}
$totalBytes = 0L
$docxReport = New-Object System.Collections.ArrayList
$pdfReport = New-Object System.Collections.ArrayList
$otherReport = New-Object System.Collections.ArrayList

foreach ($f in $files) {
    $ext = $f.Extension.ToLowerInvariant()
    if (-not $extCounts.ContainsKey($ext)) { $extCounts[$ext] = 0 }
    $extCounts[$ext]++
    $totalBytes += $f.Length
    $rel = if ($item.PSIsContainer) { $f.FullName.Substring($item.FullName.Length).TrimStart('\') } else { $f.Name }

    if ($ext -eq ".docx") {
        try {
            $zip = [System.IO.Compression.ZipFile]::OpenRead($f.FullName)
            $media = ($zip.Entries | Where-Object { $_.FullName -like "word/media/*" }).Count
            $embed = ($zip.Entries | Where-Object { $_.FullName -like "word/embeddings/*" }).Count
            $docEntry = $zip.GetEntry("word/document.xml")
            $sr = New-Object System.IO.StreamReader($docEntry.Open())
            $xml = $sr.ReadToEnd()
            $sr.Close()
            $zip.Dispose()
            $pCount = ([regex]::Matches($xml, "<w:p[\s>]")).Count
            $omml = ([regex]::Matches($xml, "<m:oMath[\s>]")).Count
            $mode = if ($embed -gt 5 -and $omml -eq 0) { "MathType_OLE(需page_image分片读图)" } elseif ($omml -gt 0) { "OMML(支持XML直提)" } else { "纯文本/常规Word" }
            [void]$docxReport.Add("$rel | $([Math]::Round($f.Length/1KB,1))KB | para=$pCount | omml=$omml | media=$media | ole=$embed | $mode")
        } catch {
            [void]$docxReport.Add("$rel | 读取失败: $_")
        }
    } elseif ($ext -eq ".pdf") {
        try {
            $bytes = [System.IO.File]::ReadAllBytes($f.FullName)
            $ascii = [System.Text.Encoding]::ASCII.GetString($bytes)
            $pages = ([regex]::Matches($ascii, "/Type\s*/Page[^s]")).Count
            [void]$pdfReport.Add("$rel | $([Math]::Round($f.Length/1KB,1))KB | est_pages=$pages")
        } catch {
            [void]$pdfReport.Add("$rel | 读取失败: $_")
        }
    } elseif ($ext -in @(".md", ".txt", ".doc", ".png", ".jpg", ".jpeg", ".webp")) {
        [void]$otherReport.Add("$rel | $([Math]::Round($f.Length/1KB,1))KB")
    }
}

Write-Output "=== 资料体检总览 (0-Token PowerShell) ==="
Write-Output "目标路径: $($item.FullName)"
Write-Output "总文件数: $($files.Count) | 总大小: $([Math]::Round($totalBytes/1MB, 2)) MB"
Write-Output ("格式分布: " + (($extCounts.GetEnumerator() | Sort-Object Name | ForEach-Object { "$($_.Key):$($_.Value)" }) -join ", "))

if ($docxReport.Count -gt 0) {
    Write-Output "`n--- DOCX 明细 ($($docxReport.Count)) ---"
    $docxReport | ForEach-Object { Write-Output "  $_" }
}
if ($pdfReport.Count -gt 0) {
    Write-Output "`n--- PDF 明细 ($($pdfReport.Count)) ---"
    $pdfReport | ForEach-Object { Write-Output "  $_" }
}
if ($otherReport.Count -gt 0) {
    Write-Output "`n--- 其他文本/图片/旧DOC ($($otherReport.Count)) ---"
    $otherReport | ForEach-Object { Write-Output "  $_" }
}
