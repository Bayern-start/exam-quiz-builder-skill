<#
.SYNOPSIS
  0-Token 模板实例化与护眼主题套用脚本（Windows PowerShell 原生版，免 Python）
#>
param(
    [Parameter(Mandatory=$true, Position=0)]
    [string]$WebDir,
    [ValidateSet("warm-paper", "academic-slate", "midnight-focus", "soft-morandi")]
    [string]$Preset = "warm-paper",
    [Parameter(Mandatory=$true)]
    [string]$Subject,
    [Parameter(Mandatory=$true)]
    [string]$ShortTitle,
    [Parameter(Mandatory=$true)]
    [string]$StoragePrefix,
    [ValidateSet("katex", "html")]
    [string]$FormulaMode = "katex",
    [string]$TemplateDir = ""
)
$ErrorActionPreference = "Stop"
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)

if ([string]::IsNullOrWhiteSpace($TemplateDir)) {
    $TemplateDir = Join-Path (Split-Path $PSScriptRoot -Parent) "templates\web_app"
}
if (!(Test-Path $TemplateDir)) { throw "Template directory not found: $TemplateDir" }
if ($StoragePrefix -notmatch '^[A-Za-z0-9_-]{3,64}$' -or $StoragePrefix -eq 'demo_course_quiz_v1') {
    throw "Invalid or default StoragePrefix: $StoragePrefix"
}

if (!(Test-Path $WebDir)) { New-Item -ItemType Directory -Path $WebDir -Force | Out-Null }
Copy-Item "$TemplateDir\*" -Destination $WebDir -Recurse -Force
New-Item -ItemType Directory -Path (Join-Path $WebDir "assets") -Force | Out-Null
[System.IO.File]::WriteAllText((Join-Path $WebDir ".nojekyll"), "", $utf8NoBom)

$presets = @{
    "warm-paper" = @{
        lightLabel = "护眼纸感（浅色）"; darkLabel = "暖夜护眼（深色）"
        lightBg = "#F9F6F0"; darkBg = "#151412"; primary = "#3A6B5C"
        css = @'
:root,
[data-theme="light"] {
  --bg-page: #F9F6F0;
  --bg-surface: #FFFDF9;
  --bg-elevated: #F2EDE3;
  --bg-subtle: #E9E2D4;
  --bg-glass: rgba(249, 246, 240, 0.92);
  --border: #E2D9C8;
  --border-strong: #CEC2AC;
  --text-main: #262522;
  --text-secondary: #59554C;
  --text-muted: #847E72;
  --primary: #3A6B5C;
  --primary-hover: #2D5649;
  --primary-soft: #EAF3EF;
  --primary-border: #B9D6CC;
  --danger: #C24B4B;
  --danger-hover: #A63C3C;
  --danger-soft: #FBEFEF;
  --danger-border: #E8BEBE;
  --accent: #B37E2E;
  --accent-soft: #FAF2E3;
  --accent-border: #E3CCA3;
  --hero-grad-start: #2E574B;
  --hero-grad-mid: #25463C;
  --hero-grad-end: #3E594F;
  --shadow-sm: 0 2px 8px rgba(15, 23, 42, 0.05);
  --shadow-md: 0 6px 22px rgba(15, 23, 42, 0.09);
  --shadow-lg: 0 14px 40px rgba(15, 23, 42, 0.16);
  --header-h: 60px;
  --bottom-bar-h: 68px;
  --radius-sm: 10px;
  --radius-md: 16px;
  --radius-lg: 22px;
}

[data-theme="dark"] {
  --bg-page: #151412;
  --bg-surface: #1E1C19;
  --bg-elevated: #272420;
  --bg-subtle: #312D28;
  --bg-glass: rgba(21, 20, 18, 0.92);
  --border: #36322C;
  --border-strong: #4A443C;
  --text-main: #F1ECE3;
  --text-secondary: #BFB7AA;
  --text-muted: #8E8679;
  --primary: #66B59C;
  --primary-hover: #7DC6AE;
  --primary-soft: rgba(102, 181, 156, 0.15);
  --primary-border: rgba(102, 181, 156, 0.36);
  --danger: #E57A7A;
  --danger-hover: #EE9090;
  --danger-soft: rgba(229, 122, 122, 0.16);
  --danger-border: rgba(229, 122, 122, 0.38);
  --accent: #E2B464;
  --accent-soft: rgba(226, 180, 100, 0.15);
  --accent-border: rgba(226, 180, 100, 0.36);
  --hero-grad-start: #25433A;
  --hero-grad-mid: #1D352E;
  --hero-grad-end: #2F4B42;
  --shadow-sm: 0 2px 10px rgba(0, 0, 0, 0.25);
  --shadow-md: 0 8px 26px rgba(0, 0, 0, 0.36);
  --shadow-lg: 0 16px 46px rgba(0, 0, 0, 0.52);
}
'@
    }
    "academic-slate" = @{
        lightLabel = "清冷学术（浅色）"; darkLabel = "深蓝夜读（深色）"
        lightBg = "#F6F7F9"; darkBg = "#11161D"; primary = "#2F5D8A"
        css = ""
    }
    "midnight-focus" = @{
        lightLabel = "清爽浅色"; darkLabel = "深邃专注（深色）"
        lightBg = "#F3F5F8"; darkBg = "#0B1017"; primary = "#0F766E"
        css = @'
:root,
[data-theme="light"] {
  --bg-page: #F3F5F8;
  --bg-surface: #FFFFFF;
  --bg-elevated: #EAEFF5;
  --bg-subtle: #DFE6EF;
  --bg-glass: rgba(243, 245, 248, 0.92);
  --border: #D5DEE9;
  --border-strong: #BAC8DA;
  --text-main: #18202C;
  --text-secondary: #465366;
  --text-muted: #6C7A8E;
  --primary: #0F766E;
  --primary-hover: #0B5E58;
  --primary-soft: #E6F6F4;
  --primary-border: #A8DDD8;
  --danger: #D1435B;
  --danger-hover: #B4344A;
  --danger-soft: #FCECEF;
  --danger-border: #EBB8C1;
  --accent: #C07D20;
  --accent-soft: #FCF3E4;
  --accent-border: #E8CBA0;
  --hero-grad-start: #0F2937;
  --hero-grad-mid: #133847;
  --hero-grad-end: #10494A;
  --shadow-sm: 0 2px 8px rgba(15, 23, 42, 0.05);
  --shadow-md: 0 6px 22px rgba(15, 23, 42, 0.09);
  --shadow-lg: 0 14px 40px rgba(15, 23, 42, 0.16);
  --header-h: 60px;
  --bottom-bar-h: 68px;
  --radius-sm: 10px;
  --radius-md: 16px;
  --radius-lg: 22px;
}

[data-theme="dark"] {
  --bg-page: #0B1017;
  --bg-surface: #121923;
  --bg-elevated: #1A2331;
  --bg-subtle: #222E40;
  --bg-glass: rgba(11, 16, 23, 0.93);
  --border: #253347;
  --border-strong: #364963;
  --text-main: #E8EEF6;
  --text-secondary: #A9B8CB;
  --text-muted: #76889F;
  --primary: #2DD4BF;
  --primary-hover: #5EEAD4;
  --primary-soft: rgba(45, 212, 191, 0.14);
  --primary-border: rgba(45, 212, 191, 0.34);
  --danger: #FB7185;
  --danger-hover: #FDA4AF;
  --danger-soft: rgba(251, 113, 133, 0.15);
  --danger-border: rgba(251, 113, 133, 0.36);
  --accent: #FBBF24;
  --accent-soft: rgba(251, 191, 36, 0.14);
  --accent-border: rgba(251, 191, 36, 0.35);
  --hero-grad-start: #0E2A38;
  --hero-grad-mid: #10202F;
  --hero-grad-end: #133B3F;
  --shadow-sm: 0 2px 10px rgba(0, 0, 0, 0.25);
  --shadow-md: 0 8px 26px rgba(0, 0, 0, 0.36);
  --shadow-lg: 0 16px 46px rgba(0, 0, 0, 0.52);
}
'@
    }
    "soft-morandi" = @{
        lightLabel = "莫兰迪浅色"; darkLabel = "莫兰迪深色"
        lightBg = "#F6F4F1"; darkBg = "#171615"; primary = "#5B768A"
        css = @'
:root,
[data-theme="light"] {
  --bg-page: #F6F4F1;
  --bg-surface: #FDFCFB;
  --bg-elevated: #EEEAE4;
  --bg-subtle: #E4DFD7;
  --bg-glass: rgba(246, 244, 241, 0.92);
  --border: #DDD7CE;
  --border-strong: #C9C1B6;
  --text-main: #312F2D;
  --text-secondary: #625E59;
  --text-muted: #8C867F;
  --primary: #5B768A;
  --primary-hover: #496173;
  --primary-soft: #EDF2F5;
  --primary-border: #C4D2DC;
  --danger: #B86560;
  --danger-hover: #9E524D;
  --danger-soft: #F7ECEB;
  --danger-border: #DFC0BE;
  --accent: #A98657;
  --accent-soft: #F7F1E7;
  --accent-border: #DECBB0;
  --hero-grad-start: #4A6070;
  --hero-grad-mid: #3E515F;
  --hero-grad-end: #5B636E;
  --shadow-sm: 0 2px 8px rgba(15, 23, 42, 0.05);
  --shadow-md: 0 6px 22px rgba(15, 23, 42, 0.09);
  --shadow-lg: 0 14px 40px rgba(15, 23, 42, 0.16);
  --header-h: 60px;
  --bottom-bar-h: 68px;
  --radius-sm: 10px;
  --radius-md: 16px;
  --radius-lg: 22px;
}

[data-theme="dark"] {
  --bg-page: #171615;
  --bg-surface: #21201E;
  --bg-elevated: #2A2927;
  --bg-subtle: #353330;
  --bg-glass: rgba(23, 22, 21, 0.92);
  --border: #3B3936;
  --border-strong: #4F4C48;
  --text-main: #EFECE8;
  --text-secondary: #BCB7B0;
  --text-muted: #8E8881;
  --primary: #89ABC4;
  --primary-hover: #A0BED4;
  --primary-soft: rgba(137, 171, 196, 0.16);
  --primary-border: rgba(137, 171, 196, 0.36);
  --danger: #D88B86;
  --danger-hover: #E3A09C;
  --danger-soft: rgba(216, 139, 134, 0.16);
  --danger-border: rgba(216, 139, 134, 0.38);
  --accent: #CEAE7E;
  --accent-soft: rgba(206, 174, 126, 0.15);
  --accent-border: rgba(206, 174, 126, 0.36);
  --hero-grad-start: #374855;
  --hero-grad-mid: #2C3944;
  --hero-grad-end: #434952;
  --shadow-sm: 0 2px 10px rgba(0, 0, 0, 0.25);
  --shadow-md: 0 8px 26px rgba(0, 0, 0, 0.36);
  --shadow-lg: 0 16px 46px rgba(0, 0, 0, 0.52);
}
'@
    }
}

$p = $presets[$Preset]

# 1. Patch style.css top theme blocks
if ($p.css) {
    $cssPath = Join-Path $WebDir "style.css"
    $cssText = [System.IO.File]::ReadAllText($cssPath, $utf8NoBom)
    $cssText = [regex]::Replace($cssText, '(?s):root,\s*\[data-theme="light"\]\s*\{.*?\}\s*\[data-theme="dark"\]\s*\{.*?\}', $p.css, 1)
    [System.IO.File]::WriteAllText($cssPath, $cssText, $utf8NoBom)
}

# 2. Patch index.html metadata
$htmlPath = Join-Path $WebDir "index.html"
$html = [System.IO.File]::ReadAllText($htmlPath, $utf8NoBom)
$html = [regex]::Replace($html, '(<meta name="apple-mobile-web-app-title" content=")[^"]*(")', "`${1}$ShortTitle`${2}")
$html = [regex]::Replace($html, '(<meta name="theme-color" content=")[^"]*(")', "`${1}$($p.lightBg)`${2}")
$html = [regex]::Replace($html, '<title>.*?</title>', "<title>$Subject · 刷题与自测系统</title>")
$html = [regex]::Replace($html, '(<span class="brand-title" id="brandTitle">)[^<]*(</span>)', "`${1}$Subject`${2}")
[System.IO.File]::WriteAllText($htmlPath, $html, $utf8NoBom)

# 3. Patch manifest.json
$manifestObj = [ordered]@{
    name = "$Subject 刷题与自测系统"
    short_name = $ShortTitle
    start_url = "./index.html"
    display = "standalone"
    background_color = $p.lightBg
    theme_color = $p.primary
    icons = @(@{ src="./icon.svg"; sizes="any"; type="image/svg+xml"; purpose="any maskable" })
}
[System.IO.File]::WriteAllText((Join-Path $WebDir "manifest.json"), (ConvertTo-Json $manifestObj -Depth 5), $utf8NoBom)

# 4. Patch site.config.js base fields
$cfgPath = Join-Path $WebDir "site.config.js"
$cfg = [System.IO.File]::ReadAllText($cfgPath, $utf8NoBom)
$cfg = [regex]::Replace($cfg, '(name:\s*)"[^"]*"', "`${1}`"$Subject`"")
$cfg = [regex]::Replace($cfg, '(shortTitle:\s*)"[^"]*"', "`${1}`"$ShortTitle`"")
$cfg = [regex]::Replace($cfg, '(pageTitle:\s*)"[^"]*"', "`${1}`"$Subject · 刷题与自测系统`"")
$cfg = [regex]::Replace($cfg, '(storagePrefix:\s*)"[^"]*"', "`${1}`"$StoragePrefix`"")
$cfg = [regex]::Replace($cfg, '(presetName:\s*)"[^"]*"', "`${1}`"$Preset`"")
$cfg = [regex]::Replace($cfg, '(lightLabel:\s*)"[^"]*"', "`${1}`"$($p.lightLabel)`"")
$cfg = [regex]::Replace($cfg, '(darkLabel:\s*)"[^"]*"', "`${1}`"$($p.darkLabel)`"")
$cfg = [regex]::Replace($cfg, '(lightThemeColor:\s*)"[^"]*"', "`${1}`"$($p.lightBg)`"")
$cfg = [regex]::Replace($cfg, '(darkThemeColor:\s*)"[^"]*"', "`${1}`"$($p.darkBg)`"")
$cfg = [regex]::Replace($cfg, '(formulaMode:\s*)"[^"]*"', "`${1}`"$FormulaMode`"")
[System.IO.File]::WriteAllText($cfgPath, $cfg, $utf8NoBom)

Write-Output "THEME_APPLIED preset=$Preset subject=$Subject prefix=$StoragePrefix dir=$WebDir"
