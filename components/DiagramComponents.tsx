/**
 * The public semantic constructors as one Astryx component family.
 *
 * The package root owns the implementation; this module is the stable
 * `atlas-diagram/components/DiagramComponents` import an Astryx app and the
 * Astryx CLI read. It declares no React component and no DOM node.
 */

import {
  br,
  detail,
  diagram,
  em,
  junction,
  moe,
  note,
  operation,
  residual,
  row,
  stack,
  swiglu,
} from '../src/index.ts';

export {br, detail, diagram, em, junction, moe, note, operation, residual, row, stack, swiglu};

/** Every constructor under one name, for a single import. */
export const DiagramComponents = {
  br,
  detail,
  diagram,
  em,
  junction,
  moe,
  note,
  operation,
  residual,
  row,
  stack,
  swiglu,
};
