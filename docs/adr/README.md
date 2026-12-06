# ADRs

Copied from the evidence repository `llm-arch-reproduction` (`components/40-spec/adr/`) when the package moved here. Paths they name under `components/`, `united-astryx/`, `50-layer/`, `.pstack/`, `images/`, and `reproduction/` refer to that repository.

| ADR | Decision | Status |
|---|---|---|
| 0001 | One component layer for the 132 canvases; the measurements behind the role table, type sizes, radii, and strokes | accepted |
| 0002 | A package with a pure core and two ports; the app passes a `Tokens` value in | superseded by 0003 |
| 0003 | The semantic authoring API: document over builder and TSX, candidate scores, the verification contract | superseded by `llm-arch-diagram/2`; records the `/1` design |
| 0004 | Authoring freedom: the instrument, two cold authoring runs, the three-rung freedom ladder, the static verifier, and the measured style reference. A recommendation, not a decision | proposed |
| 0005 | Repeat decoration: separate the brace from the label; a rich-text label that is not parsed as a number | proposed |
