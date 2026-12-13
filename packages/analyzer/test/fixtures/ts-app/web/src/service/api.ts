import { order } from "./orders";

export function handle(): number {
  return order().sku.length;
}
