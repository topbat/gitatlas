import { order } from "./service/orders";

export function open(): string {
  return order().sku;
}
