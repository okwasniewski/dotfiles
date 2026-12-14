# Core CLI tools installed on every Mac (laptop and devboxes).
{ pkgs, ... }:

{
  environment.systemPackages = with pkgs; [
    ast-grep
    bat
    btop
    coreutils
    curl
    delta
    eza
    fd
    ffmpeg
    fzf
    gh
    git
    jq
    lazygit
    mosh
    neovim
    nodejs
    ripgrep
    starship
    stow
    stylua
    tree
    tree-sitter
    typescript
    uv
    yazi
    zoxide
  ];

  homebrew = {
    taps = [ "oven-sh/bun" ];
    brews = [
      "mole"
      "oven-sh/bun/bun"
      "pnpm"
    ];
    casks = [ "tailscale-app" ];
  };
}
