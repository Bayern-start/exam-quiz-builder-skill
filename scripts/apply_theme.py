#!/usr/bin/env python3
"""零 Token 一键应用主题配色与基础站点配置脚本（apply_theme.py）

功能：
在不让 AI 读取 2900 行 style.css 与 5550 行 app.js 全文的前提下，无损完成：
1. 将选定的护眼预设（warm-paper / academic-slate / midnight-focus / soft-morandi）
   的浅/深色语义 CSS 变量精确写入 web_app/style.css 顶部；
2. 同步更新 web_app/manifest.json（name / short_name / background_color / theme_color）；
3. 同步更新 web_app/index.html（<title> / apple-mobile-web-app-title / theme-color）；
4. 同步更新 web_app/site.config.js（subject / storagePrefix / theme / formulaMode / effects）；
5. 可选开启默认深色模式（如 midnight-focus），自动把 app.js 默认主题改为 dark。

最终产物与人工逐行编辑 100% 等价，且彻底消除读取大模板文件的 Token 浪费。
"""

import argparse
import json
import re
from pathlib import Path

PRESETS = {
    "warm-paper": {
        "lightLabel": "护眼纸感（浅色）",
        "darkLabel": "暖夜护眼（深色）",
        "lightThemeColor": "#F9F6F0",
        "darkThemeColor": "#151412",
        "manifestTheme": "#3A6B5C",
        "defaultDark": False,
        "light": {
            "--bg-page": "#F9F6F0",
            "--bg-surface": "#FFFDF9",
            "--bg-elevated": "#F2EDE3",
            "--bg-subtle": "#E9E2D4",
            "--bg-glass": "rgba(249, 246, 240, 0.92)",
            "--border": "#E2D9C8",
            "--border-strong": "#CEC2AC",
            "--text-main": "#262522",
            "--text-secondary": "#59554C",
            "--text-muted": "#847E72",
            "--primary": "#3A6B5C",
            "--primary-hover": "#2D5649",
            "--primary-soft": "#EAF3EF",
            "--primary-border": "#B9D6CC",
            "--danger": "#C24B4B",
            "--danger-hover": "#A63C3C",
            "--danger-soft": "#FBEFEF",
            "--danger-border": "#E8BEBE",
            "--accent": "#B37E2E",
            "--accent-soft": "#FAF2E3",
            "--accent-border": "#E3CCA3",
            "--hero-grad-start": "#2E574B",
            "--hero-grad-mid": "#25463C",
            "--hero-grad-end": "#3E594F",
        },
        "dark": {
            "--bg-page": "#151412",
            "--bg-surface": "#1E1C19",
            "--bg-elevated": "#272420",
            "--bg-subtle": "#312D28",
            "--bg-glass": "rgba(21, 20, 18, 0.92)",
            "--border": "#36322C",
            "--border-strong": "#4A443C",
            "--text-main": "#F1ECE3",
            "--text-secondary": "#BFB7AA",
            "--text-muted": "#8E8679",
            "--primary": "#66B59C",
            "--primary-hover": "#7DC6AE",
            "--primary-soft": "rgba(102, 181, 156, 0.15)",
            "--primary-border": "rgba(102, 181, 156, 0.36)",
            "--danger": "#E57A7A",
            "--danger-hover": "#EE9090",
            "--danger-soft": "rgba(229, 122, 122, 0.16)",
            "--danger-border": "rgba(229, 122, 122, 0.38)",
            "--accent": "#E2B464",
            "--accent-soft": "rgba(226, 180, 100, 0.15)",
            "--accent-border": "rgba(226, 180, 100, 0.36)",
            "--hero-grad-start": "#25433A",
            "--hero-grad-mid": "#1D352E",
            "--hero-grad-end": "#2F4B42",
        },
    },
    "academic-slate": {
        "lightLabel": "清冷学术（浅色）",
        "darkLabel": "深海夜读（深色）",
        "lightThemeColor": "#F6F7F9",
        "darkThemeColor": "#11161D",
        "manifestTheme": "#2F5D8A",
        "defaultDark": False,
        "light": {
            "--bg-page": "#F6F7F9",
            "--bg-surface": "#FFFFFF",
            "--bg-elevated": "#EFF2F6",
            "--bg-subtle": "#E5EAF0",
            "--bg-glass": "rgba(246, 247, 249, 0.92)",
            "--border": "#DCE2EA",
            "--border-strong": "#C4CEDB",
            "--text-main": "#1F2937",
            "--text-secondary": "#4B5563",
            "--text-muted": "#6B7280",
            "--primary": "#2F5D8A",
            "--primary-hover": "#244A6E",
            "--primary-soft": "#EBF2F9",
            "--primary-border": "#BDD3E8",
            "--danger": "#C94652",
            "--danger-hover": "#AE3742",
            "--danger-soft": "#FCEEEF",
            "--danger-border": "#ECC0C4",
            "--accent": "#B47B2B",
            "--accent-soft": "#FBF4E7",
            "--accent-border": "#E5CFA5",
            "--hero-grad-start": "#23476B",
            "--hero-grad-mid": "#1D3B59",
            "--hero-grad-end": "#2E4B68",
        },
        "dark": {
            "--bg-page": "#11161D",
            "--bg-surface": "#18202A",
            "--bg-elevated": "#202B38",
            "--bg-subtle": "#283546",
            "--bg-glass": "rgba(17, 22, 29, 0.92)",
            "--border": "#2C3A4B",
            "--border-strong": "#3E5066",
            "--text-main": "#EDF2F7",
            "--text-secondary": "#B4C2D2",
            "--text-muted": "#8496AB",
            "--primary": "#63A4E8",
            "--primary-hover": "#7DB6F0",
            "--primary-soft": "rgba(99, 164, 232, 0.15)",
            "--primary-border": "rgba(99, 164, 232, 0.36)",
            "--danger": "#E67580",
            "--danger-hover": "#F08B95",
            "--danger-soft": "rgba(230, 117, 128, 0.16)",
            "--danger-border": "rgba(230, 117, 128, 0.38)",
            "--accent": "#E5B965",
            "--accent-soft": "rgba(229, 185, 101, 0.15)",
            "--accent-border": "rgba(229, 185, 101, 0.36)",
            "--hero-grad-start": "#1E3A5A",
            "--hero-grad-mid": "#172D46",
            "--hero-grad-end": "#243E5C",
        },
    },
    "midnight-focus": {
        "lightLabel": "极简浅色",
        "darkLabel": "深邃暗黑（深色）",
        "lightThemeColor": "#F3F5F8",
        "darkThemeColor": "#0B1017",
        "manifestTheme": "#0F766E",
        "defaultDark": True,
        "light": {
            "--bg-page": "#F3F5F8",
            "--bg-surface": "#FFFFFF",
            "--bg-elevated": "#EAEFF5",
            "--bg-subtle": "#DFE6EF",
            "--bg-glass": "rgba(243, 245, 248, 0.92)",
            "--border": "#D5DEE9",
            "--border-strong": "#BAC8DA",
            "--text-main": "#18202C",
            "--text-secondary": "#465366",
            "--text-muted": "#6C7A8E",
            "--primary": "#0F766E",
            "--primary-hover": "#0B5E58",
            "--primary-soft": "#E6F6F4",
            "--primary-border": "#A8DDD8",
            "--danger": "#D1435B",
            "--danger-hover": "#B4344A",
            "--danger-soft": "#FCECEF",
            "--danger-border": "#EBB8C1",
            "--accent": "#C07D20",
            "--accent-soft": "#FCF3E4",
            "--accent-border": "#E8CBA0",
            "--hero-grad-start": "#0F2937",
            "--hero-grad-mid": "#133847",
            "--hero-grad-end": "#10494A",
        },
        "dark": {
            "--bg-page": "#0B1017",
            "--bg-surface": "#121923",
            "--bg-elevated": "#1A2331",
            "--bg-subtle": "#222E40",
            "--bg-glass": "rgba(11, 16, 23, 0.93)",
            "--border": "#253347",
            "--border-strong": "#364963",
            "--text-main": "#E8EEF6",
            "--text-secondary": "#A9B8CB",
            "--text-muted": "#76889F",
            "--primary": "#2DD4BF",
            "--primary-hover": "#5EEAD4",
            "--primary-soft": "rgba(45, 212, 191, 0.14)",
            "--primary-border": "rgba(45, 212, 191, 0.34)",
            "--danger": "#FB7185",
            "--danger-hover": "#FDA4AF",
            "--danger-soft": "rgba(251, 113, 133, 0.15)",
            "--danger-border": "rgba(251, 113, 133, 0.36)",
            "--accent": "#FBBF24",
            "--accent-soft": "rgba(251, 191, 36, 0.14)",
            "--accent-border": "rgba(251, 191, 36, 0.35)",
            "--hero-grad-start": "#0E2A38",
            "--hero-grad-mid": "#10202F",
            "--hero-grad-end": "#133B3F",
        },
    },
    "soft-morandi": {
        "lightLabel": "柔和莫兰迪（浅色）",
        "darkLabel": "静谧暖灰（深色）",
        "lightThemeColor": "#F6F4F1",
        "darkThemeColor": "#171615",
        "manifestTheme": "#5B768A",
        "defaultDark": False,
        "light": {
            "--bg-page": "#F6F4F1",
            "--bg-surface": "#FDFCFB",
            "--bg-elevated": "#EEEAE4",
            "--bg-subtle": "#E4DFD7",
            "--bg-glass": "rgba(246, 244, 241, 0.92)",
            "--border": "#DDD7CE",
            "--border-strong": "#C9C1B6",
            "--text-main": "#312F2D",
            "--text-secondary": "#625E59",
            "--text-muted": "#8C867F",
            "--primary": "#5B768A",
            "--primary-hover": "#496173",
            "--primary-soft": "#EDF2F5",
            "--primary-border": "#C4D2DC",
            "--danger": "#B86560",
            "--danger-hover": "#9E524D",
            "--danger-soft": "#F7ECEB",
            "--danger-border": "#DFC0BE",
            "--accent": "#A98657",
            "--accent-soft": "#F7F1E7",
            "--accent-border": "#DECBB0",
            "--hero-grad-start": "#4A6070",
            "--hero-grad-mid": "#3E515F",
            "--hero-grad-end": "#5B636E",
        },
        "dark": {
            "--bg-page": "#171615",
            "--bg-surface": "#21201E",
            "--bg-elevated": "#2A2927",
            "--bg-subtle": "#353330",
            "--bg-glass": "rgba(23, 22, 21, 0.92)",
            "--border": "#3B3936",
            "--border-strong": "#4F4C48",
            "--text-main": "#EFECE8",
            "--text-secondary": "#BCB7B0",
            "--text-muted": "#8E8881",
            "--primary": "#89ABC4",
            "--primary-hover": "#A0BED4",
            "--primary-soft": "rgba(137, 171, 196, 0.16)",
            "--primary-border": "rgba(137, 171, 196, 0.36)",
            "--danger": "#D88B86",
            "--danger-hover": "#E3A09C",
            "--danger-soft": "rgba(216, 139, 134, 0.16)",
            "--danger-border": "rgba(216, 139, 134, 0.38)",
            "--accent": "#CEAE7E",
            "--accent-soft": "rgba(206, 174, 126, 0.15)",
            "--accent-border": "rgba(206, 174, 126, 0.36)",
            "--hero-grad-start": "#374855",
            "--hero-grad-mid": "#2C3944",
            "--hero-grad-end": "#434952",
        },
    },
}


def replace_css_block_vars(block_text: str, mapping: dict[str, str]) -> str:
    out = block_text
    for var_name, val in mapping.items():
        pat = re.compile(rf"({re.escape(var_name)}\s*:\s*)([^;]+)(;)")
        out, n = pat.subn(lambda m, v=val: f"{m.group(1)}{v}{m.group(3)}", out, count=1)
        if n == 0:
            # 若变量不存在，插入到闭括号前
            out = re.sub(r"\}\s*$", f"  {var_name}: {val};\n}}", out)
    return out


def update_style_css(style_path: Path, preset: dict) -> None:
    css = style_path.read_text(encoding="utf-8")
    light_pat = re.compile(r"(:root\s*,\s*\[data-theme=\"light\"\]\s*\{[\s\S]*?\})")
    dark_pat = re.compile(r"(\[data-theme=\"dark\"\]\s*\{[\s\S]*?\})")

    m_l = light_pat.search(css)
    m_d = dark_pat.search(css)
    if not m_l or not m_d:
        raise RuntimeError(f"无法在 {style_path} 中定位浅/深色主题变量块")

    css = light_pat.sub(lambda m: replace_css_block_vars(m.group(1), preset["light"]), css, count=1)
    css = dark_pat.sub(lambda m: replace_css_block_vars(m.group(1), preset["dark"]), css, count=1)
    style_path.write_text(css, encoding="utf-8")


def update_js_string_field(text: str, field: str, value: str) -> str:
    escaped = json.dumps(value, ensure_ascii=False)
    pat = re.compile(rf'(\b{re.escape(field)}\s*:\s*)"(?:\\.|[^"\\])*"')
    return pat.sub(lambda m: f"{m.group(1)}{escaped}", text, count=1)


def main():
    ap = argparse.ArgumentParser(description="零 Token 一键套用护眼主题预设与基础站点配置")
    ap.add_argument("web_app_dir", help="目标 web_app 目录")
    ap.add_argument("--preset", choices=sorted(PRESETS.keys()), required=True, help="主题预设名")
    ap.add_argument("--subject", default="", help="科目全称（写入 site.config.js / manifest / index.html）")
    ap.add_argument("--short-title", default="", help="主屏幕简称（≤6 字最佳）")
    ap.add_argument("--storage-prefix", default="", help="独立存储前缀（如 linear_algebra_2026_v1）")
    ap.add_argument("--formula-mode", choices=["katex", "html"], default="", help="公式渲染模式")
    ap.add_argument("--ambient", choices=["none", "particles"], default="", help="背景轻动效")
    ap.add_argument("--sparkles", choices=["true", "false"], default="", help="答对星光反馈")
    ap.add_argument("--default-dark", action="store_true", help="强制默认深色模式")
    args = ap.parse_args()

    web_dir = Path(args.web_app_dir).resolve()
    preset = PRESETS[args.preset]

    # 1) 更新 style.css
    style_path = web_dir / "style.css"
    update_style_css(style_path, preset)

    # 2) 更新 site.config.js
    cfg_path = web_dir / "site.config.js"
    cfg = cfg_path.read_text(encoding="utf-8")
    cfg = update_js_string_field(cfg, "presetName", args.preset)
    cfg = update_js_string_field(cfg, "lightLabel", preset["lightLabel"])
    cfg = update_js_string_field(cfg, "darkLabel", preset["darkLabel"])
    cfg = update_js_string_field(cfg, "lightThemeColor", preset["lightThemeColor"])
    cfg = update_js_string_field(cfg, "darkThemeColor", preset["darkThemeColor"])
    if args.subject:
        cfg = update_js_string_field(cfg, "name", args.subject)
        cfg = update_js_string_field(cfg, "pageTitle", f"{args.subject} · 刷题与自测系统")
    if args.short_title:
        cfg = update_js_string_field(cfg, "shortTitle", args.short_title)
    if args.storage_prefix:
        if not re.match(r"^[A-Za-z0-9_-]{3,64}$", args.storage_prefix):
            raise SystemExit(f"[FAIL] 无效的 storagePrefix：{args.storage_prefix!r}")
        cfg = update_js_string_field(cfg, "storagePrefix", args.storage_prefix)
    if args.formula_mode:
        cfg = update_js_string_field(cfg, "formulaMode", args.formula_mode)
    if args.ambient:
        cfg = update_js_string_field(cfg, "ambient", args.ambient)
    if args.sparkles:
        cfg = re.sub(r"(\bsparkles\s*:\s*)(?:true|false)", rf"\g<1>{args.sparkles}", cfg, count=1)
    cfg_path.write_text(cfg, encoding="utf-8")

    # 3) 更新 manifest.json
    manifest_path = web_dir / "manifest.json"
    if manifest_path.exists():
        mf = json.loads(manifest_path.read_text(encoding="utf-8"))
        mf["background_color"] = preset["darkThemeColor"] if (args.default_dark or preset["defaultDark"]) else preset["lightThemeColor"]
        mf["theme_color"] = preset["manifestTheme"]
        if args.subject:
            mf["name"] = f"{args.subject}刷题系统"
        if args.short_title:
            mf["short_name"] = args.short_title
        manifest_path.write_text(json.dumps(mf, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    # 4) 更新 index.html 元信息
    html_path = web_dir / "index.html"
    if html_path.exists():
        html = html_path.read_text(encoding="utf-8")
        tc = preset["darkThemeColor"] if (args.default_dark or preset["defaultDark"]) else preset["lightThemeColor"]
        html = re.sub(r'(<meta\s+name="theme-color"\s+content=")[^"]*(")', rf"\g<1>{tc}\g<2>", html)
        if args.subject:
            html = re.sub(r"<title>[\s\S]*?</title>", f"<title>{args.subject} · 刷题与自测系统</title>", html, count=1)
        if args.short_title:
            html = re.sub(
                r'(<meta\s+name="apple-mobile-web-app-title"\s+content=")[^"]*(")',
                rf"\g<1>{args.short_title}\g<2>",
                html,
            )
        html_path.write_text(html, encoding="utf-8")

    # 5) 若为默认深色主题，同步更新 app.js 中 defaultState().theme（不需 AI 读 app.js）
    app_path = web_dir / "app.js"
    if app_path.exists() and (args.default_dark or preset["defaultDark"]):
        app_txt = app_path.read_text(encoding="utf-8")
        app_txt_new = re.sub(r'(theme\s*:\s*)"light"', r'\1"dark"', app_txt, count=1)
        app_path.write_text(app_txt_new, encoding="utf-8")

    print(
        f"[PASS] 已应用主题预设 {args.preset} -> {web_dir}\n"
        f"  - style.css / manifest.json / index.html / site.config.js 已同步更新"
        + (f"\n  - storagePrefix={args.storage_prefix}" if args.storage_prefix else "")
        + ("\n  - 已设为默认深色模式" if (args.default_dark or preset["defaultDark"]) else "")
    )


if __name__ == "__main__":
    main()
