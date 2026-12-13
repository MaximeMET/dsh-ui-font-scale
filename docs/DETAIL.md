# 界面字号

## 功能

- 启动时扫描页面样式，将界面基准字号从 13px 调到 14px（默认，约 `1.077` 倍）。
- 同步放大 DSH 的 UI 排版 token（`--dsw-font-*`）及其 `-font-size`、`-line-height` 分量。
- 按同一比例放大较小的纵向尺寸：`line-height`、`height`、`min/max-height`、上下 `padding` / `margin`。
- 对开关控件使用 CSS `zoom` 做整体等比缩放，并把滑块自身的 `zoom` 重置为 1，
  避免父级 `zoom` 继承造成滑块二次放大、超出胶囊。
- 跳过 `--dsh-content-font-size`、代码字号和终端字号，以及 `.markdown` / `[data-conversation]` 等正文区域，因此会话正文尺寸保持不变。
- 监听后续加载的样式表，懒加载的面板和对话框也会应用缩放。
- 在「设置 → 通用设置 → 界面字号」提供和「字号大小」同款的数字步进器，可选 13px–20px，修改后立即生效并持久化。

## 缩放范围

默认是 14px（`14/13 ≈ 1.077`）：界面最小字号 13px 变为 14px，12px 约为 13px，11px 约为 12px；选择 20px 时比例为 `20/13 ≈ 1.538`。

为避免破坏布局，只处理较小的固定像素值：行高 ≤ 48px、高度 ≤ 80px、上下间距 ≤ 32px；
百分比、`vh`、`em`、`calc()` 等相对值不处理，横向宽度一般保持不变（正方形图标和开关胶囊会等比放大）。
固定高度控件在放大后由内容撑开，不强行裁切；开关按整体比例缩放。

## 控制台接口

```js
__dshUiFontScale.size       // 当前基准字号（13–20）
__dshUiFontScale.scale      // 当前比例
__dshUiFontScale.setSize(15) // 按字号修改并持久化
__dshUiFontScale.set(1.1)   // 按比例修改（高级）
__dshUiFontScale.disable()  // 关闭并持久化
__dshUiFontScale.enable()   // 重新开启
__dshUiFontScale.rescan()   // 手动重新扫描样式
```

设置保存在浏览器 localStorage 的 `dsh-ui-font-scale:factor` 键中。

## 限制

- 只处理 CSS 中声明的像素值，不处理内联样式和 SVG 文本。
- 正文区域按选择器跳过；若第三方面板没有使用 DSH 的正文标记，其内部固定尺寸仍会随界面缩放。
- DSH 大版本升级后若界面 token 更名，插件会退化为只缩放固定像素字号，但仍可正常使用。
