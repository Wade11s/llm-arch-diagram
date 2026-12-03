import type { Metrics } from './model.ts';

export const DEFAULT_METRICS: Metrics = {
  canvas: { marginX: 96, marginY: 96, width: 1600, minHeight: 720 },
  columns: { main: 720, detail: 560, note: 240, side: 184 },
  node: {
    operationHeight: 66,
    ioHeight: 72,
    junctionSize: 36,
    detailHeader: 56,
    noteMinHeight: 64,
    badge: 40,
    badgePadding: 10,
    brace: 16,
    repeat: 56,
    ellipsis: 48,
  },
  gaps: { row: 40, stack: 32, detail: 56, note: 36, section: 96, badge: 8 },
  panel: { paddingX: 28, paddingY: 24, border: 3 },
  lanes: { residual: 36, detail: 32, note: 32 },
  type: {
    title: 64,
    titleLine: 84,
    node: 22,
    badge: 18,
    note: 22,
    small: 20,
    line: 30,
    strong: 700,
  },
};
