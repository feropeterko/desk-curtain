// SPDX-License-Identifier: GPL-2.0-or-later
// Pure state machine for desk-curtain. No GNOME Shell imports: unit-tested with plain gjs.
//
// Effects are called in a fixed order. The invariant that matters most: when a remote
// session ends for any reason other than the local password, the real lock is engaged
// BEFORE anything else is restored, and the fake lock is only removed if locking worked.
// Effects must be idempotent (leaveRemote may be called twice after a failed lock).

// LOCKED: real lock screen up. REMOTE: RDP session, fake lock up. UNLOCKED: normal local use.
export const State = Object.freeze({
    LOCKED: 'locked',
    REMOTE: 'remote',
    UNLOCKED: 'unlocked',
});

export class StateMachine {
    constructor(effects, initial = State.LOCKED, log = () => {}) {
        this._fx = effects;
        this._state = initial;
        this._active = null;
        this._log = log;
    }

    get state() {
        return this._state;
    }

    get activeSession() {
        return this._active;
    }

    // Run one effect; a failing one must not keep the following ones from running.
    _run(name, ...args) {
        try {
            this._fx[name](...args);
            return true;
        } catch (e) {
            this._log(`effect ${name} failed: ${e}`);
            return false;
        }
    }

    // --- events ---
    onRemoteStarted(id) {
        if (this._state === State.REMOTE) {
            if (id !== this._active)
                this._run('stopRemoteSession', id);
            return;
        }
        const wasLocked = this._state === State.LOCKED;
        this._state = State.REMOTE;
        this._active = id;
        this._run('showFakeLock');
        if (wasLocked)
            this._run('unlockRealShield');
        this._run('enterRemote');
    }

    onRemoteStopped(id) {
        if (this._state !== State.REMOTE || id !== this._active)
            return;
        this._exitLocked();
    }

    onLocalPasswordOk() {
        if (this._state !== State.REMOTE)
            return;
        const id = this._active;
        this._active = null; // the 'stopped' signal of this session must be ignored
        if (id !== null)
            this._run('stopRemoteSession', id);
        this._run('leaveRemote');
        this._run('hideFakeLock');
        this._state = State.UNLOCKED;
    }

    onDisable() {
        if (this._state === State.REMOTE)
            this._exitLocked();
    }

    onLocked() {
        if (this._state !== State.REMOTE)
            this._state = State.LOCKED;
    }

    onUnlocked() {
        if (this._state !== State.REMOTE)
            this._state = State.UNLOCKED;
    }

    _exitLocked() {
        if (this._exiting)
            return; // re-entered from inside lockRealShield (extension disable/enable cascade)
        this._exiting = true;
        try {
            this._active = null;
            const locked = this._run('lockRealShield');
            if (locked) {
                this._run('leaveRemote');
                this._run('hideFakeLock');
                this._state = State.LOCKED;
            } else {
                // The real lock failed: stay REMOTE with no active session. The fake lock keeps
                // covering the screen and local input stays grabbed, so the local password
                // (onLocalPasswordOk) still works and nothing typed reaches the hidden apps.
                this._run('leaveRemote', 'keep-input');
            }
        } finally {
            this._exiting = false;
        }
    }
}
