import { handle } from "@/service/api";
import { sum } from "../lib/math";
import React from "react";

export function main(): number {
  return handle() + sum(1, 2) + String(React).length;
}
