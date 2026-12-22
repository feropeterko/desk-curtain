# Changelog

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [1.1.0] - 2026-12-23

First public version.

### Added
- Extended (virtual) monitor for RDP sessions; windows, top bar and dock move there and back.
- Lock screen on the physical monitors during a session, with password entry through GDM.
- `desk-curtain-inputd`: exclusive grab of local keyboards, mice and touchpads.
- Pointer drawn on the remote monitor, where GNOME Remote Desktop does not show it in extend mode.
- Real lock on disconnect; local password ends the remote session.
- Muted speakers, suspend and lid protection during a session.
- Optional automatic login with an immediate lock.
- Preferences window, application menu entry and the `desk-curtain-ctl` command.
- Warning in the preferences window while the extension is off, with a button to turn it on.
- Translations into 11 languages; all others use English.
