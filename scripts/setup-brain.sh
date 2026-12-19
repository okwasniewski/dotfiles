#!/usr/bin/env bash
# Idempotent per-Mac setup for ~/brain, qmd (--index brain), LaunchAgents, and Claude MCP.
set -euo pipefail

BRAIN_DIR="${BRAIN_DIR:-$HOME/brain}"
BRAIN_REPO="${BRAIN_REPO:-git@github.com:okwasniewski/brain.git}"
QMD_INDEX="${BRAIN_QMD_INDEX:-brain}"
QMD_PORT="${QMD_PORT:-8181}"
QMD_URL="http://localhost:${QMD_PORT}/mcp"

export PATH="$HOME/.local/bin:$HOME/.npm-global/bin:/run/current-system/sw/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"

step() { printf '\n==> %s\n' "$1"; }

step "Clone or update $BRAIN_DIR"
if [ -d "$BRAIN_DIR/.git" ]; then
  git -C "$BRAIN_DIR" pull --ff-only origin main || echo "Could not fast-forward $BRAIN_DIR, continuing."
else
  git clone "$BRAIN_REPO" "$BRAIN_DIR"
fi

step "Ensure @tobilu/qmd >= 2.9"
NODE_BIN="/run/current-system/sw/bin/node"
[ -x "$NODE_BIN" ] || NODE_BIN="$(command -v node)"

qmd_meets_min() {
  local bin="$1"
  [ -x "$bin" ] || return 1
  local ver
  ver="$("$bin" --version 2>/dev/null | grep -Eo '[0-9]+\.[0-9]+\.[0-9]+' | head -n 1 || true)"
  [ -n "$ver" ] || return 1
  "$NODE_BIN" -e '
    const [a, b] = process.argv[1].split(".").map(Number);
    process.exit(a > 2 || (a === 2 && b >= 9) ? 0 : 1);
  ' "$ver"
}

QMD_BIN="$HOME/.npm-global/bin/qmd"
if ! qmd_meets_min "$QMD_BIN"; then
  if command -v qmd >/dev/null 2>&1 && qmd_meets_min "$(command -v qmd)"; then
    QMD_BIN="$(command -v qmd)"
  else
    mkdir -p "$HOME/.npm-global"
    npm install -g --prefix "$HOME/.npm-global" @tobilu/qmd
    QMD_BIN="$HOME/.npm-global/bin/qmd"
  fi
fi
echo "using qmd: $QMD_BIN ($("$QMD_BIN" --version 2>/dev/null || true))"

step "Configure qmd collections and context (--index $QMD_INDEX)"
existing_cols="$("$QMD_BIN" --index "$QMD_INDEX" collection list 2>/dev/null || true)"
add_col() {
  local name="$1" dir="$2" desc="$3"
  mkdir -p "$dir"
  if ! printf '%s\n' "$existing_cols" | grep -Eq "(^|[[:space:]])${name}([[:space:]]|\(|:|$)"; then
    "$QMD_BIN" --index "$QMD_INDEX" collection add "$dir" --name "$name"
  fi
  "$QMD_BIN" --index "$QMD_INDEX" context add "qmd://${name}" "$desc" >/dev/null 2>&1 || true
}

add_col topics "$BRAIN_DIR/topics" "Canonical living research and domain pages (one page per topic, check review_after for freshness)"
add_col decisions "$BRAIN_DIR/decisions" "Immutable architectural and tooling decisions with rejected options and superseding links"
add_col inbox "$BRAIN_DIR/inbox" "Unreviewed recent captures from agent sessions pending triage into topics or decisions"

step "Update and embed qmd index"
"$QMD_BIN" --index "$QMD_INDEX" update
"$QMD_BIN" --index "$QMD_INDEX" embed

step "Install and start macOS LaunchAgents"
LAUNCH_DIR="$HOME/Library/LaunchAgents"
LOG_DIR="$HOME/Library/Logs"
mkdir -p "$LAUNCH_DIR" "$LOG_DIR"

QMD_SCRIPT="$("$NODE_BIN" -e 'const fs = require("fs"); console.log(fs.realpathSync(process.argv[1]));' "$QMD_BIN")"
QMD_PLIST="$LAUNCH_DIR/dev.oskar.qmd-brain.plist"
cat >"$QMD_PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple Computer//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>Label</key>
	<string>dev.oskar.qmd-brain</string>
	<key>ProgramArguments</key>
	<array>
		<string>${NODE_BIN}</string>
		<string>${QMD_SCRIPT}</string>
		<string>--index</string>
		<string>${QMD_INDEX}</string>
		<string>mcp</string>
		<string>--http</string>
		<string>--port</string>
		<string>${QMD_PORT}</string>
		<string>--host</string>
		<string>127.0.0.1</string>
	</array>
	<key>EnvironmentVariables</key>
	<dict>
		<key>PATH</key>
		<string>${HOME}/.npm-global/bin:/run/current-system/sw/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>
	</dict>
	<key>WorkingDirectory</key>
	<string>${BRAIN_DIR}</string>
	<key>RunAtLoad</key>
	<true/>
	<key>KeepAlive</key>
	<true/>
	<key>ThrottleInterval</key>
	<integer>10</integer>
	<key>ProcessType</key>
	<string>Background</string>
	<key>StandardOutPath</key>
	<string>${LOG_DIR}/qmd-brain.log</string>
	<key>StandardErrorPath</key>
	<string>${LOG_DIR}/qmd-brain.log</string>
</dict>
</plist>
EOF

SYNC_PLIST="$LAUNCH_DIR/dev.oskar.brain-sync.plist"
cat >"$SYNC_PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple Computer//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>Label</key>
	<string>dev.oskar.brain-sync</string>
	<key>ProgramArguments</key>
	<array>
		<string>${HOME}/.local/bin/brain</string>
		<string>sync</string>
		<string>--embed</string>
	</array>
	<key>EnvironmentVariables</key>
	<dict>
		<key>PATH</key>
		<string>${HOME}/.local/bin:${HOME}/.npm-global/bin:/run/current-system/sw/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>
	</dict>
	<key>WorkingDirectory</key>
	<string>${BRAIN_DIR}</string>
	<key>StartInterval</key>
	<integer>600</integer>
	<key>RunAtLoad</key>
	<true/>
	<key>ProcessType</key>
	<string>Background</string>
	<key>StandardOutPath</key>
	<string>${LOG_DIR}/brain-sync.log</string>
	<key>StandardErrorPath</key>
	<string>${LOG_DIR}/brain-sync.log</string>
</dict>
</plist>
EOF

UID_NUM="$(id -u)"
reload_agent() {
  local label="$1" plist="$2"
  launchctl bootout "gui/${UID_NUM}/${label}" 2>/dev/null || true
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    launchctl print "gui/${UID_NUM}/${label}" >/dev/null 2>&1 || break
    sleep 0.2
  done
  launchctl bootstrap "gui/${UID_NUM}" "$plist"
}
reload_agent dev.oskar.qmd-brain "$QMD_PLIST"
reload_agent dev.oskar.brain-sync "$SYNC_PLIST"

for _ in 1 2 3 4 5 6 7 8 9 10; do
  if curl -fsS "http://127.0.0.1:${QMD_PORT}/health" >/dev/null 2>&1; then
    break
  fi
  sleep 0.5
done
curl -fsS "http://127.0.0.1:${QMD_PORT}/health"
printf '\n'

step "Register Claude Code qmd MCP (if claude is installed)"
if command -v claude >/dev/null 2>&1; then
  if ! claude mcp get qmd >/dev/null 2>&1; then
    claude mcp add --scope user --transport http qmd "$QMD_URL"
  else
    echo "claude qmd MCP already registered"
  fi
fi

step "Verify brain status"
"$HOME/.local/bin/brain" status
