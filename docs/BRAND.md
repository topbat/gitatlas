# GitAtlas 品牌指南（Brand Guide）

- 版本：v0.1（2026-12-12）
- 适用：产品命名、Logo 使用、视觉与文案口径
- 资产目录：`assets/logo/`

---

## 1. 名称

| 项 | 内容 |
| --- | --- |
| 英文名 | **GitAtlas** |
| 中文名 | **码图志**（mǎ tú zhì） |
| 组合写法 | GitAtlas · 码图志 |
| 简称 | Atlas / 图志 |
| 域名（计划） | gitatlas.dev（**待注册核验**） |
| Slogan（中） | 读懂 GitHub，从发现到跑起来 |
| Slogan（英） | The living atlas of open source |
| 一句话 | 面向开发者的 GitHub 学习与研究平台：发现 → 评估 → 理解 → 运行 → 追踪 |

### 1.1 命名逻辑

- **Git + Atlas**：Atlas 既是"地图集"，也是"撑起天空的巨人"——寓意为开源世界绘制一张可持续更新的学习地图。
- **码 + 图志**：「码」即代码；「图志」是中国传统的"annotated gazetteer"（有注记的地图与记录），强调**带证据、带注释、持续更新**——这正是产品的差异点（Cited & Cheap）。
- 中英文不是直译，而是同一概念的双语表达：都指向"给代码世界画一张活的地图"。

### 1.2 命名决策记录

| 候选 | 中文 | 结论 | 理由 |
| --- | --- | --- | --- |
| **GitAtlas** | **码图志** | ✅ 采用（工作名） | 语义完整、中英各自成立、易读易记 |
| RepoRead | 码阅 | 备选 | 偏"阅读"，盖不住「运行/追踪」 |
| GitHarbor | 码港 | ❌ 否决 | RepoHarbor、CodeHarbor（码港）已在用，冲突明显 |
| GitDock | 码坞 | ❌ 否决 | GitDock、吾码坞在用；Docker 联想过强 |
| GitPrism | 码棱 | ❌ 否决 | GitPrism / RepoPrism 已在用 |
| GitAtlas | 码图 | ❌ 否决（中文） | 快手内部框架「码图（matu-framework）」已占名 |

### 1.3 商标与合规（上线前必做）

> 开源社区已存在若干 GitAtlas 同名**小项目**（如 npm `gitatlas`、VS Code 插件、GitHub 客户端等），均非同赛道产品，但正式商用前仍需完成：

- [ ] 中国 / 美国商标检索（第 9、42 类）。
- [ ] 域名核验与注册：gitatlas.dev / gitatlas.io / gitatlas.com。
- [ ] GitHub / 社交平台 handle：@gitatlas。
- [ ] 若检索冲突，启用备选名（RepoRead / 码阅），并同步更新全部文档。

### 1.4 书写规范

| 场景 | 正确 | 错误 |
| --- | --- | --- |
| 英文 | GitAtlas | gitatlas（正文）、Git Atlas、GITATLAS |
| 中文 | 码图志 | 码图、玛图志 |
| 组合 | GitAtlas · 码图志 | GitAtlas码图志 |
| 不翻译 | 不译作「吉特阿特拉斯」 | — |
| 代码/包名 | `gitatlas`（全小写） | `GitAtlas`（npm 包名等） |

---

## 2. Logo

### 2.1 概念

一枚**折叠地图**（atlas）+ 一条**路线**（三个节点）+ 一枚**目的地图钉**：

- 折叠地图 = Atlas 本体；三折面板明暗不同，象征同一仓库的三个切面（结构 / 指标 / 运行方式）。
- 路线与节点 = 学习闭环「发现 → 理解 → 运行」，中间节点是过程，末端图钉是"跑起来"的那一刻。
- 琥珀色图钉 = 方向与目的地；青色 = 已验证（Verified）的信号色。
- 背景等高线 = 开源世界的地形，低调存在，不抢主体。

### 2.2 资产清单

| 文件 | 用途 |
| --- | --- |
| `gitatlas-mark.svg` | 主标（圆角方 + 彩色地图），App 图标、社交头像、README 头图 |
| `gitatlas-mark-mono.svg` | 单色标（`currentColor`），水印、打印、单色场景 |
| `gitatlas-wordmark-dark.svg` | 深色背景组合标（图标 + 名称 + slogan） |
| `gitatlas-wordmark-light.svg` | 浅色背景组合标 |
| `gitatlas-social.svg` | 1200×630 社交分享卡（OG image 底稿） |
| `favicon.svg` | 站点图标源文件 |

> PNG/ICO 导出待实施阶段用构建脚本生成（如 `sharp` / `resvg`）；GitHub 仓库的 social preview 需上传 PNG（≤1MB，建议 1280×640）。

### 2.3 使用规则

- **最小尺寸**：主标 24px；组合标高度 ≥ 120px；favicon 按 16px 优化过。
- **留白**：四周留白 ≥ 标志高度的 1/4。
- **允许**：等比缩放；在深/浅背景间切换 dark/light 版本。
- **禁止**：拉伸变形、改色、加投影描边、把地图面板拆开单独用、把图钉换成其他图标。
- **单色场景**：一律用 `gitatlas-mark-mono.svg`，通过 `color` 控制颜色。

---

## 3. 色彩

| 角色 | 名称 | HEX | 用途 |
| --- | --- | --- | --- |
| 底色 | 墨 Ink | `#0B1220` | 深色背景、Badge |
| 底色 2 | 深青 Deep Teal | `#0E2A2A` | 渐变收尾 |
| 主色 | 信号青 Signal | `#2DD4BF` | 品牌、链接、已验证标记 |
| 辅色 | 图蓝 Atlas Blue | `#38BDF8` | 数据可视化、图表 |
| 强调 | 琥珀 Beacon | `#F59E0B` | 目的地、警示、图钉 |
| 文字 | 纸白 Paper | `#F8FAFC` | 深色背景正文 |
| 文字 | 石墨 Slate | `#94A3B8` | 次要文字 |
| 语义 | 成功/失败/警告 | `#22C55E` / `#EF4444` / `#F59E0B` | 状态标记（可运行度 A/B/C/D 等） |

**对比度**：正文文字对比度 ≥ 4.5:1；`#2DD4BF` 在 `#0B1220` 上约 9:1，可作正文强调色。

---

## 4. 字体

| 场景 | 字体 | 回退 |
| --- | --- | --- |
| 拉丁文标题/正文 | Inter | system-ui |
| 中文 | Noto Sans SC | PingFang SC / Microsoft YaHei |
| 代码 | JetBrains Mono | Consolas / monospace |

---

## 5. 文案语气（Voice）

1. **直接**：说「能不能跑、卡在哪」，不说「一键部署、极速体验」。
2. **可验证**：结论必须带证据（`file:line`、数字、来源）；说不出证据就标注「推断」。
3. **诚实**：承认不确定性；「我们不知道」优于编造。
4. **克制的幽默**：可以有温度，但不玩梗堆表情。
5. **中英混排规范**：专有名词保留英文（GitHub、MCP、breaking change）；中文语境下数字用阿拉伯数字。

**反例 → 正例**：

| 反例 | 正例 |
| --- | --- |
| 一键运行任何项目 | 3 分钟内告诉你能否跑、卡在哪、怎么修 |
| 强大的 AI 深度理解代码 | 每个结论附 `file:line` 引用与置信度 |
| 海量数据洞察 | 5 万仓库、每小时更新，口径公开可复现 |

---

## 6. 资产维护约定

- 所有品牌源文件存 `assets/logo/`，SVG 为唯一源；PNG 为构建产物，不入库。
- 修改 Logo 必须同步：`README.md`、本指南、`gitatlas-social.svg`、站点 favicon。
- 新增语言版本时，组合标新增 `<lang>-wordmark-{dark,light}.svg`。
