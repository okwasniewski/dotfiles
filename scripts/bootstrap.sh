#!/usr/bin/env bash
# Bootstrap a fresh or repurposed Mac from ~/dotfiles (idempotent, safe to re-run):
#   bootstrap.sh laptop
#   bootstrap.sh devbox <name>   # key from `devboxes` in .nix/flake.nix (bigmac, devmac, devbook)
set -uo pipefail

ROLE="${1:-}"
DEVBOX_NAME="${2:-}"
DOTFILES="$HOME/dotfiles"
ME="$(whoami)"

case "$ROLE" in
laptop)
  [ "$#" -eq 1 ] || { echo "usage: bootstrap.sh laptop" >&2; exit 1; }
  FLAKE_HOST="laptop"
  ;;
devbox)
  [ "$#" -eq 2 ] && [ -n "$DEVBOX_NAME" ] || {
    echo "usage: bootstrap.sh devbox <name>  (e.g. bigmac, devmac, devbook)" >&2
    exit 1
  }
  FLAKE_HOST="devbox-$DEVBOX_NAME"
  ;;
*)
  echo "usage: bootstrap.sh laptop | bootstrap.sh devbox <name>" >&2
  exit 1
  ;;
esac

step() { printf '\n\033[1m==> %s\033[0m\n' "$1"; }

step "Xcode Command Line Tools"
if ! xcode-select -p >/dev/null 2>&1; then
  xcode-select --install
  echo "Finish the Command Line Tools install, then re-run."
  exit 1
fi

step "Clone or update dotfiles"
if [ -d "$DOTFILES/.git" ]; then
  # Bypass global git config (rewrites https to ssh, which needs 1Password on first run).
  GIT_CONFIG_GLOBAL=/dev/null git -C "$DOTFILES" pull --ff-only || echo "Could not pull $DOTFILES, continuing locally."
else
  git clone https://github.com/okwasniewski/dotfiles.git "$DOTFILES"
fi

# Re-exec from the clone when piped through curl so interactive prompts work.
[ -t 0 ] || exec bash "$DOTFILES/scripts/bootstrap.sh" "$@" </dev/tty

step "sudo"
sudo -v || exit 1
(while kill -0 $$ 2>/dev/null; do sudo -n true 2>/dev/null; sleep 50; done) &

step "Lix & Homebrew"
if [ ! -e /nix/var/nix/profiles/default/bin/nix ]; then
  curl -sSf -L https://install.lix.systems/lix | sh -s -- install --no-confirm
fi
set +u
# shellcheck disable=SC1091
. /nix/var/nix/profiles/default/etc/profile.d/nix-daemon.sh
set -u
[ -x /opt/homebrew/bin/brew ] || /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"

step "Check flake host & macOS user"
hosts_json=$(nix eval --json "$DOTFILES/.nix#darwinConfigurations" --apply builtins.attrNames) || exit 1
if ! printf '%s' "$hosts_json" | grep -Fq "\"$FLAKE_HOST\""; then
  echo "Unknown host '$FLAKE_HOST'. Configured hosts: $hosts_json" >&2
  exit 1
fi
want_user=$(nix eval --raw "$DOTFILES/.nix#darwinConfigurations.$FLAKE_HOST.config.system.primaryUser") || exit 1
if [ "$want_user" != "$ME" ]; then
  echo "Flake host '$FLAKE_HOST' expects user '$want_user', got '$ME'. Check devboxes in .nix/flake.nix." >&2
  exit 1
fi

step "Machine-local directories & runner overrides"
# Pre-create real dirs so stow links individual files instead of the whole directory.
mkdir -p "$HOME/.ssh" "$HOME/.config" "$HOME/.claude" "$HOME/.pi/agent" "$HOME/.codex" "$HOME/.local/bin"
if [ -L "$HOME/.agents" ] && [[ "$(readlink "$HOME/.agents")" == *dotfiles/.agents* ]]; then
  rm "$HOME/.agents"
fi
if [ -L "$HOME/.agents/skills" ] && [[ "$(readlink "$HOME/.agents/skills")" == *dotfiles/* ]]; then
  rm "$HOME/.agents/skills"
fi
mkdir -p "$HOME/.agents/skills"
chmod 700 "$HOME/.ssh"
ssh-keygen -F github.com >/dev/null 2>&1 || ssh-keyscan -t ed25519 github.com >>"$HOME/.ssh/known_hosts" 2>/dev/null

if [ "$ROLE" = devbox ]; then
  touch "$HOME/.zshrc.local"
  grep -v '^export DARWIN_HOST=' "$HOME/.zshrc.local" >"$HOME/.zshrc.local.tmp"
  echo "export DARWIN_HOST=$FLAKE_HOST" >>"$HOME/.zshrc.local.tmp"
  mv "$HOME/.zshrc.local.tmp" "$HOME/.zshrc.local"
  [ -f "$HOME/.ssh/local_config" ] || printf 'Host *\n  IdentityAgent none\n' >"$HOME/.ssh/local_config"
  [ -f "$DOTFILES/.config/git/local" ] || printf '[core]\n\tpager = cat\n[commit]\n\tgpgsign = false\n' >"$DOTFILES/.config/git/local"
  if [ ! -f "$HOME/.ssh/id_ed25519" ]; then
    ssh-keygen -t ed25519 -N "" -f "$HOME/.ssh/id_ed25519" -C "$ME@$(hostname -s)"
    echo "ADD THIS KEY TO GITHUB (https://github.com/settings/keys):"
    cat "$HOME/.ssh/id_ed25519.pub"
  fi
fi

step "nix-darwin ($FLAKE_HOST)"
if [ ! -e /run/current-system ]; then
  for f in /etc/zshrc /etc/zprofile /etc/bashrc; do
    [ -f "$f" ] && [ ! -L "$f" ] && sudo mv "$f" "$f.before-nix-darwin"
  done
  if [ "$ROLE" = laptop ]; then
    open -a "App Store"
    read -r -p "Sign in to the App Store, then press Enter to continue. " _
  fi
fi
rebuild_ok=1
nix build "$DOTFILES/.nix#darwinConfigurations.$FLAKE_HOST.system" -o "$DOTFILES/result" &&
  sudo "$DOTFILES/result/sw/bin/darwin-rebuild" switch --flake "$DOTFILES/.nix#$FLAKE_HOST" || rebuild_ok=0
export PATH="/run/current-system/sw/bin:$DOTFILES/result/sw/bin:/opt/homebrew/bin:$HOME/.local/bin:$PATH"

step "Stow dotfiles & sync skills"
"$DOTFILES/scripts/sync-skills.sh" || echo "Could not sync $HOME/skills, continuing locally."
stow -d "$DOTFILES" -t "$HOME" . || exit 1
[ "$(readlink "$HOME/CLAUDE.md" 2>/dev/null)" = "AGENTS.md" ] && rm -f "$HOME/CLAUDE.md"
find "$HOME" -maxdepth 1 -type l -lname '*dotfiles/*' ! -exec test -e {} \; -delete
find "$HOME/.agents" "$HOME/.config" "$HOME/.claude" "$HOME/.codex" "$HOME/.pi/agent" "$HOME/.ssh" -maxdepth 3 -type l -lname '*dotfiles/*' ! -exec test -e {} \; -delete 2>/dev/null || true
chmod 600 "$DOTFILES/.ssh/config"

step "Agent CLIs & Claude MCP"
[ "$(npm config get prefix)" = "$HOME/.npm-global" ] || npm config set prefix "$HOME/.npm-global"
for pkg in @openai/codex unbox-ai; do
  npm ls -g "$pkg" >/dev/null 2>&1 || npm install -g "$pkg"
done
mkdir -p "$HOME/.local/bin"
command -v claude >/dev/null 2>&1 || curl -fsSL https://claude.ai/install.sh | bash
if command -v claude >/dev/null 2>&1 && [ -f "$DOTFILES/.agents/mcp.json" ]; then
  while IFS=$'\t' read -r name url; do
    claude mcp get "$name" >/dev/null 2>&1 ||
      claude mcp add --scope user --transport http "$name" "$url"
  done < <(node -e 'for (const [k, v] of Object.entries(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")))) console.log(`${k}\t${v.url}`);' "$DOTFILES/.agents/mcp.json")
fi

if [ "$ROLE" = devbox ]; then
  step "Unattended boot (FileVault off + auto-login)"
  if fdesetup isactive >/dev/null 2>&1; then
    sudo fdesetup disable
    echo "Decryption runs in the background. Re-run once 'fdesetup status' says Off to enable auto-login."
  elif ! defaults read /Library/Preferences/com.apple.loginwindow autoLoginUser >/dev/null 2>&1; then
    sudo sysadminctl -autologin set -userName "$ME" -password -
  fi
fi

[ "$rebuild_ok" = 0 ] && printf '\n\033[1;31mdarwin-rebuild failed. Fix the error above and re-run.\033[0m\n'

step "Manual steps left"
echo "- Tailscale: sign in, enable \"Run on login\""
echo "- Xcode via Xcodes.app, Android SDK via Android Studio"
if [ "$ROLE" = laptop ]; then
  cat <<'TODO'
- 1Password: sign in, enable Developer > SSH agent
- Secrets: restore ~/dotfiles/.zsh_secrets from 1Password, then `exec zsh`
- Raycast: import settings + enable Hyper Key (Caps Lock -> Hyper / Escape)
- Non-cask apps: Attio, Circleback, Oneleet, ZenNotes, Astro
- Extra CLIs: yc, terminal-browser, pi
TODO
else
  cat <<'TODO'
- Add printed SSH key to GitHub if new
- T3 Code: `t3 up --headless` to sign in to T3 Connect (the background service installs itself)
- Reboot once FileVault is off and auto-login is set, confirm SSH + T3 Connect return
- If MacBook: enable Optimized Battery Charging in System Settings > Battery
TODO
fi
[ "$rebuild_ok" = 1 ]
