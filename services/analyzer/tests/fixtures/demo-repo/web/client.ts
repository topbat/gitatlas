// web 层：一条内部依赖链 + 一个外部依赖（react 不建内部边）
import { formatPrice } from './helpers/math';
import React from 'react';

export function priceTag(cents: number): string {
  return formatPrice(cents);
}
