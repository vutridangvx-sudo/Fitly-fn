#!/usr/bin/env bash

set -euo pipefail

SCRIPT_NAME="$(basename "$0")"

say() {
  printf '%s\n' "$*"
}

fail() {
  printf '%s: %s\n' "$SCRIPT_NAME" "$*" >&2
  exit 1
}

resolve_repo_root() {
  local input_path="${1:-.}"
  local repo_root

  repo_root="$(git -C "$input_path" rev-parse --show-toplevel 2>/dev/null)" \
    || fail "Path is not inside a git repository: $input_path"

  (
    cd "$repo_root"
    pwd -P
  )
}

resolve_git_common_dir() {
  local repo_root="$1"
  local common_dir

  common_dir="$(git -C "$repo_root" rev-parse --git-common-dir)"

  if [[ "$common_dir" = /* ]]; then
    (
      cd "$common_dir"
      pwd -P
    )
    return 0
  fi

  (
    cd "$repo_root/$common_dir"
    pwd -P
  )
}

find_antigravity_app() {
  if [[ -n "${ANTIGRAVITY_APP:-}" ]]; then
    [[ -d "$ANTIGRAVITY_APP" ]] || fail "ANTIGRAVITY_APP does not exist: $ANTIGRAVITY_APP"
    printf '%s\n' "$ANTIGRAVITY_APP"
    return 0
  fi

  local candidates=(
    "/Applications/Antigravity.app"
    "$HOME/Applications/Antigravity.app"
    "/Users/Shared/Previously Relocated Items 3/Security/Applications/Antigravity.app"
  )
  local candidate

  for candidate in "${candidates[@]}"; do
    if [[ -d "$candidate" ]]; then
      printf '%s\n' "$candidate"
      return 0
    fi
  done

  fail "Unable to find Antigravity.app. Set ANTIGRAVITY_APP=/path/to/Antigravity.app"
}

validate_worktree() {
  local repo_root="$1"
  local worktree_path="$2"
  local expected_branch="$3"
  local expected_ref="refs/heads/$expected_branch"
  local actual_root=""
  local actual_branch=""
  local registered_ref=""
  local current_path=""

  [[ -d "$worktree_path" ]] || fail "Missing worktree directory: $worktree_path. Run bootstrap-worktrees.sh first."

  actual_root="$(git -C "$worktree_path" rev-parse --show-toplevel 2>/dev/null || true)"
  actual_branch="$(git -C "$worktree_path" branch --show-current 2>/dev/null || true)"

  [[ "$actual_root" == "$worktree_path" ]] \
    || fail "Path is not a usable git worktree: $worktree_path"
  [[ "$actual_branch" == "$expected_branch" ]] \
    || fail "Worktree $worktree_path is on branch '$actual_branch', expected '$expected_branch'"
  [[ "$(resolve_git_common_dir "$worktree_path")" == "$(resolve_git_common_dir "$repo_root")" ]] \
    || fail "Worktree $worktree_path is not linked to repository $repo_root"

  while IFS= read -r line; do
    case "$line" in
      "worktree "*)
        current_path="${line#worktree }"
        ;;
      "branch "*)
        if [[ "$current_path" == "$worktree_path" ]]; then
          registered_ref="${line#branch }"
          break
        fi
        ;;
    esac
  done < <(git -C "$repo_root" worktree list --porcelain)

  [[ "$registered_ref" == "$expected_ref" ]] \
    || fail "Worktree $worktree_path is not registered as $expected_ref in $repo_root"
}

launch_window() {
  local app_path="$1"
  local profile_name="$2"
  local worktree_path="$3"

  if [[ "${DRY_RUN:-0}" == "1" ]]; then
    say "[dry-run] open -na \"$app_path\" --args --new-window --profile \"$profile_name\" \"$worktree_path\""
    return 0
  fi

  open -na "$app_path" --args --new-window --profile "$profile_name" "$worktree_path"
}

main() {
  local repo_root
  local worktree_parent
  local app_path
  local requested_slug="${WORKER_SLUG:-}"
  local items=(
    "Opus:opus"
    "Sonnet:sonnet"
    "Gemini:gemini"
  )
  local item profile_name slug branch_name worktree_path

  command -v open >/dev/null 2>&1 || fail "This launcher requires macOS 'open'"

  repo_root="$(resolve_repo_root "${1:-.}")"
  worktree_parent="$(dirname "$repo_root")"
  app_path="$(find_antigravity_app)"

  if [[ -n "$requested_slug" ]]; then
    case "$requested_slug" in
      opus|sonnet|gemini)
        ;;
      *)
        fail "WORKER_SLUG must be one of: opus, sonnet, gemini"
        ;;
    esac
  fi

  for item in "${items[@]}"; do
    profile_name="${item%%:*}"
    slug="${item##*:}"
    if [[ -n "$requested_slug" && "$slug" != "$requested_slug" ]]; then
      continue
    fi
    branch_name="antigravity/$slug"
    worktree_path="$worktree_parent/virtual-tryon-$slug"
    validate_worktree "$repo_root" "$worktree_path" "$branch_name"
  done

  say "[app] $app_path"
  say "[repo] $repo_root"

  for item in "${items[@]}"; do
    profile_name="${item%%:*}"
    slug="${item##*:}"
    if [[ -n "$requested_slug" && "$slug" != "$requested_slug" ]]; then
      continue
    fi
    worktree_path="$worktree_parent/virtual-tryon-$slug"
    say "[open] $profile_name -> $worktree_path"
    launch_window "$app_path" "$profile_name" "$worktree_path"
  done

  if [[ "${DRY_RUN:-0}" == "1" ]]; then
    say "[done] Dry run complete."
  else
    say "[done] Antigravity launch requests submitted."
  fi
}

main "$@"
