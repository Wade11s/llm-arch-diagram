#!/bin/sh
# Run a Python script in the repository's one environment.
#
# The environment lives outside the checkout, keyed only by the repository
# name, so every branch and worktree reuses it instead of building a second
# .venv. uv syncs it against uv.lock on use; LLM_ARCH_PY_VENV overrides the
# location. The script runs from the repository root, so relative arguments
# resolve there, not in the caller's directory.
set -eu

command -v uv >/dev/null 2>&1 || {
  echo "scripts/uv.sh: uv is not installed; see https://docs.astral.sh/uv/" >&2
  exit 127
}

root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
venv=${LLM_ARCH_PY_VENV:-${XDG_CACHE_HOME:-$HOME/.cache}/llm-arch-diagram/venv}

export UV_PROJECT_ENVIRONMENT=$venv
cd "$root"
exec uv run --project "$root" "$@"
