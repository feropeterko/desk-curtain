// SPDX-License-Identifier: GPL-2.0-or-later
// Turns Mutter's remote access handles into session start/stop events, and keeps remote
// access allowed while the real lock screen is up (GNOME Shell inhibits it when locked).
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

export class RemoteWatcher {
    constructor({onStarted, onStopped, log = () => {}}) {
        this._onStarted = onStarted;
        this._onStopped = onStopped;
        this._log = log;
        this._nextId = 1;
        this._group = null; // {id, handles: Set}
        this._pending = new Set();
        this._destroyed = false;
        this._uninhibited = false;
        this._rac = global.backend.get_remote_access_controller();
        this._handleId = this._rac.connect('new-handle', (_c, h) => this._onHandle(h));
        this._modeId = Main.sessionMode.connect('updated', () => this._syncInhibit());
        this._syncInhibit();
    }

    // Only a remote-desktop (RDP) handle starts a session. Screen-cast handles alone are the
    // Shell recorder or portal screen sharing (calls, browsers); the RDP session's own
    // screen-cast handle arrives first, so it is held as pending and joins the session.
    _onHandle(handle) {
        const kind = `${handle.constructor.name} ${handle}`;
        if (handle.is_recording)
            return;
        const isRemoteDesktop = /RemoteDesktopSessionHandle/.test(kind);
        if (!this._group && !isRemoteDesktop) {
            this._pending.add(handle);
            this._watchPending(handle);
            return;
        }
        if (!this._group) {
            this._group = {id: this._nextId++, handles: new Set()};
            this._log(`remote session ${this._group.id} started`);
            for (const h of [handle, ...this._pending]) {
                this._group.handles.add(h);
                this._watch(h, this._group);
            }
            this._pending.clear();
            this._onStarted(this._group.id);
            return;
        }
        this._group.handles.add(handle);
        this._watch(handle, this._group);
    }

    // Forget a pending handle that stops before any RDP session starts.
    _watchPending(handle) {
        const id = handle.connect('stopped', () => {
            handle.disconnect(id);
            this._pending.delete(handle);
        });
        handle._deskCurtainPendingId = id;
    }

    // The session ends when the last of its handles stops.
    _watch(handle, group) {
        if (handle._deskCurtainPendingId) {
            handle.disconnect(handle._deskCurtainPendingId);
            delete handle._deskCurtainPendingId;
        }
        const id = handle.connect('stopped', () => {
            handle.disconnect(id);
            group.handles.delete(handle);
            if (this._destroyed)
                return;
            if (group.handles.size === 0 && this._group === group) {
                this._group = null;
                this._log(`remote session ${group.id} stopped`);
                this._onStopped(group.id);
            }
        });
    }

    // Disconnects the client.
    stopSession(id) {
        const group = this._group;
        if (!group || group.id !== id) {
            // A rejected second connection joins the current group (Mutter gives no client
            // identity), so there is nothing separate to stop.
            return;
        }
        for (const h of [...group.handles]) {
            try {
                h.stop();
            } catch (e) {
                this._log(`stopping handle failed: ${e.message}`);
            }
        }
    }

    _syncInhibit() { // keep our uninhibit in step with the lock state
        const locked = Main.sessionMode.currentMode === 'unlock-dialog';
        if (locked && !this._uninhibited) {
            this._rac.uninhibit_remote_access();
            this._uninhibited = true;
            this._log('remote access allowed while locked');
        } else if (!locked) {
            // the Shell lifts its own inhibition on unlock; ours is balanced by that
            this._uninhibited = false;
        }
    }

    destroy() {
        this._destroyed = true;
        this._rac.disconnect(this._handleId);
        Main.sessionMode.disconnect(this._modeId);
        if (this._uninhibited) {
            this._rac.inhibit_remote_access();
            this._uninhibited = false;
        }
    }
}
