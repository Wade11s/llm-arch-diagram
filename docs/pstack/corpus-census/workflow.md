# Corpus census workflow

The run treats the 132 reference diagrams as one design space. It does not create 132 golden deliverables.

## Definition of done

The final tree must meet all of these predicates.

- Every slug has one semantic document with zero `checkDiagram` diagnostics and zero `verifyHtml` codes.
- Every representative has `SSIM(current, webp) >= SSIM(reference, webp) - epsilon`.
- At least five holdout slugs were authored without tuning access and retain the census feature set.
- `bun run check && bun run consumer:check` exits 0 on the final tree.
- The report separates reference HTML error from library output error.

## Scope and rigor

The work covers census extraction, noise-floor measurement, representative selection, the failure ledger, API prototypes, the smallest semantic changes, and the final evidence. It excludes 132 committed golden images and any CI decision. Rigor is high because public vocabulary and pixel gates are costly to reverse.

The main blocker is evidence quality. The reference HTML is a reconstruction, not the ground truth. Its SSIM against the WebP sets the tolerance for every later comparison.

## Units and checks

1. Inventory the corpus and existing tools. Check that both `images/` and `reproduction/` contain 132 slugs and that `magick`, Bun, and uv exist.
2. Build the census parser. Check that it emits 132 rows, preserves `repro-canvas`, and records the requested structural and style features.
3. Measure the noise floor. Check that every row has a finite SSIM value and a recorded render size.
4. Select representatives. Check that their union covers every census feature and that at least five holdouts remain outside the set.
5. Write the failure ledger. Check that all 132 rows have one class and that every proposed component has at least three requesting slugs.
6. Prototype API forks. Check that each variant reports diagnostics, `verifyHtml` codes, and authoring cost.
7. Implement selected changes. Check each change against its failing ledger rows before moving on.
8. Run full coverage. Check for zero diagnostics and zero codes across all 132 documents.
9. Run representative parity. Check the SSIM delta against the measured floor.
10. Run holdout authoring. Check feature equality without using pixel parity.
11. Measure authoring cost. Check that token and minute counts come from recorded runs.
12. Run repository gates and write the report. Check the final tree and preserve the command output.

## Decision boundaries

The operator retains these decisions.

- Whether library pixel fidelity may fall below the reference HTML reconstruction.
- The final public component vocabulary.
- The numeric budget for new component types.
- Whether the corpus coverage report belongs in CI.

## Delegation

No delegate runs in this session. The pstack role model file is absent, so the harness has no assigned model for a delegate. The work runs inline rather than silently using the parent model.
