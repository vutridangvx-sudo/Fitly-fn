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

is_registered_worktree() {
  local repo_root="$1"
  local target_path="$2"
  local current_path=""

  while IFS= read -r line; do
    case "$line" in
      "worktree "*)
        current_path="${line#worktree }"
        ;;
      "")
        if [[ "$current_path" == "$target_path" ]]; then
          return 0
        fi
        current_path=""
        ;;
    esac
  done < <(git -C "$repo_root" worktree list --porcelain)

  [[ "$current_path" == "$target_path" ]]
}

find_branch_owner() {
  local repo_root="$1"
  local branch_name="$2"
  local target_ref="refs/heads/$branch_name"
  local current_path=""

  while IFS= read -r line; do
    case "$line" in
      "worktree "*)
        current_path="${line#worktree }"
        ;;
      "branch "*)
        if [[ "${line#branch }" == "$target_ref" ]]; then
          printf '%s\n' "$current_path"
          return 0
        fi
        ;;
    esac
  done < <(git -C "$repo_root" worktree list --porcelain)

  return 1
}

validate_existing_worktree() {
  local repo_root="$1"
  local worktree_path="$2"
  local expected_branch="$3"
  local actual_root=""
  local actual_branch=""

  actual_root="$(git -C "$worktree_path" rev-parse --show-toplevel 2>/dev/null || true)"
  actual_branch="$(git -C "$worktree_path" branch --show-current 2>/dev/null || true)"

  [[ "$actual_root" == "$worktree_path" ]] \
    || fail "Registered worktree is not usable: $worktree_path"
  [[ "$actual_branch" == "$expected_branch" ]] \
    || fail "Worktree $worktree_path is on branch '$actual_branch', expected '$expected_branch'"
  [[ "$(resolve_git_common_dir "$worktree_path")" == "$(resolve_git_common_dir "$repo_root")" ]] \
    || fail "Worktree $worktree_path is not linked to repository $repo_root"
}

ensure_worktree() {
  local repo_root="$1"
  local worktree_parent="$2"
  local profile_name="$3"
  local slug="$4"
  local branch_name="antigravity/$slug"
  local worktree_path="$worktree_parent/virtual-tryon-$slug"
  local branch_owner=""

  if is_registered_worktree "$repo_root" "$worktree_path"; then
    validate_existing_worktree "$repo_root" "$worktree_path" "$branch_name"
    say "[ok] $profile_name -> $worktree_path ($branch_name)"
    return 0
  fi

  if [[ -e "$worktree_path" ]]; then
    fail "Path already exists but is not a registered worktree: $worktree_path"
  fi

  branch_owner="$(find_branch_owner "$repo_root" "$branch_name" || true)"
  if [[ -n "$branch_owner" ]]; then
    fail "Branch '$branch_name' is already attached to another worktree: $branch_owner"
  fi

  if git -C "$repo_root" show-ref --verify --quiet "refs/heads/$branch_name"; then
    say "[create] $profile_name -> $worktree_path from existing branch $branch_name"
    git -C "$repo_root" worktree add "$worktree_path" "$branch_name"
  else
    say "[create] $profile_name -> $worktree_path from HEAD on new branch $branch_name"
    git -C "$repo_root" worktree add -b "$branch_name" "$worktree_path" HEAD
  fi
}

main() {
  local repo_root
  local worktree_parent
  local statuses=(
    "Opus:opus"
    "Sonnet:sonnet"
    "Gemini:gemini"
  )

  repo_root="$(resolve_repo_root "${1:-.}")"
  worktree_parent="$(dirname "$repo_root")"

  if ! git -C "$repo_root" diff --quiet || ! git -C "$repo_root" diff --cached --quiet; then
    say "[note] Uncommitted changes in $repo_root are not copied into new worktrees."
    say "[note] New worktrees are created from the current HEAD commit only."
  fi

  say "[repo] $repo_root"
  say "[parent] $worktree_parent"

  local item profile_name slug
  for item in "${statuses[@]}"; do
    profile_name="${item%%:*}"
    slug="${item##*:}"
    ensure_worktree "$repo_root" "$worktree_parent" "$profile_name" "$slug"
  done

  say "[done] Worktree bootstrap complete."
}

main "$@"
