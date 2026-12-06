# ADR 0005: repeat decoration

Status: proposed, pending the operator's vocabulary decision. Scope: the `stack.repeat` field and the two repeat decorations. Supersedes the `times` field recorded in ADR 0003.

## Context

The first document model coupled a repeat brace to a numeric count. `repeat: { times }` drew both and rejected a count below 2. The corpus census and the note and repeat prototype measured four patterns the coupled field cannot express.

- A count label with no brace, 17 rows.
- A brace with no count, two rows.
- A count of 1, several rows.
- A prefix label such as `×2`, four labels in one row.

The coupled shape rejected the count of 1 at parse and silently drew the wrong brace or text for the other three. The prototype measured the separate shape clean on 8 of 8 pattern documents at zero diagnostics and zero verify codes, for 120 to 144 extra bytes and 9 extra whitespace tokens per document.

## Decision

`stack.repeat` is an object with an optional `brace: boolean` and an optional `label: RichText`. At least one is required. The brace is drawn only when `brace` is true. The label is drawn at the count position when present.

The label is not parsed. A count of 1 and a prefix are legal, and nothing checks that the label matches any number. That is the cost of covering the four patterns without adding a numeric field and a separate label field that could disagree.

## Consequences

- Every caller that wrote `{ times }` migrated in the same change. Examples, fixtures, tests, and the component fixture use `{ brace: true, label: [em('32'), ' ×'] }`.
- Rendered bytes for the two examples did not change, so both golden files stayed identical.
- The `repeat.invalid` message now means a repeat object with neither a brace nor a label.
- The operator may reject this shape and return to the coupled field. The branch is reversible before merge.

## Verification

`bun run check` exits 0 with 202 tests. `bun run consumer:check` exits 0. The prototype report is `.pstack/api-forks/note-repeat/REPORT.md`. The corpus patterns are in `docs/corpus/census.json` under `features.repeat`.
