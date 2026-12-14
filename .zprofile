# Login-shell PATH, environment, and secrets (read by launchd jobs and `zsh -lc`).
typeset -U path PATH

export LANG=en_US.UTF-8
export XDG_CONFIG_HOME="$HOME/.config"
export ANDROID_HOME="$HOME/Library/Android/sdk"
export ANDROID_USER_HOME="$HOME/.android"
export BUN_INSTALL="$HOME/.bun"
export PNPM_HOME="$HOME/Library/pnpm"

path=(
  "$HOME/.local/bin"
  "$HOME/.pi/agent/bin"
  "$HOME/.npm-global/bin"
  "$BUN_INSTALL/bin"
  "$PNPM_HOME"
  /opt/homebrew/opt/ruby@3.4/bin
  /opt/homebrew/bin
  $path
  "$ANDROID_HOME/platform-tools"
  "$ANDROID_HOME/emulator"
  "$ANDROID_HOME/cmdline-tools/latest/bin"
  "$HOME/.docker/bin"
)

if command -v zed >/dev/null 2>&1 && [ -z "$SSH_CONNECTION" ]; then
  export EDITOR="zed --wait"
  export REACT_EDITOR=zed
else
  export EDITOR=nvim
  export REACT_EDITOR=nvim
fi
export VISUAL="$EDITOR"

if command -v ccache >/dev/null 2>&1; then
  export CCACHE_DIR="$HOME/.cache/ccache"
  export CMAKE_C_COMPILER_LAUNCHER=ccache
  export CMAKE_CXX_COMPILER_LAUNCHER=ccache
fi

if [ -f "$HOME/.zsh_secrets" ]; then
  set -a
  . "$HOME/.zsh_secrets"
  set +a
fi
