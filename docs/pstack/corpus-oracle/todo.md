# pstack todo: Prove the 132-reference corpus reproducible
<!-- pstack:todo v1 -->
- [x] 01 frame - done means: goal restated, baseline gates green, corpus counts confirmed (done 2026-12-06T18:31:14Z: baseline bun run check exit 0; 132 webp, 132 workbuddy HTML, 132 canvases 2000 wide)
- [x] 02 scene oracle - done means: docs/corpus/scene/<slug>.json for 132 slugs, deterministic rerun, schema documented (done 2026-12-06T18:31:14Z: docs/corpus/scene: 132 rows, 16671 elements, 8.3MB; rerun from raw is byte-identical)
- [ ] 03 image oracle - done means: pixel features for 132 webp, cross-oracle agreement reported
- [x] 04 fidelity harness - done means: 9 feature families P/R/F1 from scene, doc and image (done 2026-12-06T18:31:14Z: scripts/corpus-features.ts + scripts/corpus-fidelity.ts, nine families)
- [x] 05 baseline - done means: current 132 documents scored against both oracles (done 2026-12-06T18:31:14Z: baseline mean F1 0.70, 132/132 clean, 0 exact rows)
- [ ] 06 position prototypes - done means: 2-4 models measured on 132 rows, diagnostics, coverage, tokens, minutes
- [ ] 07 position recommendation - done means: memo names winner, rejected models and measurements
- [ ] 08 ablation - done means: P1-P9 marginal F1 and maintenance cost table
- [ ] 09 implement survivors - done means: chosen constructs land with spec bump/codemod and all consumers migrated
- [ ] 10 full validation - done means: 132 checkDiagram 0, verifyHtml 0, F1 reported
- [ ] 11 full parity - done means: 132 SSIM current and reference distributions
- [ ] 12 holdout - done means: 5 clean fresh-agent documents scored by feature F1
- [ ] 13 scorecard - done means: authoring tokens and minutes before/after per tier
- [ ] 14 gates - done means: bun run check and consumer:check exit 0 on the final tree
- [ ] 15 report - done means: evidence committed, decisions left to operator
