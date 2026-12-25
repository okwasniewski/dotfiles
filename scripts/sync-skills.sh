#!/usr/bin/env bash
# Clones or updates ~/skills (okwasniewski/skills) and symlinks each skill into ~/.agents/skills.
# Idempotent and safe to run on laptops, runners, and first-time bootstrap.
set -euo pipefail

SKILLS_REPO="${SKILLS_REPO:-https://github.com/okwasniewski/skills.git}"
SKILLS_DIR="${SKILLS_DIR:-$HOME/skills}"
DOTFILES_DIR="${DOTFILES_DIR:-$HOME/dotfiles}"
TARGET_DIR="$HOME/.agents/skills"

git_cmd() {
  local url="$1"
  shift
  # Bypass global git config for HTTPS URLs so SSH rewrites do not need 1Password on headless/first runs.
  if [[ "$url" == https://* ]]; then
    GIT_CONFIG_GLOBAL=/dev/null git "$@"
  else
    git "$@"
  fi
}

if [ -d "$SKILLS_DIR/.git" ]; then
  remote_url="$(git -C "$SKILLS_DIR" remote get-url origin 2>/dev/null || echo "$SKILLS_REPO")"
  git_cmd "$remote_url" -C "$SKILLS_DIR" pull --ff-only --autostash
else
  git_cmd "$SKILLS_REPO" clone "$SKILLS_REPO" "$SKILLS_DIR"
fi

# Migrate legacy whole-directory ~/.agents or ~/.agents/skills symlinks so stow links entries individually.
migrated=0
if [ -L "$HOME/.agents" ] && [[ "$(readlink "$HOME/.agents")" == *dotfiles/.agents* ]]; then
  rm "$HOME/.agents"
  migrated=1
fi
if [ -L "$TARGET_DIR" ] && [[ "$(readlink "$TARGET_DIR")" == *dotfiles/* ]]; then
  rm "$TARGET_DIR"
  migrated=1
fi
mkdir -p "$TARGET_DIR"

# Move untracked third-party skills out of ~/dotfiles/.agents/skills into ~/.agents/skills so stow never conflicts.
if [ -d "$DOTFILES_DIR/.git" ] && [ -d "$DOTFILES_DIR/.agents/skills" ]; then
  while IFS= read -r rel; do
    [ -n "$rel" ] || continue
    rel="${rel#.agents/skills/}"
    name="${rel%%/*}"
    [ -n "$name" ] || continue
    src="$DOTFILES_DIR/.agents/skills/$name"
    dest="$TARGET_DIR/$name"
    if [ -e "$src" ] || [ -L "$src" ]; then
      if [ ! -e "$dest" ] && [ ! -L "$dest" ]; then
        mv "$src" "$dest"
        migrated=1
      fi
    fi
  done < <(git -C "$DOTFILES_DIR" ls-files --others --directory .agents/skills)
fi

if [ "$migrated" -eq 1 ] && [ -d "$DOTFILES_DIR" ] && command -v stow >/dev/null 2>&1; then
  stow -d "$DOTFILES_DIR" -t "$HOME" .
fi

shopt -s nullglob
for dir in "$SKILLS_DIR/skills"/*/; do
  [ -f "$dir/SKILL.md" ] || continue
  src="${dir%/}"
  name="$(basename "$src")"
  dest="$TARGET_DIR/$name"
  if [ -L "$dest" ]; then
    [ "$(readlink "$dest")" = "$src" ] && continue
    rm "$dest"
  elif [ -e "$dest" ]; then
    echo "sync-skills: skipping $dest (real file or directory exists)" >&2
    continue
  fi
  ln -s "$src" "$dest"
done

find "$TARGET_DIR" -maxdepth 1 -type l -lname "$SKILLS_DIR/skills/*" ! -exec test -e {} \; -delete

# Point ~/.claude/skills at $TARGET_DIR (absolute path works even if ~/.claude is a legacy symlink to dotfiles/.claude).
mkdir -p "$HOME/.claude"
claude_skills="$HOME/.claude/skills"
if [ -L "$claude_skills" ]; then
  if [ "$(readlink "$claude_skills")" != "$TARGET_DIR" ]; then
    rm "$claude_skills"
    ln -s "$TARGET_DIR" "$claude_skills"
  fi
elif [ ! -e "$claude_skills" ]; then
  ln -s "$TARGET_DIR" "$claude_skills"
fi
