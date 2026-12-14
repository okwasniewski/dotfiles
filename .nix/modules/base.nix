# System foundation shared by every Mac: Nix daemon + GC, Homebrew, zsh, Touch ID sudo.
{
  inputs,
  self,
  lib,
  user,
  machineName,
  ...
}:

{
  system.primaryUser = user;
  system.configurationRevision = self.rev or self.dirtyRev or null;
  system.stateVersion = 6;
  nixpkgs.hostPlatform = "aarch64-darwin";

  # Shown in Finder, T3 Code and AirDrop; lowercase form is the network and Tailscale name.
  networking = {
    computerName = machineName;
    hostName = lib.toLower machineName;
    localHostName = lib.toLower machineName;
  };

  nix = {
    settings.experimental-features = [
      "nix-command"
      "flakes"
    ];
    nixPath = [ "nixpkgs=${inputs.nixpkgs}" ];
    optimise.automatic = true;
    gc = {
      automatic = true;
      interval = {
        Weekday = 0;
        Hour = 3;
        Minute = 0;
      };
      options = "--delete-older-than 14d";
    };
  };

  homebrew = {
    enable = true;
    onActivation = {
      autoUpdate = true;
      cleanup = "zap";
    };
  };

  programs.zsh = {
    enable = true;
    enableCompletion = true;
    enableBashCompletion = true;
  };

  security.pam.services.sudo_local = {
    touchIdAuth = true;
    reattach = true;
  };

  system.activationScripts.postActivation.text = ''
    # Activate system settings without logout
    /System/Library/PrivateFrameworks/SystemAdministration.framework/Resources/activateSettings -u
    # Disable Spotlight indexing on root volume (saves I/O on builds and worktrees; external drives untouched).
    /usr/bin/mdutil -i off / >/dev/null 2>&1 || true
  '';
}
