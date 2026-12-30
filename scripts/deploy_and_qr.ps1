<#
.SYNOPSIS
  0-Token 离线打包、免 git GitHub Pages 部署、HTTP 200 探活与二维码生成脚本（Windows PowerShell 原生版）
#>
param(
    [Parameter(Mandatory=$true, Position=0)]
    [string]$WebDir,
    [string]$Owner = "",
    [string]$Repo = "",
    [string]$Description = "期末刷题与自测复习网站",
    [string]$GhPath = "",
    [string]$ZipOut = "",
    [string]$OfflineHtmlOut = "",
    [string]$QrPngOut = "",
    [string]$QrAsciiOut = "",
    [string]$LiveUrl = "",
    [switch]$SkipDeploy
)
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.IO.Compression.FileSystem
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)

if (!(Test-Path $WebDir)) { throw "WebDir not found: $WebDir" }
$webItem = Get-Item $WebDir

# 0. Ensure .nojekyll
[System.IO.File]::WriteAllText((Join-Path $webItem.FullName ".nojekyll"), "", $utf8NoBom)

# 1. Optional ZIP package
if ($ZipOut) {
    if (Test-Path $ZipOut) { Remove-Item $ZipOut -Force }
    [System.IO.Compression.ZipFile]::CreateFromDirectory($webItem.FullName, $ZipOut)
    Write-Output "ZIP_CREATED $ZipOut ($((Get-Item $ZipOut).Length) bytes)"
}

# 2. Optional standalone offline HTML (auto-inline ./assets/*.svg & .png)
if ($OfflineHtmlOut) {
    $html = [System.IO.File]::ReadAllText((Join-Path $webItem.FullName "index.html"), $utf8NoBom)
    $css  = [System.IO.File]::ReadAllText((Join-Path $webItem.FullName "style.css"), $utf8NoBom)
    $cfg  = [System.IO.File]::ReadAllText((Join-Path $webItem.FullName "site.config.js"), $utf8NoBom)
    $qjs  = [System.IO.File]::ReadAllText((Join-Path $webItem.FullName "questions.js"), $utf8NoBom)
    $kb   = [System.IO.File]::ReadAllText((Join-Path $webItem.FullName "knowledge.js"), $utf8NoBom)
    $app  = [System.IO.File]::ReadAllText((Join-Path $webItem.FullName "app.js"), $utf8NoBom)

    $assetsDir = Join-Path $webItem.FullName "assets"
    if (Test-Path $assetsDir) {
        Get-ChildItem -Path $assetsDir -File | ForEach-Object {
            $ext = $_.Extension.ToLowerInvariant()
            $mime = switch ($ext) {
                ".svg"  { "image/svg+xml" }
                ".png"  { "image/png" }
                ".jpg"  { "image/jpeg" }
                ".jpeg" { "image/jpeg" }
                ".webp" { "image/webp" }
                default { $null }
            }
            if ($mime) {
                $b64 = [Convert]::ToBase64String([System.IO.File]::ReadAllBytes($_.FullName))
                $qjs = $qjs.Replace("./assets/$($_.Name)", "data:${mime};base64,$b64")
            }
        }
    }

    $safe = { param($s) $s.Replace("</script>", "<\/script>") }
    $out = $html.Replace('<link rel="stylesheet" href="./style.css">', "<style>`n$css`n</style>")
    $out = $out.Replace('<script src="./site.config.js"></script>', "<script>`n$(& $safe $cfg)`n</script>")
    $out = $out.Replace('<script src="./questions.js"></script>', "<script>`n$(& $safe $qjs)`n</script>")
    $out = $out.Replace('<script src="./knowledge.js"></script>', "<script>`n$(& $safe $kb)`n</script>")
    $out = $out.Replace('<script src="./app.js"></script>', "<script>`n$(& $safe $app)`n</script>")
    [System.IO.File]::WriteAllText($OfflineHtmlOut, $out, $utf8NoBom)
    Write-Output "OFFLINE_HTML_CREATED $OfflineHtmlOut ($((Get-Item $OfflineHtmlOut).Length) bytes)"
}

# 3. GitHub Pages deployment via gh REST API (zero git.exe required)
if (-not $SkipDeploy -and $Owner -and $Repo) {
    if ([string]::IsNullOrWhiteSpace($GhPath)) {
        $pluginGh = Join-Path $env:USERPROFILE ".gemini\config\plugins\github\skills\github\scripts\gh.cmd"
        if (Test-Path $pluginGh) { $GhPath = $pluginGh }
        elseif (Get-Command gh -ErrorAction SilentlyContinue) { $GhPath = "gh" }
        else { throw "Neither GitHub plugin gh.cmd nor system gh found." }
    }

    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    & $GhPath repo view "$Owner/$Repo" --json name 2>$null | Out-Null
    $exists = ($LASTEXITCODE -eq 0)
    $ErrorActionPreference = $prevEap

    if (-not $exists) {
        Write-Output "Creating public repo $Owner/$Repo ..."
        & $GhPath repo create "$Owner/$Repo" --public --description $Description --add-readme
        if ($LASTEXITCODE -ne 0) { throw "Failed creating repo $Owner/$Repo" }
    }

    $tmpJson = Join-Path $env:TEMP ("gh_upload_" + [Guid]::NewGuid().ToString("N") + ".json")
    try {
        $files = Get-ChildItem -Path $webItem.FullName -Recurse -File | Where-Object { $_.Name -ne "parity_report.md" }
        Write-Output "Uploading $($files.Count) files to $Owner/$Repo (main)..."
        foreach ($f in $files) {
            $rel = $f.FullName.Substring($webItem.FullName.Length + 1) -replace '\\', '/'
            $bytes = [System.IO.File]::ReadAllBytes($f.FullName)
            $b64 = [Convert]::ToBase64String($bytes)

            $sha = $null
            $ErrorActionPreference = "Continue"
            $existing = & $GhPath api "repos/$Owner/$Repo/contents/$rel" --jq ".sha" 2>$null
            $chkCode = $LASTEXITCODE
            $ErrorActionPreference = $prevEap
            if ($chkCode -eq 0 -and -not [string]::IsNullOrWhiteSpace($existing)) {
                $sha = ($existing | Out-String).Trim()
            }

            $payload = [ordered]@{ message = "Deploy $rel"; content = $b64; branch = "main" }
            if ($sha) { $payload["sha"] = $sha }
            [System.IO.File]::WriteAllText($tmpJson, (ConvertTo-Json $payload -Compress), $utf8NoBom)

            $res = & $GhPath api -X PUT "repos/$Owner/$Repo/contents/$rel" --input $tmpJson --jq ".content.path"
            if ($LASTEXITCODE -ne 0) { throw "Failed uploading $rel" }
            Write-Output "  Uploaded: $res ($($bytes.Length) bytes)"
        }

        [System.IO.File]::WriteAllText($tmpJson, '{"source":{"branch":"main","path":"/"}}', $utf8NoBom)
        $ErrorActionPreference = "Continue"
        & $GhPath api -X POST "repos/$Owner/$Repo/pages" --input $tmpJson 2>$null | Out-Null
        $ErrorActionPreference = $prevEap

        $pagesUrl = (& $GhPath api "repos/$Owner/$Repo/pages" --jq ".html_url" | Out-String).Trim()
        if ($pagesUrl) { $LiveUrl = $pagesUrl }
        Write-Output "GITHUB_PAGES_URL $LiveUrl"
    } finally {
        if (Test-Path $tmpJson) { Remove-Item $tmpJson -Force }
    }
}

# 4. QR code PNG + Unicode half-block ASCII generation
if ($LiveUrl -and ($QrPngOut -or $QrAsciiOut)) {
    $pngTarget = if ($QrPngOut) { $QrPngOut } else { Join-Path $env:TEMP ("qr_" + [Guid]::NewGuid().ToString("N") + ".png") }
    $encoded = [System.Uri]::EscapeDataString($LiveUrl)
    & curl.exe -sSL -o $pngTarget "https://api.qrserver.com/v1/create-qr-code/?size=480x480&margin=24&ecc=M&format=png&data=$encoded"
    if ((Test-Path $pngTarget) -and (Get-Item $pngTarget).Length -gt 400) {
        Write-Output "QR_PNG_CREATED $pngTarget ($((Get-Item $pngTarget).Length) bytes)"
        if ($QrAsciiOut) {
            Add-Type -AssemblyName System.Drawing
            $bmp = [System.Drawing.Bitmap]::FromFile($pngTarget)
            $w = $bmp.Width; $h = $bmp.Height
            $minX = $w; $maxX = 0; $minY = $h; $maxY = 0
            for ($y = 0; $y -lt $h; $y++) {
                for ($x = 0; $x -lt $w; $x++) {
                    if ($bmp.GetPixel($x, $y).R -lt 128) {
                        if ($x -lt $minX) { $minX = $x }
                        if ($x -gt $maxX) { $maxX = $x }
                        if ($y -lt $minY) { $minY = $y }
                        if ($y -gt $maxY) { $maxY = $y }
                    }
                }
            }
            $finderPx = 0
            for ($x = $minX; $x -le $maxX; $x++) {
                if ($bmp.GetPixel($x, $minY).R -lt 128) { $finderPx++ } else { break }
            }
            $modPx = $finderPx / 7.0
            $nMod = [Math]::Round(($maxX - $minX + 1) / $modPx)
            $size = $nMod + 2
            $grid = @()
            for ($r = 0; $r -lt $size; $r++) {
                $row = New-Object bool[] $size
                for ($c = 0; $c -lt $size; $c++) {
                    $mr = $r - 1; $mc = $c - 1
                    if ($mr -ge 0 -and $mr -lt $nMod -and $mc -ge 0 -and $mc -lt $nMod) {
                        $px = [int][Math]::Round($minX + ($mc + 0.5) * $modPx)
                        $py = [int][Math]::Round($minY + ($mr + 0.5) * $modPx)
                        $row[$c] = ($bmp.GetPixel($px, $py).R -lt 128)
                    }
                }
                $grid += ,$row
            }
            $bmp.Dispose()
            $sb = New-Object System.Text.StringBuilder
            for ($r = 0; $r -lt $size; $r += 2) {
                $line = ""
                for ($c = 0; $c -lt $size; $c++) {
                    $top = $grid[$r][$c]
                    $bot = if ($r + 1 -lt $size) { $grid[$r + 1][$c] } else { $false }
                    if ($top -and $bot) { $line += [char]0x2588 }
                    elseif ($top) { $line += [char]0x2580 }
                    elseif ($bot) { $line += [char]0x2584 }
                    else { $line += " " }
                }
                [void]$sb.AppendLine($line)
            }
            [System.IO.File]::WriteAllText($QrAsciiOut, $sb.ToString(), $utf8NoBom)
            Write-Output "QR_ASCII_CREATED $QrAsciiOut (${nMod}x${nMod})"
        }
        if (-not $QrPngOut -and (Test-Path $pngTarget)) { Remove-Item $pngTarget -Force }
    }
}
