# Security policy

Desk Curtain covers the screen, grabs input devices as root and handles a password prompt, so security reports are very welcome.

## Supported versions

Only the latest release receives fixes.

## Reporting a vulnerability

Please **do not open a public issue**. Use [**Report a vulnerability**](https://github.com/feropeterko/desk-curtain/security/advisories/new) on the *Security* tab
(GitHub private vulnerability reporting). Include the version, the GNOME Shell version and the steps to reproduce.
This is a volunteer project without guaranteed response times.

## What counts as a vulnerability

- Windows, notifications or pointer movement of a remote session visible on a physical monitor.
- Local input reaching applications during a remote session.
- A remote session ending without the computer being locked, other than by entering the correct password locally.
- Getting past the lock screen shown during a session without the password.
- A process other than the GNOME Shell of the active session receiving input from `desk-curtain-inputd`.
- Gaining privileges through `desk-curtain-inputd` or `desk-curtain-helper`.
- A password appearing in logs, process arguments or on the bus.

## Out of scope

- Attacks that need root, or code already running as the logged-in user.
- Physical attacks on the hardware, and restarting the computer.
- Weaknesses of GNOME Remote Desktop, GDM or the RDP protocol itself; please report those to their projects.
