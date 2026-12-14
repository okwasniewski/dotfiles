# Shared developer toolchains: mobile (iOS, Android, React Native) and backend (Docker, Postgres, Stripe).
{ pkgs, ... }:

{
  environment.systemPackages = with pkgs; [
    # Mobile / native
    cmake
    ninja
    scrcpy
    watchman
    xcbeautify
    yarn
    # Backend
    lazydocker
  ];

  homebrew = {
    brews = [
      # Mobile
      "ccache"
      "cocoapods"
      "ruby@3.4"
      "xcode-build-server"
      # Backend
      "postgresql@16"
      "stripe-cli"
    ];
    casks = [
      # Mobile
      "android-platform-tools"
      "android-studio"
      "xcodes-app"
      "zulu@21"
      # Backend
      "docker-desktop"
    ];
  };
}
