# Interactive shell config. PATH and secrets live in .zprofile.

# Skip human-only aliases and prompt in agent shells (fast startup, standard `ls`).
if [ -n "${DISABLE_ZOXIDE:-}${CLAUDECODE:-}${CLAUDE_AGENT_SDK_VERSION:-}${PI_CODING_AGENT:-}${CODEX_THREAD_ID:-}${T3CODE_THREAD_ID:-}" ]; then
  return
fi

alias ls="eza -a --no-user --no-time"
alias cat="bat"
alias lg="lazygit"
alias vim="nvim"
alias :q="exit"
alias nix-rebuild='sudo darwin-rebuild switch --flake "$HOME/.nix#${DARWIN_HOST:-laptop}"'

function y() {
  local tmp="$(mktemp -t "yazi-cwd.XXXXXX")" cwd
  yazi "$@" --cwd-file="$tmp"
  cwd="$(command cat -- "$tmp")"
  [ -n "$cwd" ] && [ "$cwd" != "$PWD" ] && builtin cd -- "$cwd"
  rm -f -- "$tmp"
}

set -o vi
HISTSIZE=5000
SAVEHIST=5000
HISTFILE=~/.zsh_history
setopt share_history hist_ignore_all_dups hist_ignore_space

zstyle ':completion:*' matcher-list 'm:{a-z}={A-Za-z}'
zstyle ':completion:*' list-colors "${(s.:.)LS_COLORS}"

command -v fzf >/dev/null 2>&1 && source <(fzf --zsh)
eval "$(zoxide init --cmd cd zsh)"
eval "$(starship init zsh)"

[ -s "$HOME/.bun/_bun" ] && source "$HOME/.bun/_bun"
[ -f "$HOME/.zshrc.local" ] && source "$HOME/.zshrc.local"
