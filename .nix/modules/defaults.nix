# Shared macOS defaults (Dock, Finder, keyboard, WindowManager).
{ ... }:

{
  system.defaults = {
    dock = {
      tilesize = 35;
      magnification = true;
      largesize = 60;
      show-process-indicators = true;
      show-recents = false;
      mru-spaces = false;
      autohide = true;
    };

    finder = {
      AppleShowAllExtensions = true;
      FXEnableExtensionChangeWarning = false;
      FXPreferredViewStyle = "Nlsv";
      ShowPathbar = true;
      FXDefaultSearchScope = "SCcf";
      FXRemoveOldTrashItems = true;
    };

    screencapture.location = "~/Downloads";

    NSGlobalDomain = {
      AppleScrollerPagingBehavior = true;
      NSTableViewDefaultSizeMode = 2;
      KeyRepeat = 2;
      InitialKeyRepeat = 15;
      ApplePressAndHoldEnabled = false;
      NSAutomaticDashSubstitutionEnabled = false;
      AppleIconAppearanceTheme = "ClearDark";
      AppleInterfaceStyleSwitchesAutomatically = true;
      AppleShowAllFiles = true;
    };

    WindowManager.EnableStandardClickToShowDesktop = false;
  };
}
