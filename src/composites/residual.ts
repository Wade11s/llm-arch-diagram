import type {
  Connection,
  Metrics,
  PortDecl,
  PortRef,
  Rect,
  ResolvedPort,
} from '../model.ts';
import { bottom, point, right } from '../geometry.ts';
import { portKey, portRef } from '../ports.ts';

export interface ResidualRecord {
  readonly id: string;
  readonly key: string;
  readonly path: string;
  readonly sum: Rect;
  readonly rect: Rect;
  readonly tail: PortRef;
  readonly panels: { readonly rect: Rect; readonly floor?: boolean }[];
  next?: PortRef;
}

export function residualTap(
  record: ResidualRecord,
  ports: ReadonlyMap<string, ResolvedPort>,
  axis: number,
  metrics: Metrics,
): { readonly declaration: PortDecl; readonly connection: Connection } {
  const innermost = record.panels[0];
  const outermost = record.panels.filter((panel) => panel.floor === true).at(-1);
  const laneX = innermost === undefined
    ? axis + metrics.stack.insetInner - metrics.lane.residual
    : right(innermost.rect) - metrics.lane.residual;
  const fromY = ports.get(portKey(record.tail))?.point.y ?? Number.NaN;
  let tapY = fromY;
  if (record.next !== undefined) {
    const nextY = ports.get(portKey(record.next))?.point.y ?? Number.NaN;
    const to = outermost === undefined ? nextY : Math.min(nextY, bottom(outermost.rect));
    tapY = Math.round((fromY + Math.max(fromY, to)) / 2);
  }
  const target = portRef(record.key, 'residual.in');
  const sumCy = ports.get(portKey(target))?.point.y ?? Number.NaN;
  const declaration: PortDecl = {
    ref: portRef(record.id, 'residual.out'),
    path: record.path,
    anchor: {
      kind: 'point',
      at: {
        x: record.sum.x + Math.floor(record.sum.width / 2) - record.rect.x,
        y: tapY - record.rect.y,
      },
    },
    direction: 'right',
    io: 'out',
    kinds: ['residual'],
  };
  return {
    declaration,
    connection: {
      from: declaration.ref,
      to: target,
      kind: 'residual',
      path: record.path,
      via: [point(laneX, tapY), point(laneX, sumCy)],
      shared: true,
    },
  };
}
