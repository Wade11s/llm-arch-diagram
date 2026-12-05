# llm-arch-diagram

A semantic document API for LLM architecture diagrams: `diagram()` in, one standalone HTML out. The [README](README.md) is the contract for authoring, the diagnostic codes, and every gate command. [docs/adr/](docs/adr/) records why the API has this shape; read ADR 0003 before changing the document model.

## Toolchain

This project uses bun, not npm. Install with `bun add`, run a script with `bun run`, run a package binary with `bunx`, and pack with `bun pm pack`. A command that needs npm is a bug in the change, not a reason to call npm.

## Done means the gates ran

A change is done when `bun run check && bun run consumer:check` both exit 0 on the final tree, and the reply shows that output. Typecheck is one gate of five.

`golden:check` compares `examples/out` with `examples/golden`. Golden files move only through `bun run golden:update`, and the resulting diff is explained line by line: the rename changed exactly one `data-spec` line per file. A golden diff without an explanation is a renderer change nobody intended.

## The corpus is outside this repository

`images/` and `reproduction/` are third-party reference diagrams owned by `../llm-arch-reproduction`. They are present here as symlinks or local copies, and `check` fails if git ever tracks them. The evidence scripts (`visual:parity`, `component:parity`, `evidence:contract`) take `--corpus <dir>` or `LLM_ARCH_CORPUS`.

Stage explicit paths. `.gitignore` keeps generated and external material out of `git status`, which keeps it out of sight: `git add -A` has committed `node_modules` and unrelated work in this repository before.

## Boundaries

- `src/` imports nothing outside the package, and `test/architecture.test.ts` fails when a file under `src/` names a non-relative specifier. `cli/` owns the filesystem.
- `spec: 'llm-arch-diagram/2'` sits in every saved document. Changing it breaks every caller; the parser answers `spec.unsupported` to anything else.
- `skills/draw-llm-architecture/references/` is generated from the JSDoc on `src/author.ts` by `bun run skill:build`. `skill:check` fails when they disagree and runs inside `typecheck`. Edit `src/author.ts`.
- Text widths come from `scripts/system-font-advances.json`, measured on macOS Chromium. `text-width:check` fails when `src/text-width.ts` disagrees with it; `bun run text-width` regenerates the table.
