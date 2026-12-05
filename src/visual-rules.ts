/**
 * Numbers that place and size the repeat decorations, measured on the
 * evidence corpus by `scripts/brace/` (see `scripts/brace/README.md`).
 */
export const COMPONENT_RULES = {
  badge: { slotPadding: 14 },
  detail: {
    dash: { neutral: [13, 10], accent: [13, 11] },
  },
  repeat: {
    countBottomOffset: 37,
    countRightPastCusp: 5.3,
  },
  brace: {
    width: 74.8,
    height: 102.3,
    fromPanelCorner: { left: 30.5, above: 74.8 },
  },
} as const;
