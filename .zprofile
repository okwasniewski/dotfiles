# The following lines were added by Docker Desktop to add commands to your PATH.
export PATH="$PATH:/Users/bigmac/.docker/bin"
# End of Docker Desktop section.

# Environment and PATH for every login shell, interactive or not.
#
# This must not live in .zshrc: `zsh -lc ...` is a login but non-interactive
# shell, so it never sources .zshrc. launchd agents run that way and get no
# inherited PATH at all, so anything they need has to be resolvable from here.
#
# Sourced after /etc/zprofile, so these prepends stay ahead of the nix paths.

# Homebrew
export PATH="/opt/homebrew/bin:$PATH"
export PATH="/opt/homebrew/opt/ruby@3.4/bin:$PATH"

# Android
export ANDROID_HOME="$HOME/Library/Android/sdk"
export ANDROID_USER_HOME="$HOME/.android"
export PATH="$PATH:$ANDROID_HOME/emulator"
export PATH="$PATH:$ANDROID_HOME/platform-tools"
export PATH="$PATH:$ANDROID_HOME/cmdline-tools/latest/bin"

# Bun
export BUN_INSTALL="$HOME/.bun"
export PATH="$BUN_INSTALL/bin:$PATH"

# pnpm
export PNPM_HOME="$HOME/Library/pnpm"
case ":$PATH:" in
*":$PNPM_HOME:"*) ;;
*) export PATH="$PNPM_HOME:$PATH" ;;
esac

export PATH="$HOME/.npm-global/bin:$PATH"
export PATH="$HOME/.local/bin:$PATH"
export PATH="$HOME/.pi/agent/bin:$PATH"
export PATH="$HOME/.grok/bin:$PATH"
export PATH="$PATH:$HOME/.docker/bin"
export PATH="$PATH:$HOME/.maestro/bin"

# Environment
export LANG=en_US.UTF-8
if command -v zed >/dev/null 2>&1 && [ -z "$SSH_CONNECTION" ]; then
  export EDITOR="zed --wait"
  export REACT_EDITOR=zed
else
  export EDITOR=nvim
  export REACT_EDITOR=nvim
fi
export VISUAL="$EDITOR"
export XDG_CONFIG_HOME="$HOME/.config"

# Secrets, exported here so non-interactive tools (agent panes, launchd jobs)
# can see them too.
if [ -f "$HOME/.zsh_secrets" ]; then
  set -a
  . "$HOME/.zsh_secrets"
  set +a
fi
