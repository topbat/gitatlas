import { open } from "../db";
import { Item } from "./types";

export function order(): Item {
  open();
  return { sku: "A-1" };
}

export function handle(): number {
  return order().sku.length;
}
