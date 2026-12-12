# 贡献指南（Contributing）

感谢关注 GitAtlas（码图志）。当前项目处于**方案设计阶段（Phase 0）**：仓库里是设计文档与品牌资产，还没有代码。因此贡献方式与常规代码仓库略有不同。

---

## 1. 现阶段接受什么

| 类型 | 是否接受 | 说明 |
| --- | --- | --- |
| 文档事实纠错（数据源、API 限制、价格、版本号） | ✅ 非常欢迎 | 请附可验证来源（官方 changelog、文档链接） |
| 指标口径与公式讨论 | ✅ 欢迎 | 请在 Issue 中先讨论，达成一致后再改文档 |
| 架构/成本方案建议 | ✅ 欢迎 | 大改动请先开 Issue 对齐，避免无效工作量 |
| 品牌与文案建议 | ✅ 欢迎 | 遵循 `docs/BRAND.md` 的语气规范 |
| 功能代码 | ⏳ 暂不接受 | M0 验证完成、仓库骨架建立后再开放 |
| 安全漏洞报告 | ❌ 请勿走 Issue | 见 [SECURITY.md](SECURITY.md) |

## 2. 文档写作规范

1. **结论先行**：每节第一句给出结论，论据随后。
2. **数字带来源**：价格、限额、版本号注明「2026-12 在线查询」等时间戳；不确定的标 ⚠。
3. **事实与推断分离**：推断必须标注「推断」并给出推理依据。
4. **口径唯一**：指标公式以 `docs/METRICS.md` 为准，其他文档引用而不重复定义；确需摘要时注明「以 METRICS 为准」。
5. **语言**：简体中文为主；专有名词保留英文（GitHub、MCP、breaking change）。
6. **表格优先**：对比、清单、参数尽量用表格，少用大段文字。

## 3. 提交规范（Conventional Commits）

```text
<type>(<scope>): <subject>

docs(prd): 修正 MVP 运行方案验收口径
docs(metrics): 统一可学习性七维权重
fix(research): star 名单接口 2026-07 起仅 admin 可见
chore(brand): 更新 logo 深色组合标
```

- `type`：`docs` / `fix` / `chore` / `brand`（品牌资产）/ `ci`。
- `subject` 用中文或英文均可，不超过 50 字符，句末不加标点。
- 一个提交只做一件事；大改动拆分提交。

## 4. 分支与 PR

- 分支名：`docs/<topic>`、`fix/<topic>`、`brand/<topic>`。
- PR 标题遵循上述 Conventional Commits 格式。
- PR 必须包含：
  - [ ] 改动动机（链接对应 Issue）
  - [ ] 变更摘要（改了哪些结论/口径）
  - [ ] 影响范围自查：是否需要同步更新其他文档（如 METRICS 改动是否影响 ARCHITECTURE/AI）
  - [ ] 如涉及数字/价格：来源链接与查询日期
- 至少 1 位维护者批准后合并；合并采用 squash。

## 5. 本地检查（当前无需构建）

```bash
# Markdown 链接有效性（可选，装 lychee 后）
lychee --exclude "img.shields.io" README.md docs/*.md

# 中文乱码自查：文件必须是 UTF-8 无 BOM
# PowerShell 下验证 SVG 合法性：
# [xml][System.IO.File]::ReadAllText("assets/logo/xxx.svg", [Text.Encoding]::UTF8)
```

## 6. 行为准则

参与本项目即表示同意 [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)。

## 7. 许可说明

本仓库以 [Apache License 2.0](LICENSE) 开源。你提交 PR 时即表示同意该贡献以 Apache-2.0 协议授权给本项目（与 Apache-2.0 第 5 条「提交贡献」条款一致），无需额外签署 CLA/DCO。
