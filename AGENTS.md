# llm-arch-diagram

A semantic document API for LLM architecture diagrams: `diagram()` in, one standalone HTML out. The [README](README.md) is the contract for authoring, the diagnostic codes, and the gates. [docs/adr/](docs/adr/) records the design history; read the README before changing the document model, and ADR 0003 for why the semantic API won.

## Toolchain

This project uses bun, not npm. Install with `bun add`, run a script with `bun run`, run a package binary with `bunx`, and pack with `bun pm pack`. A command that needs npm is a bug in the change, not a reason to call npm.

Python scripts run in one uv environment that every checkout shares:
`./scripts/uv.sh scripts/brace/measure.py ...`. The root `pyproject.toml` and
`uv.lock` own it, and the environment lives at `~/.cache/llm-arch-diagram/venv`,
outside the tree, so a branch or worktree reuses it instead of building a
`.venv`. `LLM_ARCH_PY_VENV` moves it. Never run `python3` on a script directly,
and never create a second environment. `bun run check` needs uv on `PATH`,
because `python:check` refuses a stale lock before it imports anything.

## Done means the gates ran

A change is done when `bun run check && bun run consumer:check` both exit 0 on the final tree, and the reply shows that output. Typecheck is one gate of nine.

`golden:check` compares `examples/out` with `examples/golden`. Golden files move only through `bun run golden:update`, and the resulting diff is explained line by line: the rename changed exactly one `data-spec` line per file. A golden diff without an explanation is a renderer change nobody intended.

## Pull requests

The body is `.github/pull_request_template.md`. A PR that changes `components/`
or moves pixels anywhere else ships a before/after image pair: same sample,
same command, same viewport, committed as
`docs/evidence/<topic>/<slug>-before-after.png` and named in the PR. A visual
change without the pair is not reviewable, whatever the diff says. Keep each
image under 100 KB; `docs/` ships in the package.

## The corpus is outside this repository

`images/` and `reproduction/` are third-party reference diagrams owned by `../llm-arch-reproduction`. They are present here as symlinks or local copies, and `check` fails if git ever tracks them. The evidence scripts (`visual:parity`, `component:parity`, `evidence:contract`) take `--corpus <dir>` or `LLM_ARCH_CORPUS`.

Stage explicit paths. `.gitignore` keeps generated and external material out of `git status`, which keeps it out of sight: `git add -A` has committed `node_modules` and unrelated work in this repository before.

## Model providers

`magpie` is the operator's local gateway, not a provider. A model id is
gateway-prefixed, so resolve the provider from the first segment of the model
id, such as `mistral-vibe`, `workbuddy`, or `zhipu`. `openrouter` model ids are the
exception: the provider is OpenRouter. Do not compare providers by the gateway
prefix, and do not claim two runs share a provider without resolving the ids.

## Boundaries

- `src/` imports nothing outside the package, and `test/architecture.test.ts` fails when a file under `src/` names a non-relative specifier. `cli/` owns the filesystem.
- `spec: 'llm-arch-diagram/2'` sits in every saved document. Changing it breaks every caller; the parser answers `spec.unsupported` to anything else.
- `skills/draw-llm-architecture/references/` is generated from the JSDoc on `src/author.ts` by `bun run skill:build`. `skill:check` fails when they disagree and runs inside `typecheck`. Edit `src/author.ts`.
- Text widths come from `scripts/system-font-advances.json`, measured on macOS Chromium. `text-width:check` fails when `src/text-width.ts` disagrees with it; `bun run text-width` regenerates the table.
