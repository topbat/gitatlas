# Logo 资产（GitAtlas · 码图志）

规范与设计说明见 [docs/BRAND.md](../../docs/BRAND.md)。

| 文件 | 用途 | 尺寸 |
| --- | --- | --- |
| `gitatlas-mark.svg` | 主标：深色圆角徽章 + 折叠地图 + 路线 | 512×512（矢量） |
| `gitatlas-mark-mono.svg` | 单色标，`currentColor`，用于水印/单色场景 | 512×512 |
| `gitatlas-wordmark-dark.svg` | 深色背景组合标（图 + GitAtlas + 码图志 + slogan） | 1200×300 |
| `gitatlas-wordmark-light.svg` | 浅色背景组合标 | 1200×300 |
| `gitatlas-social.svg` | 社交分享卡底稿（OG image） | 1200×630 |
| `favicon.svg` | 站点 favicon 源文件 | 64×64 |

## 在 Markdown 中使用

深浅色自适应（GitHub 支持）：

```html
<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)"
            srcset="assets/logo/gitatlas-wordmark-dark.svg">
    <img src="assets/logo/gitatlas-wordmark-light.svg" alt="GitAtlas · 码图志" width="480">
  </picture>
</p>
```

仅用图标：

```html
<img src="assets/logo/gitatlas-mark.svg" width="112" alt="GitAtlas 码图志">
```

单色标着色：`<img>` 引用的 SVG 无法继承外部 `currentColor`，请用 CSS `mask`：

```css
.glyph {
  width: 96px; height: 96px; background: #0F766E; /* 任意颜色 */
  -webkit-mask: url("assets/logo/gitatlas-mark-mono.svg") center / contain no-repeat;
  mask: url("assets/logo/gitatlas-mark-mono.svg") center / contain no-repeat;
}
```

## 导出 PNG / ICO（实施阶段）

```bash
# 任选一种矢量渲染器
npx --yes @resvg/res-js-cli ...        # 或
npx --yes sharp-cli -i gitatlas-mark.svg -o gitatlas-mark-512.png resize 512 512
```

GitHub 仓库 Social preview 只接受 PNG/JPG：用 `gitatlas-social.svg` 导出 1280×640 PNG（≤1MB）后，在仓库 Settings → Social preview 上传。
