{
  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixpkgs-unstable";
    nix-darwin.url = "github:nix-darwin/nix-darwin/master";
    nix-darwin.inputs.nixpkgs.follows = "nixpkgs";
    rex.url = "https://pkgs.superlogical.com/rex/nix/snapshot.tar.gz";
  };

  outputs =
    inputs@{
      self,
      nixpkgs,
      nix-darwin,
      ...
    }:
    let
      sharedModules = [
        ./modules/base.nix
        ./modules/defaults.nix
        ./modules/packages.nix
        ./modules/dev.nix
      ];

      mkDarwin =
        {
          user,
          machineName,
          extraModules,
        }:
        nix-darwin.lib.darwinSystem {
          system = "aarch64-darwin";
          specialArgs = {
            inherit
              inputs
              self
              user
              machineName
              ;
          };
          modules = sharedModules ++ extraModules;
        };

      # New runner = one entry here (key = flake suffix `devbox-<key>` and SSH/Tailscale name).
      # MacBook vs Mac mini power settings are auto-detected in modules/headless.nix.
      devboxes = {
        bigmac = { user = "bigmac"; machineName = "BigMac"; };
        devmac = { user = "okwasniewski"; machineName = "DevMac"; };
        devbook = { user = "okwasniewski"; machineName = "DevBook"; };
      };

      devboxConfigs = nixpkgs.lib.mapAttrs' (name: cfg: {
        name = "devbox-${name}";
        value = mkDarwin (cfg // { extraModules = [ ./modules/headless.nix ]; });
      }) devboxes;
    in
    {
      darwinConfigurations =
        {
          laptop = mkDarwin {
            user = "okwasniewski";
            machineName = "MacBook";
            extraModules = [ ./modules/desktop.nix ];
          };
          # Backwards-compat alias for existing ~/.zshrc.local on DevMac
          devbox-okwasniewski = devboxConfigs.devbox-devmac;
        }
        // devboxConfigs;
    };
}
