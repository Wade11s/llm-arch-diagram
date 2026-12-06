# pstack todo: 132-image corpus census and semantic coverage
<!-- pstack:todo v1 -->
- [x] 01 read the poteto-mode Principles and select the leaf skills for this run (done 2026-12-06T10:39:55Z: Read the poteto-mode skill and the leaf skills for laziness, foundational thinking, sequencing, proof, numbers, delegation, and writing.)
- [x] 02 frame the falsifiable definition of done, quantified scope, blockers, and rigor (done 2026-12-06T10:39:55Z: Done is 132 zero-diagnostic zero-code mappings, representative parity at or above reference SSIM minus epsilon, five untouched holdouts, and both repository gates green.)
- [x] 03 design the atomic workflow and verification order before implementation (done 2026-12-06T10:40:24Z: Wrote docs/pstack/corpus-census/workflow.md with 12 atomic units and their checks.)
- [x] 04 inventory the 132-slug corpus and existing census, parity, verifyHtml, and scorecard tools (done 2026-12-06T11:05:26Z: 132 reference HTML files, 132 webp originals, magick, bun and uv are present; baseline gates are green.)
- [x] 05 implement scripts/corpus-census.ts and emit the structural feature matrix plus measured style data (done 2026-12-06T11:05:26Z: scripts/corpus-census.ts writes docs/corpus/census.json with 132 rows and measured style support.)
- [x] 06 implement the reference-HTML versus webp SSIM noise floor at 2000px width (done 2026-12-06T11:05:26Z: scripts/corpus-noise-floor.ts renders all 132 references and measures SSIM against the webp original at the reference canvas size.)
- [x] 07 compute greedy feature-covering representatives and reserve at least five holdout slugs (done 2026-12-06T11:05:26Z: Greedy cover selects 19 representatives; five holdout slugs are reserved outside that set.)
- [x] 08 write the 132-row failure ledger and a candidate component budget with rejected alternatives (done 2026-12-06T12:09:29Z: Ledger: 57 expressible, 74 syntax gaps, 1 layout gap; 7 proposals each with >=3 requesting slugs and rejected alternatives.)
- [x] 09 prototype each unresolved API fork and compare diagnostics, verifyHtml codes, and authoring cost (done 2026-12-06T12:09:29Z: Three prototype harnesses: residual plus (keep derived), detail body (open union recommended), note placement (keep hybrid), repeat decoration (separate brace and label).)
- [x] 10 implement only the selected semantic and layout changes needed by the ledger (done 2026-12-06T12:09:29Z: Landed the repeat decoration split only; detail body, side list, dashed panels, second column and note-beside stay behind the operator vocabulary decision.)
- [ ] 11 map all 132 slugs to semantic documents and require zero checkDiagram diagnostics and zero verifyHtml codes
- [ ] 12 run component and visual parity on representatives and compare current SSIM against the reference noise floor
- [ ] 13 run fresh-agent holdout authoring from read-only docs and original images, then compare feature sets
- [ ] 14 measure authoring token and minute cost before and after for each representative layer
- [ ] 15 run bun run check and bun run consumer:check on the final tree
- [ ] 16 write the coverage report, prototype recommendations, noise floors, holdout results, and open decisions
- [ ] 17 audit the decision trail and hand back verified results
