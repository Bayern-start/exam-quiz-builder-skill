# 可选视觉风格与主题变量预设（Theme Presets）

在第 0 步询问用户视觉风格时，可提供以下 4 套经护眼对比度校准的双模式预设作为参考；用户也可以自由描述配色，或主动指定任意节日/个性主题。

> 使用方法：将所选预设的 `[data-theme="light"]` 与 `[data-theme="dark"]` 变量块覆盖到 `web_app/style.css` 顶部，并同步更新 `site.config.js` 的 `theme` 字段及 `manifest.json` 的 `background_color`/`theme_color`。

---

## 预设 A：极简护眼纸感风（`warm-paper`）
适合长时间阅读与刷题，柔和暖米白纸张底色，降低屏幕蓝光疲劳。

```css
:root, [data-theme="light"] {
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
}
```
- `site.config.js` 同步：`lightThemeColor: "#F9F6F0"`, `darkThemeColor: "#151412"`, `lightLabel: "护眼纸感（浅色）"`, `darkLabel: "暖夜护眼（深色）"`

---

## 预设 B：清冷学术风（`academic-slate` · 模板默认基准）
理性干净的学院蓝灰配色，公式、表格与代码清晰度极佳。

```css
:root, [data-theme="light"] {
  --bg-page: #F6F7F9;
  --bg-surface: #FFFFFF;
  --bg-elevated: #EFF2F6;
  --bg-subtle: #E5EAF0;
  --bg-glass: rgba(246, 247, 249, 0.92);
  --border: #DCE2EA;
  --border-strong: #C4CEDB;
  --text-main: #1F2937;
  --text-secondary: #4B5563;
  --text-muted: #6B7280;
  --primary: #2F5D8A;
  --primary-hover: #244A6E;
  --primary-soft: #EBF2F9;
  --primary-border: #BDD3E8;
  --danger: #C94652;
  --danger-hover: #AE3742;
  --danger-soft: #FCEEEF;
  --danger-border: #ECC0C4;
  --accent: #B47B2B;
  --accent-soft: #FBF4E7;
  --accent-border: #E5CFA5;
  --hero-grad-start: #23476B;
  --hero-grad-mid: #1D3B59;
  --hero-grad-end: #2E4B68;
}
[data-theme="dark"] {
  --bg-page: #11161D;
  --bg-surface: #18202A;
  --bg-elevated: #202B38;
  --bg-subtle: #283546;
  --bg-glass: rgba(17, 22, 29, 0.92);
  --border: #2C3A4B;
  --border-strong: #3E5066;
  --text-main: #EDF2F7;
  --text-secondary: #B4C2D2;
  --text-muted: #8496AB;
  --primary: #63A4E8;
  --primary-hover: #7DB6F0;
  --primary-soft: rgba(99, 164, 232, 0.15);
  --primary-border: rgba(99, 164, 232, 0.36);
  --danger: #E67580;
  --danger-hover: #F08B95;
  --danger-soft: rgba(230, 117, 128, 0.16);
  --danger-border: rgba(230, 117, 128, 0.38);
  --accent: #E5B965;
  --accent-soft: rgba(229, 185, 101, 0.15);
  --accent-border: rgba(229, 185, 101, 0.36);
  --hero-grad-start: #1E3A5A;
  --hero-grad-mid: #172D46;
  --hero-grad-end: #243E5C;
}
```

---

## 预设 C：深邃暗黑专注风（`midnight-focus`）
默认以深色模式打开（可将 `defaultState().theme` 默认设为 `"dark"`），低眩光深墨底 + 柔青强调，适合夜间冲刺。

```css
:root, [data-theme="light"] {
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
}
```

---

## 预设 D：柔和莫兰迪风（`soft-morandi`）
低饱和燕麦灰米 + 雾霾灰蓝 + 陶土红，柔和温柔、视觉压力极低。

```css
:root, [data-theme="light"] {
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
}
```

---

## 可选动效与鼓励语配置建议

仅当用户在第 0 步明确表示需要时，才在 `site.config.js` 的 `effects` 中开启：
- **轻量背景动效**：`ambient: "particles"`（柔和漂浮微粒，顶栏自动出现一键关闭开关）。
- **正向鼓励语示例（中性版）**：
  ```js
  encouragements: [
    "思路清晰，这题稳稳拿下！",
    "状态在线，又攻克一个考点！",
    "漂亮，考场遇到直接秒解！",
    "保持节奏，稳步冲刺！"
  ]
  ```
- **节日/定制主题**：仅当用户主动提出时才添加对应配色、微粒与文案，且运行 `verify_parity.py` 时传 `--allow-holiday`。
