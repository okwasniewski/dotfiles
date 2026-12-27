# Headless runner layer (any Mac mini or repurposed MacBook): auto-detects laptop
# battery for lid-closed clamshell mode vs desktop auto-restart, enables SSH and
# Screen Sharing, installs Rex CLI + Chrome + T3 Code Nightly, keeps the t3 background
# service installed, and syncs dotfiles every 15 min.
{
  inputs,
  pkgs,
  ...
}:

{
  # Rex on the laptop reaches runners over SSH and needs `rex` on the remote PATH.
  environment.systemPackages = [
    inputs.rex.packages.${pkgs.stdenv.hostPlatform.system}.default
  ];

  homebrew.casks = [
    "google-chrome"
    "t3-code@nightly"
  ];

  power.sleep.computer = "never";
  power.sleep.display = 10;
  power.sleep.harddisk = "never";
  power.restartAfterFreeze = true;

  services.openssh.enable = true;

  # Pulls every 15 min with autostash, stows idempotently, syncs ~/skills, and prunes dangling links.
  launchd.user.agents.dotfiles-pull.serviceConfig = {
    Label = "dev.oskar.dotfiles-pull";
    ProgramArguments = [
      "/bin/zsh"
      "-lc"
      ''
        status=0
        git -C "$HOME/dotfiles" pull --ff-only --autostash || status=1
        "$HOME/dotfiles/scripts/sync-skills.sh" || status=1
        stow -d "$HOME/dotfiles" -t "$HOME" . || status=1
        find "$HOME" -maxdepth 1 -type l -lname '*dotfiles/*' ! -exec test -e {} \; -delete
        find "$HOME/.agents" "$HOME/.config" "$HOME/.claude" "$HOME/.codex" "$HOME/.pi/agent" "$HOME/.ssh" -maxdepth 3 -type l -lname '*dotfiles/*' ! -exec test -e {} \; -delete 2>/dev/null || true
        exit "$status"
      ''
    ];
    StartInterval = 900;
    RunAtLoad = true;
    StandardOutPath = "/tmp/dotfiles-pull.log";
    StandardErrorPath = "/tmp/dotfiles-pull.log";
  };

  # t3 owns its own LaunchAgent and updates, so this only installs what is missing.
  # Runs as the user in the GUI session; T3 Connect sign-in stays manual (`t3 up --headless`).
  launchd.user.agents.t3-service.serviceConfig = {
    Label = "dev.oskar.t3-service";
    ProgramArguments = [
      "/bin/zsh"
      "-lc"
      ''
        t3="$HOME/.local/bin/t3"
        if [ ! -x "$t3" ]; then
          curl -fsSL https://t3.codes/install.sh | T3CODE_CHANNEL=nightly sh || exit 1
        fi
        if [ "$("$t3" status --json | jq -r .service.installed)" != true ]; then
          "$t3" service install
        fi
      ''
    ];
    RunAtLoad = true;
    StandardOutPath = "/tmp/t3-service.log";
    StandardErrorPath = "/tmp/t3-service.log";
  };

  system.activationScripts.postActivation.text = ''
    pmset -a womp 1 tcpkeepalive 1
    if pmset -g batt | grep -q InternalBattery; then
      # Repurposed MacBook: stay awake with the lid closed and no monitor attached.
      pmset -a disablesleep 1 lowpowermode 0
    else
      # Desktop Mac (Mac mini / Studio): auto-restart after power loss.
      pmset -a disablesleep 0 autorestart 1
    fi
    /usr/bin/mdutil -a -i off >/dev/null 2>&1 || true
    launchctl enable system/com.apple.screensharing
    launchctl bootstrap system /System/Library/LaunchDaemons/com.apple.screensharing.plist 2>/dev/null || true
  '';
}
