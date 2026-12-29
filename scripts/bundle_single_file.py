#!/usr/bin/env python3
"""打包与离线单文件导出脚本（bundle_single_file.py）

功能：
1. --zip <out.zip>           ：将 web_app/ 打包为干净的静态发布压缩包（适配 EdgeOne / Netlify Drop）
2. --single-html <out.html>  ：将 style.css / site.config.js / questions.js / knowledge.js / app.js / icon.svg
                               内联为单文件离线 HTML 备用
"""

import argparse
import base64
import re
import zipfile
from pathlib import Path


def make_zip(web_dir: Path, out_zip: Path) -> None:
    out_zip.parent.mkdir(parents=True, exist_ok=True)
    skip = {"parity_report.md", ".DS_Store"}
    with zipfile.ZipFile(out_zip, "w", zipfile.ZIP_DEFLATED) as zf:
        for f in sorted(web_dir.rglob("*")):
            if not f.is_file():
                continue
            if f.name in skip or f.suffix == ".zip" or ".git" in f.parts:
                continue
            zf.write(f, f.relative_to(web_dir))
    print(f"[PASS] 已生成静态发布包：{out_zip} ({out_zip.stat().st_size:,} 字节)")


def make_single_html(web_dir: Path, out_html: Path) -> None:
    html = (web_dir / "index.html").read_text(encoding="utf-8")

    css_path = web_dir / "style.css"
    if css_path.exists():
        css = css_path.read_text(encoding="utf-8")
        html = re.sub(
            r'<link\s+rel="stylesheet"\s+href="\./style\.css"\s*/?>',
            lambda _: f"<style>\n{css}\n</style>",
            html,
        )

    icon_path = web_dir / "icon.svg"
    if icon_path.exists():
        b64 = base64.b64encode(icon_path.read_bytes()).decode("ascii")
        data_uri = f"data:image/svg+xml;base64,{b64}"
        html = html.replace('href="./icon.svg"', f'href="{data_uri}"')

    # 单文件离线包中移除外部 manifest.json 引用以免控制台 404
    html = re.sub(r'\s*<link\s+rel="manifest"\s+href="\./manifest\.json"\s*/?>', "", html)

    for js_name in ("site.config.js", "questions.js", "knowledge.js", "app.js"):
        js_path = web_dir / js_name
        if js_path.exists():
            js_code = js_path.read_text(encoding="utf-8").replace("</script>", "<\\/script>")
            html = re.sub(
                rf'<script\s+src="\./{re.escape(js_name)}"\s*></script>',
                lambda _: f"<script>\n{js_code}\n</script>",
                html,
            )

    out_html.parent.mkdir(parents=True, exist_ok=True)
    out_html.write_text(html, encoding="utf-8")
    print(f"[PASS] 已生成离线单文件：{out_html} ({out_html.stat().st_size:,} 字节)")


def main():
    ap = argparse.ArgumentParser(description="将 web_app/ 打包为发布 zip 或单文件离线 HTML")
    ap.add_argument("web_app_dir", help="web_app 目录路径")
    ap.add_argument("--zip", dest="out_zip", default="", help="输出 zip 路径")
    ap.add_argument("--single-html", dest="out_html", default="", help="输出单文件 HTML 路径")
    args = ap.parse_args()

    web_dir = Path(args.web_app_dir).resolve()
    if not (web_dir / "index.html").exists():
        print(f"[FAIL] {web_dir} 中未找到 index.html")
        raise SystemExit(1)

    if not args.out_zip and not args.out_html:
        args.out_zip = str(web_dir.parent / "web_app.zip")

    if args.out_zip:
        make_zip(web_dir, Path(args.out_zip).resolve())
    if args.out_html:
        make_single_html(web_dir, Path(args.out_html).resolve())


if __name__ == "__main__":
    main()
