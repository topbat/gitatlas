/**
 * 兼容出口：榜单的 DB 读写（computeBoard / loadBoardData / persistBoard …）
 * 已迁移到 workspace 包 `@gitatlas/rankings`，collector 与 API 共用同一实现。
 *
 * 保留本文件是为了让 `apps/api` 既有 import 与测试无需改动；
 * 新代码应直接从 `@gitatlas/rankings` 导入。
 */
export * from "@gitatlas/rankings";
