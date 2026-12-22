# Architecture

## Components

```
 RDP client ──► gnome-remote-desktop ──► Mutter: virtual monitor "Meta-0"
                                            │ remote access handles
                                            ▼
 ┌─────────────── GNOME Shell: desk-curtain extension ───────────────┐
 │ RemoteWatcher ─► StateMachine ─► FakeLock, WindowMover, Guards,   │
 │                                  RemoteCursor, primaryMonitor     │
 │                      InputRouter ─► FakeLock                      │
 └───────────────────────▲───────────────────────────────────────────┘
                         │ pipe (local keys, clicks, motion)
              desk-curtain-inputd (root) ◄── EVIOCGRAB ── local keyboard, mouse, touchpad
```

- **Extension** (user process, inside GNOME Shell): everything visible, and all decisions.
- **`desk-curtain-inputd`** (root, started on demand over D-Bus, exits when idle): takes input devices away from the
  compositor. An extension cannot do that itself, because Mutter delivers events to application windows before any JavaScript sees them.
- **`desk-curtain-helper`** (root through polkit): edits the two automatic login keys in GDM's `custom.conf`, nothing else.

## States

| State | Meaning |
|---|---|
| `LOCKED` | GNOME's real lock screen is up |
| `REMOTE` | an RDP session is active; the *fake lock* covers the physical monitors |
| `UNLOCKED` | normal local use |

**The invariant that matters most:** when a remote session ends for any reason other than the local password, the real lock
is engaged *before* anything else is restored. If locking fails, the fake lock and the input grab stay in place.
`lib/stateMachine.js` holds this logic without any GNOME Shell imports and is unit-tested.

### A session starts

1. `RemoteWatcher` sees a remote desktop handle from Mutter. Screen-cast handles alone (screen recorder, video calls) are ignored.
2. The fake lock covers the physical monitors. If the computer was locked, the real lock is lifted underneath.
3. Local input is grabbed; the guards mute the speakers and block suspend and idle lock.
4. Once the virtual monitor appears, window positions are remembered, the monitor becomes primary and the windows move there.

### A session ends

- **The client disconnects:** real lock, then the monitor layout, windows and settings are restored, then the cover goes away.
- **Local password:** the RDP session is stopped, everything is restored and the computer is unlocked.

## Local input

`desk-curtain-inputd` serves only `/usr/bin/gnome-shell` of the active session on seat0, checked through the caller's PID, executable
and logind session (`inputd/caller.py`). `Grab()` returns a pipe, so keystrokes never travel over the bus. The line protocol is
documented in `inputd/protocol.py`; `lib/protocol.js` decodes it. The grab ends when it is released, the caller leaves the
bus, nobody reads the pipe, the session becomes inactive or the service stops.

If the grab is lost, `InputRouter` retries with growing delays and finally ends the remote session, which locks the computer.

## Things learned the hard way

These explain code that may look odd:

- **The cover must not be reactive or take key focus.** Either would steal input from the remote user. The password entry
  is filled by the extension, which therefore draws the focus style and the caret itself.
- **Mutter blocks remote access while locked.** The extension lifts that, otherwise nobody could connect to a locked computer.
- **RDP clients show no pointer in extend mode.** `RemoteCursor` draws one with the technique of GNOME's magnifier. The real
  pointer is hidden, since it sits on a hardware plane above everything and its edge would show on a neighbouring physical
  monitor. Hiding it requires `inhibit_unfocus()`, or windows stop receiving the mouse.
- **(Un)inhibiting the cursor emits signals synchronously**, so state flags have to change before the call.
- **After a wrong password `AuthPrompt` stays in `VERIFICATION_IN_PROGRESS`** although it accepts another attempt.
- **Mutter reports two primary monitors** after a switch, and may run a monitor at a scale that its own validation rejects.
- **GNOME Shell 50 runs as a systemd user service**, outside any logind session, so `GetSessionByPID` does not find it.
- **GNOME calls `disable()` and `enable()` on running extensions** when it reorders them, for example while locking. That must not end a session.
- **Never call the Shell's own D-Bus services synchronously** from the extension: it deadlocks.
