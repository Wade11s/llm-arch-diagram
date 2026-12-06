# Image oracle

`docs/corpus/image-oracle.json` measures the WebP alone: 132 rows, no scene
input. It is the second, independent oracle for the corpus.

```sh
bun run corpus:image                              # 132 rows, about 8 minutes
bun scripts/image-oracle-check.ts                 # agreement against the scene
./scripts/uv.sh scripts/image-oracle.py --corpus ../llm-arch-reproduction --samples llama-3-8b --debug
```

The extractor is deterministic: fixed thresholds, no seed, no model call, no
network. Two runs on three slugs produce identical bytes. `--debug` prints one line per slug and does not write.

## Detectors

| Feature | Detector | Confidence |
| --- | --- | --- |
| panels | Merge collinear ink strokes (dotted and dashed borders become runs), pair four sides into a rectangle, merge overlaps, drop a contained candidate with the same fill. Tier is containment. | high at 0.8 side coverage |
| boxes | Large holes in the ink mask, node-box proportions, light interior against a dark ring. Dark-filled boxes use flat fills with light glyphs. | high at border score 1.0 |
| repeat | Nested panel in the main column with a different fill from its parent; a brace is a thin curved mark with one interior turning point in the lower-left window. | high for a clean brace profile |
| operators | Hough circles, light interior, dark ring, glyph pixels inside 0.62 r; axis and diagonal scores pick plus or multiply. | high above 0.7 |
| badges | Flat 14-82px components with fill and light glyph pixels. The numeral is not read. | medium, shape only |
| notes | Ink components grouped into lines by vertical overlap and horizontal gap, excluding box, badge, circle and title regions. One item per visual line. | medium |
| wires | Long vertical ink runs spanning at least 1.6 row pitches, excluding borders and plus-bypass endpoints. | low, vertical only |
| axis | Densest 80px bin of box centre x left of 62% of the canvas. | high with 3+ boxes |

## Agreement with the scene oracle

`scripts/image-oracle-check.ts` scores the two oracles on the seven facts both
can see. The scene side uses `sceneOperators` and the scene elements, not a
second reading of the raw JSON.

| Feature | Image | Scene | Precision | Recall | F1 | Exact rows |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| panels | 433 | 534 | 97.9% | 79.4% | 87.7% | 64/132 |
| boxes | 2101 | 2638 | 99.3% | 79.1% | 88.0% | 25/132 |
| repeat | 143 | 257 | 92.3% | 51.4% | 66.0% | 56/132 |
| add operators | 328 | 302 | 90.2% | 98.0% | 94.0% | 112/132 |
| multiply operators | 147 | 131 | 84.4% | 94.7% | 89.2% | 111/132 |
| badges | 526 | 378 | 59.7% | 83.1% | 69.5% | 62/132 |
| notes | 4505 | 2761 | 53.1% | 86.6% | 65.8% | 0/132 |
| wires | 648 | 298 | 40.4% | 87.9% | 55.4% | 14/132 |

Mean F1 0.769. The main axis agrees within 40px on 127 of 132, median 1.6px.

The operator agreement is the strongest result in the run. It also found a real
scene bug: before this comparison, the scene classifier read SVG operators as
plain shapes, so `arcee-ai-trinity-large-400b`, `gpt-oss-20b` and
`qwen3-6-35b-a3b` had zero operators in the scene. The image showed 3, 3 and 2.
`sceneOperators` now pairs the circle with its glyph path or text, and the same
three rows agree. On operator existence the raster is the oracle of record.

## Tuning disclosure

The detector was tuned after reading the census summaries for eight slugs. The
census is a hypothesis, not the oracle. The scene rows for those slugs were read
only after the extractor ran, and the agreement table is the full 132, not the
eight. The tuning changed panel, operator, badge, brace, text and wire rules;
the list is in the run transcript.

## What the raster cannot see

- Badge numerals. Only the shape is counted; MoE arity is not measurable here.
- Any text. No OCR, so no labels, body kinds, or note text.
- Arrow direction. Wires are line geometry.
- Z-order and occlusion.
- Border style, font family and weight, accent versus repeat fill.
- Whether a long line is a cross-row connection or an internal route.
- A panel with no border and no contrasting fill; a box whose fill matches its
  panel and has no ring.

The class of visible false positives is equally short: a glyph in prose can
pass as an operator, a dense attention mask can pass as badges, and a tight note
pair can merge into one line.
