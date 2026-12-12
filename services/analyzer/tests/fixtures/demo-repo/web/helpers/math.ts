// 工具模块：无内部 import
export function formatPrice(cents: number): string {
  return (cents / 100).toFixed(2);
}
