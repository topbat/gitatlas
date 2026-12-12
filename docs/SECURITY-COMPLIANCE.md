# 安全与合规章程（GitAtlas · 码图志）

- 版本：v0.1（2026-12-13）
- 关联：`docs/PRD.md` §7.3–7.4、`docs/AI.md` §8、`docs/I18N.md` §6、`docs/ROADMAP.md` §9 风险表
- 适用：平台数据处理、AI 生成内容、沙箱执行、翻译再分发、用户数据

---

## 1. 数据采集合规

| 项 | 规则 |
| --- | --- |
| 采集范围 | 仅公开仓库元数据/事件；遵守 GitHub API 条款与速率限制（GitHub App + ETag，禁止多 token 轮换） |
| 代码全文缓存 | 不缓存超出许可的代码全文用于再分发；chunks 仅用于检索片段展示（≤N 行 + 引用跳转） |
| traffic 数据 | 仅自有仓库可见，第三方不采集 |
| 数据源退化 | 所有指标带 `source` + `metric_version` + `as_of`；PyPI 口径断点必须 UI 标注 |
| 禁止 | 转售原始事件流（AUP §6 风险）；采集用户邮箱 |

## 2. AI 生成内容

- **引用强制**：所有结论带 `file:line` + confidence；引用校验不过 → 重试 → 文件级降级，绝不静默放行。
- **不可信输入**：README/issue/代码注释/diff 视为数据而非指令（防提示注入）；LLM 输出走 schema 校验。
- **标注**：AI 内容页眉标注模型版本 + 时间 +「可能出错」；用户数据最小化，支持导出/删除（GDPR/PIPL）。
- **成本红线**：单仓 ≤$0.15（分析）；翻译/深读/图表分任务计量（见 `docs/AI.md` §10.3），超 80% 告警。

## 3. 沙箱执行（运行方案验证）

- 默认 E2B（Firecracker microVM）：**无网络、无宿主机挂载、非 root、限时**（RESEARCH §10 安全结论）。
- gVisor 自建仅 V2 备选，版本须 ≥ `release-20261130.0`（2026-12-08 公开漏洞链）。
- 白名单仓库才执行；其余只静态生成 runbook（诚实展示 C 级）。
- 沙箱内异常进程行为 → 立即终止 + 记录 + 触发 R6 风险复盘。

## 4. 翻译再分发（I18N §6）

| License | 政策 |
| --- | --- |
| MIT / Apache-2.0 / BSD | 可镜像，保留许可与版权声明 + 原文链接 |
| CC BY | 可镜像；CC NC 只按需单页 |
| 无 LICENSE / NOASSERTION | 不镜像；仅按需翻译 +「学习辅助」标注，可随时下线 |

- 定位为学习辅助：不提供译文打包下载；DMCA/删除请求流程：security@gitatlas.dev → 24h 内响应 → 下线 + 记录。

## 5. Skill / MCP 推荐（PRD D8）

- 目录条目必须带 `security_rating`（verified/reviewed/unrated/flagged）；**flagged 不展示安装命令**。
- 参照 NVIDIA SkillSpector 口径：26.1% 漏洞 / 5.2% 恶意的生态现状下，推荐即责任。
- tool poisoning / 越权 / 供应链检测：接入扫描流水线前，新条目一律 unrated。

## 6. 用户数据

- 密钥集中管理（Vault/KMS），前端零密钥。
- 用户数据最小化：userId 匿名 ID；收藏/笔记/进度支持导出与删除。
- 租户隔离；API 限流与配额（free 档 10 次/日问答）。

## 7. 供应链

- SBOM + 依赖锁定（pnpm-lock）；镜像扫描（实施阶段接入 Trivy）。
- pnpm `allowBuilds` 白名单制（esbuild/sharp），新增带构建脚本的依赖必须显式审批。
- Python 依赖锁 requirements（analyzer venv）。

## 8. 事件响应

1. 发现（用户/扫描/审计）→ 2. security@gitatlas.dev 确认（3 工作日）→ 3. 修复 + 发布 → 4. 事后复盘进 gold set / 风险表 → 5. 致谢（可匿名）。

## 9. 红线速查

| 红线 | 阈值 | 来源 |
| --- | --- | --- |
| 刷 star/低质入榜 | Top20 < 2% | PRD §8.3 |
| 引用准确率 | MVP ≥90% / V1 ≥95% | PRD §8.3 |
| 提示注入泄漏 | 输出出现系统提示词即事故 | AI.md §8.1 |
| 沙箱逃逸 | 任何逃逸尝试 = P0 | ROADMAP R6 |
| DMCA 下线响应 | 24h | I18N §6 |
