export const COMPONENT_RULES = {
  badge: { slotPadding: 14 },
  detail: {
    dash: { neutral: [13, 10], accent: [13, 11] },
  },
  repeat: { countBottomOffset: 37 },
  brace: { width: 36, height: 121, bottomOffset: 74, stroke: 7 },
} as const;

function rounded(value: number): number {
  return Math.round(value * 100) / 100;
}

export function bracePath(width: number, height: number): string {
  const x = (value: number): number => rounded((value / 35.66) * width);
  const y = (value: number): number => rounded((value / 121) * height);
  return [
    `M ${x(28.09)} ${y(0)}`,
    `C ${x(1.09)} ${y(8)} ${x(-0.91)} ${y(29)} ${x(20.09)} ${y(39)}`,
    `C ${x(42.09)} ${y(50)} ${x(41.09)} ${y(65)} ${x(15.09)} ${y(75)}`,
    `C ${x(-6.91)} ${y(85)} ${x(-5.91)} ${y(105)} ${x(25.09)} ${y(121)}`,
  ].join(' ');
}
