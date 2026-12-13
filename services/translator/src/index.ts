/** translator：一键翻译管线（docs/I18N.md）。解析分块 → 占位保护 → 网关翻译 → 红线校验 → 合并。 */
export * from "./parse.js";
export * from "./pipeline.js";
export * from "./server.js";
export * from "./store.js";
export const TRANSLATOR_READY = true;
