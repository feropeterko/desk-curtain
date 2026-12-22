# Manual tests

Automated tests cannot cover a real RDP client, real input devices or PAM. Go through this list before a release.

**Start the failsafe timer first**, see [CONTRIBUTING.md](../CONTRIBUTING.md#live-tests-can-lock-you-out).

## Without a remote session

| Check | How | Expected |
|---|---|---|
| Settings round trip | `gjs -m tests/manual/grd_roundtrip.js` (after `make schemas`) | `applied: extend 3389`, then the original values, `saved= ""` |
| Service on the session bus | `python3 -I inputd/desk-curtain-inputd --session-bus`, then `python3 -I tests/manual/inputd_client.py --session-bus --seconds 2` | `grab started`, released after 2 s; killing the client also releases |
| Input grab | `sudo python3 -I inputd/desk-curtain-inputd --test-local 15` and type | nothing reaches GNOME; masked output; released after 15 s |
| Refused caller | `python3 -I tests/manual/inputd_client.py` with the package installed | `only gnome-shell may grab input` |

## Session

1. Connect: the windows, top bar and dock are on the client; the physical monitors show the lock screen.
2. The pointer is visible on the client. At the edge next to a physical monitor nothing shows through.
3. Local mouse: a pointer appears on the lock screen; a click brings up the password field with the background intact.
4. Type locally: only the password field reacts. Typing on the client keeps going to the applications.
5. A wrong password followed by the right one: the client is disconnected, the windows are back, the mouse works.
6. Disconnect the client, also by cutting its network: the real lock screen appears and no desktop flashes up.
7. The speakers are muted during the session; `systemd-inhibit --list` shows `sleep:handle-lid-switch`.

## Special cases

1. Connect while the computer is locked.
2. Close and open the lid during a session.
3. Press Escape, wait for the screen to blank, then type locally.
4. Alt+Tab on the client: nothing shows on the physical monitors.
5. Super+L on the client: after unlocking there the session continues and the physical monitors stay covered.
6. Windows on several workspaces and monitors return to their places.
7. Connect a second client.
8. Share the screen in a browser or record it without RDP: no lock screen appears.
9. Turn the extension off during a session: the real lock comes first.

## Settings

1. Every switch in the preferences window takes effect; a changed RDP password works on the client.
2. Automatic login asks for an administrator password, and cancelling puts the switch back.
3. With automatic login on, the computer logs in after a restart and locks at once.
