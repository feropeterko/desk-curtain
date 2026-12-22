# Desk Curtain

[![CI](https://github.com/feropeterko/desk-curtain/actions/workflows/ci.yml/badge.svg)](https://github.com/feropeterko/desk-curtain/actions/workflows/ci.yml)

**Work remotely in your running GNOME session while the physical screen stays locked.**

Desk Curtain is a privacy curtain for GNOME Remote Desktop. When you connect over RDP, for example with
Remote Desktop Connection on Windows, you get the session you left running, with all its windows. Anybody
standing at the computer sees only a lock screen.

![Left: the physical screen during a remote session. Right: the desktop the remote user works on.](docs/images/session.png)

*Left: the physical screen during a remote session. Right: the desktop that only the remote user sees.*

## What it does

- Moves your windows, top bar and dock to a virtual monitor that only the RDP client sees.
- Covers every physical monitor with a screen that looks like the GNOME lock screen and goes black after a while.
- Blocks the local keyboard, mouse and touchpad. All they can do is enter your password.
- Ends the remote session and gives the computer back when you type your password locally.
- Really locks the computer when the remote client disconnects.
- Mutes the speakers, prevents suspend and ignores the lid while you are connected.
- Optionally logs in after a restart and locks at once, so you can connect without visiting the computer.

## Requirements

- Ubuntu 26.04 with GNOME 50 on Wayland. The package refuses to install with other GNOME versions, because
  Desk Curtain relies on GNOME Shell internals.
- Any RDP client that supports Network Level Authentication. Tested with Remote Desktop Connection (mstsc) and Windows App.

## Installation

Download the `.deb` from the [Releases page](https://github.com/feropeterko/desk-curtain/releases), or [build it yourself](#building), then:

```bash
sudo apt install ./desk-curtain_*_all.deb
```

1. Log out and back in.
2. Open **Desk Curtain** from the application menu and press **Turn on**.
3. Set an RDP user name and password in the same window.
4. Connect to `<address of the computer>:3389`. The preferences window shows the address.

If a firewall is active, allow TCP port 3389 from your local network.

> [!WARNING]
> Do not expose port 3389 to the internet. Use a VPN for access from outside.

While the extension is off, RDP may still accept connections, but **nothing hides the screen**. The preferences window warns about it.

### What the package changes

- Turning the extension on switches GNOME Desktop Sharing to an extended (virtual) monitor with remote control, and turns
  off automatic suspend on AC power. Your original values come back when you turn it off.
- Closing the lid on AC power no longer suspends the computer, for all users, while the package is installed.
- Installing it turns off GNOME's system-wide *Remote Login*, which would open separate sessions instead of the running
  one. Removing the package does not turn it on again.

## Settings

Open **Desk Curtain** from the application menu, or run `gnome-extensions prefs desk-curtain@feropeterko.github.io`.
The window follows the language of the system. It is available in English, Arabic, Chinese
(simplified), Czech, French, German, Hindi, Indonesian, Japanese, Portuguese, Russian and Spanish; any other language
falls back to English. [Corrections and new translations are welcome](CONTRIBUTING.md#translations).

The same settings, except automatic login, are available from the command line:

```bash
desk-curtain-ctl status
desk-curtain-ctl set blank-timeout 120
desk-curtain-ctl set-credentials alice   # then type the password and press Enter
```

One setting exists only on the command line. GNOME Remote Desktop does not show a mouse pointer on an extended monitor, so
Desk Curtain draws one. If you ever see two pointers, turn ours off with `desk-curtain-ctl set draw-cursor false`.

## Security

Please read this before relying on Desk Curtain:

- It includes a **service that runs as root** and grabs input devices during a remote session. The service accepts requests
  only from the GNOME Shell of the active local session, and never logs keystrokes.
- The local password is checked by GDM/PAM, the same way as on the real lock screen.
- Anyone who knows the RDP password controls your session, so choose a strong one.
- It hides your screen from people nearby. It does not protect against someone who can open the computer, attach
  hardware or restart it.
- The code was **written with the help of an AI assistant** and has **not been independently audited**.

[SECURITY.md](SECURITY.md) explains how to report a vulnerability, and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) describes the design.

## Known limitations

- After a restart somebody has to log in locally once, unless automatic login is on. With automatic login the keyring
  stays locked, so store the Wi-Fi password for all users.
- Dead keys and compose sequences do not work in the local password field during a session, and Caps Lock turned on
  before the session is not taken into account.
- A keyboard plugged in during a session is blocked only after up to two seconds.
- A key held down while the session starts may keep repeating in the remote application.
- Half-tiled windows come back as ordinary windows.
- One remote client at a time.

## Uninstalling

Turn the extension off first, so that your original settings are restored, then:

```bash
sudo apt remove desk-curtain
```

## Building

```bash
git clone https://github.com/feropeterko/desk-curtain.git
cd desk-curtain
sudo apt install make gjs python3-gi python3-babel libxkbcommon0 gir1.2-secret-1 libglib2.0-bin
make test        # unit tests
make test-shell  # tests in an isolated headless GNOME Shell (needs GNOME Shell 50)
make deb         # package in build/
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for the layout of the code and how to test changes safely.

## License

Copyright (C) 2026 Desk Curtain contributors

Desk Curtain is free software, licensed under the [GNU General Public License](LICENSE), version 2 or (at your option)
any later version. It comes with no warranty. Parts are adapted from [GNOME Shell](https://gitlab.gnome.org/GNOME/gnome-shell),
which uses the same license.

Desk Curtain is not affiliated with or endorsed by the GNOME Project, Canonical or Microsoft.
