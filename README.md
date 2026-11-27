# StarShinGuard Releases

StarShinGuard is a device management utility for supported Android devices using the Scorpio Security plugin. This repository provides the Windows installer and user documentation.

## Download and setup

Download `StarShinGuard.Setup-1.0.9.exe` from the Releases section and run it on Windows. Connect your Android device over USB, enable USB debugging, and authorize the connected computer when prompted. The installer guides installation, updates, and removal. Updating preserves existing app data.

Initial device-owner setup can require a freshly reset device. Follow the installer prompts for the supported setup flow.

## Requirements

- Windows 10 or later
- Android SDK Platform Tools (ADB)
- A supported Android device connected by USB with debugging enabled and authorized
- Internet access during license activation

## Release 1.0.9

- Installer includes the StarShinGuard Android application.
- Install or update the app on a connected supported device.
- Update while preserving app data, or remove the app through the guided installer.
- Improved Android screen layout around the system status bar.
- Updated app terminology and simplified activation and main screens.

## Verify the installer

SHA-256:

```
9E5D5FFFD64A2F273B8554528CCFAD85F0155D0A4F9DA8BBDC64AC97CE80F89F
```

PowerShell verification:

```
Get-FileHash .\StarShinGuard.Setup-1.0.9.exe -Algorithm SHA256
```

## Support

For installation issues, open a GitHub issue with your Windows version, device model, and installer log. Do not post license codes or IMEI numbers publicly.

Public release materials cover supported usage and setup only.
