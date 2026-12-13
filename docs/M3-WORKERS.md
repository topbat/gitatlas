# M3 Workers：翻译持久化、验证落库与依赖采集

本文记录 M3 三个 Worker 的落地口径：**翻译增量与质量门禁**、**运行验证落库字段映射**、
**manifest 生态矩阵与幂等键**，以及明确未做的部分。目标是「没有实现就不写库、不编数据」：
所有解析/验证结果都带证据与失败原因，重复执行幂等。

## 1. 翻译持久化（`services/translator/src/store.ts`）

### 1.1 分块（`collectDocBlocks`）

输入 `{ path, content, commitSha }[]` 与 `repoId`，输出 `DocBlock[]`。

| Markdown 节点 | 处理 |
| --- | --- |
| 标题（H1–H6） | 一个块，`astMeta.kind=heading`、`astMeta.headingLevel=depth` |
| 段落 | 一个块，`kind=paragraph` |
| 列表 | 每个 `listItem` 一个块，`kind=list-item` |
| 引用块 | 一个块，`kind=blockquote` |
| 代码块 / HTML / 表格 / 链接定义 / 分隔线 | **跳过**，不产生块 |
| 行内代码 / 行内 HTML / URL / 锚点 | 以 `«Tn»` 占位保护，绝不送模型 |

- `blockIndex` 在**文件内**从 0 递增；被跳过的节点不占编号。
- `blockHash = sha256(normalize(source))`，归一化会统一 CRLF→LF、去掉行尾空白与
  首尾空行。同语义内容在不同换行风格下 hash 一致，保证增量判定稳定。
- 空文件不产生块；`translateRepo` 对空文件**不写库**（没有块就没有行，不用空记录
  假装「已翻译」）。

### 1.2 增量与落库（`translateRepo`）

```
files ──collectDocBlocks──▶ blocks
                               │
              translations(blockHash, lang=zh) 命中且 status=ok ?
                               │ yes                 │ no
                               ▼                     ▼
                            复用（0 调用）      只译缺失块（translateBlocks）
                               │                     │
                               └──────┬──────────────┘
                                      ▼
                  doc_blocks upsert + translations upsert
```

- 唯一键：`doc_blocks(repoId, path, commitSha, blockIndex)`、
  `translations(blockHash, lang)`；重复执行只更新，不产生重复行。
- 同一 `path + commitSha` 内块数变少时，会删除多余 `blockIndex`；空文件不删。
- `translations` 是全局块缓存：旧 commit 的 hash 保留，跨仓库/跨 commit 复用。
- 返回指标：`blocks / translated / reused / calls / codeIntactRate / termViolationRate`。
  第二次对同一输入执行时 `calls=0`、`reused=blocks`。

### 1.3 质量门禁

| 门禁 | 判定 | 失败处理 |
| --- | --- | --- |
| 代码完整性（红线） | 译前译后代码块逐字节一致 + 行内 code 占位回填 | 该块 `status=partial`，读取层显原文 |
| 链接/锚点 | `](…)` 数量一致 | 同上 |
| 标题结构 | 标题层级数一致 | 同上 |
| locked 术语 | 译文中采用审定译法 | `quality.termViolations>0`，该块 `partial` |

`codeIntactRate` 必须为 1；`termViolationRate` 用于术语库巡检，不阻断整篇，但会把
违规块标 `partial`。

### 1.4 术语库

- `loadTerms(db)`：读全量术语，按 `TermSchema` 解析（缺省 `domain=general`、
  `status=machine`、`aliases=[]`、`doNotTranslate=false`）。
- `upsertTerms(db, terms)`：唯一键 `(termEn, domain)`；`machine → reviewed → locked`
  可升级，重复 upsert 幂等。

## 2. 运行验证落库（`services/runbook-worker/src/verify-store.ts`）

`persistVerification(db, { repoId, commitSha, grade, sandbox, result, steps, verifiedAt? })`
upsert `runbook_verifications`，唯一键 `(repoId, commitSha)`。

### 2.1 字段映射

| 入参 | 数据库列 | 说明 |
| --- | --- | --- |
| `repoId` | `repo_id` | 外键 → `repos.id` |
| `commitSha` | `commit_sha` | 与 repoId 组成唯一键 |
| `grade` | `grade` | `A/B/C/D` |
| `sandbox` | `sandbox` | `mock` / `e2b` / 其他字符串；缺省 null |
| `result` | `result` | 完成判定原文（如「HTTP 200 · 首页截图已存」） |
| `steps` | `steps` (jsonb) | 仅 `{ order, title, status, durationMs, output }` |
| `verifiedAt` | `verified_at` | 缺省当前时间；字符串按 ISO 解析 |

### 2.2 从 `verifyRunbook` 结果映射

`VerificationResult.steps` 的字段是 `{ order, command, exitCode, durationMs, passed }`，
与落库形状**不同**，由调用方显式映射（`src/index.ts` 头注释有完整示例）：

| VerificationResult | 落库 `steps` | 说明 |
| --- | --- | --- |
| `order` | `order` | 原样 |
| `command` | `title` | 命令即步骤名 |
| `passed ? "pass" : "fail"` | `status` | 显式映射；不把布尔写进 JSON |
| `durationMs` | `durationMs` | 原样 |
| `exitCode` | — | 不落库；需要时把沙箱输出原话写进 `output` |

`httpProbe` 可整理成 `result` 的原文（如 `HTTP 200`）；不要用 probe 结果反推评级。

### 2.3 步骤归一化纪律

- **不编造** `passed` / `exitCode` / `timeout` 字段；`steps` 只有上述五个键。
- `status` 是步骤结果字符串的**原文**（如 `"pass"`、`"skipped"`、
  `"npm ERR! code ELIFECYCLE"`），不映射成枚举。
- `order` 缺省用数组下标；`durationMs` 缺失/非法存 `null`（不写 0）；
  `output` 缺失存 `null`。
- 同一 `(repoId, commitSha)` 重复落库是**更新**，`verifiedAt` 以本次为准；换 commit 才新增证据行。

`src/index.ts` 只导出工厂与类型，头注释给出编排用法示例：生产由后台任务注入 E2B，
CI 默认不跑真实沙箱；本地测试用 mock Provider。

## 3. manifest-deps（`services/collector/src/handlers/manifest-deps.ts`）

### 3.1 数据流

1. 取默认分支（`GET /repos/{owner}/{repo}`），或使用 `payload.branch`。
2. `GET /repos/{owner}/{repo}/git/trees/{branch}?recursive=1` 拿 tree sha 与文件清单。
   - tree 不可用 → 退回 `GET /repos/{owner}/{repo}/commits/{branch}` 的 commit sha，
     只探测固定 manifest 路径；两者都失败 → `skipped`，`details.reason=tree_unavailable`。
3. 只请求存在的 manifest；`package.json` / `pyproject.toml` / `Cargo.toml` /
   `go.mod` / `requirements.txt`。pnpm workspace（`pnpm-workspace.yaml` 或
   `package.json.workspaces`）命中的子包 `package.json` 一并解析。
4. 解析结果事务内「按 repo 删除 + 重新插入」`repo_deps`，形成当前快照。

### 3.2 生态矩阵

| 生态 | 文件 | 来源字段 | kind |
| --- | --- | --- | --- |
| npm | `package.json` | `dependencies` | prod |
| npm | `package.json` | `devDependencies` | dev |
| npm | `package.json` | `optionalDependencies` | optional |
| npm | `package.json` | `peerDependencies` | optional |
| npm | workspace 子包 `package.json` | 同上 | 同上 |
| pypi | `pyproject.toml` | `[project] dependencies` | prod |
| pypi | `pyproject.toml` | `[project.optional-dependencies]` | optional |
| pypi | `pyproject.toml` | `[dependency-groups]` | dev |
| pypi | `requirements.txt` | 每行 requirement | prod |
| cargo | `Cargo.toml` | `[dependencies]` | prod |
| cargo | `Cargo.toml` | `[dev-dependencies]` / `[build-dependencies]` | dev |
| cargo | `Cargo.toml` | `optional = true` | optional |
| go | `go.mod` | `require` 块 / 单行 `require` | prod |

版本约束：保存 manifest 原文（如 `^1.3.0`、`>=2.31`、`v1.9.1`、`==2.31.0`）。
解析不出约束存 `null`，**不猜版本、不补默认范围**。

### 3.3 幂等键

- schema 中 `repo_deps` 的唯一索引是
  `(repo_id, ecosystem, name, dep_kind)`；**没有 tree_sha 列**。
- 因此实现为快照式幂等：事务内按 `repo_id` 删除旧行后重新插入。同一 tree 重复执行
  行集不变；不同 tree 会得到新快照（返回 `details.treeSha` 便于审计/对账）。
  「依赖被清空」也是有效快照：写入 0 行并清掉旧行（`details.status=empty`），
  不会让已删除的依赖一直在库里。
- 解析冲突（同一生态+包名+kind 出现不同 range）进入 `details.conflicts`，保留首次
  解析到的具体范围，不擅自合并出「新版本」。

### 3.4 失败语义

| 情况 | 行为 |
| --- | --- |
| 单个文件 404 | 记录 `details.missing`，继续解析其他文件 |
| 一个 manifest 都没读到 | `skipped`，`written=0`，旧行保留（无法区分「本来没有」与「源不可用」） |
| 读到了文件但全部解析失败（如非法 JSON） | `skipped`，`written=0`，旧行保留（不把解析失败当成依赖清空） |
| 依赖被清空（文件正常、解析 0 条） | 写空快照：删除旧行，`written=0`、`details.status=empty` |
| 部分解析成功、部分失败 | 写入已解析行，`details.status=partial` |
| tree/commit 都取不到 | `skipped`，`details.reason=tree_unavailable` |

## 4. 明确未实现 / 已知边界

- `requirements.txt` 的 extras **不展开**（`requests[security]` 记为 `requests`，
  不生成额外依赖）；直接 URL / `-e` / `-r` 选项行跳过。
- `pyproject.toml` 只覆盖 `[project]`、`[project.optional-dependencies]`、
  `[dependency-groups]` 与常见 Poetry 标量表；复杂 PEP 735 include-group、
  条件依赖不做递归展开。
- `Cargo.toml` 不处理 target-specific 依赖（`[target.'cfg(...)'.dependencies]`）；
  `workspace = true` 记为 range=null，不读取 workspace 根约束。
- `go.mod` 不区分 `// indirect`，全部按 prod 采集；`replace` / `exclude` 不解析。
- `repo_deps` 没有 tree_sha 列，tree sha 只出现在 `details.treeSha`；如需「按 tree
  精确对账」需先加列 + 迁移。
- 单个 manifest 超过 GitHub contents API 的 1MB 上限时（`encoding=none`）不解析，
  记入 `details.errors`；真实 manifest 远小于该上限。
- 沙箱验证不在 CI 跑真实 E2B；`runbook-worker` 只提供生成/验证/落库接口与测试用 mock。
