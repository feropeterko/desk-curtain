// SPDX-License-Identifier: GPL-2.0-or-later
// The whole extension through several sessions. Stubbed: real lock screen, input grab, guards
// (they would act on the machine running the test).
import Gio from 'gi://Gio';
import {sleep, check, fakePhysical, pointer} from './util.js';

class MetaRemoteDesktopSessionHandle {
    constructor() { this._cb = new Map(); this._n = 1; this.is_recording = false; }
    connect(_s, cb) { this._cb.set(this._n, cb); return this._n++; }
    disconnect(id) { this._cb.delete(id); }
    stop() { [...this._cb.values()].forEach(cb => cb()); }
}

export async function run(lib) {
    fakePhysical();
    const Main = await import('resource:///org/gnome/shell/ui/main.js');
    const calls = [];
    const {InputRouter} = await import(`${lib}/inputRouter.js`);
    InputRouter.prototype.start = async () => { calls.push('grab'); };
    InputRouter.prototype.stop = async () => { calls.push('release'); };
    const {Guards} = await import(`${lib}/guards.js`);
    Guards.prototype.start = Guards.prototype.stop = async () => {};
    let locked = false;
    const setLocked = v => { if (locked !== v) { locked = v; Main.screenShield.emit('locked-changed'); } };
    Object.defineProperty(Main.screenShield, 'locked', {get: () => locked});
    Main.screenShield.lock = () => { calls.push('lock'); setLocked(true); };
    Main.screenShield.deactivate = () => { calls.push('unlock'); setLocked(false); };

    const dir = Gio.File.new_for_uri(lib).get_parent();
    const {default: Ext} = await import(`${dir.get_uri()}/extension.js`);
    const ext = new Ext({uuid: 'desk-curtain@feropeterko.github.io', 'settings-schema': 'org.gnome.shell.extensions.desk-curtain',
        dir, path: dir.get_path()});
    ext.enable();
    const never = () => new Promise(() => {});
    ext._fakeLock._gdmClient = {set_enabled_extensions() {}, open_reauthentication_channel: never, get_user_verifier: never};
    const t = global.backend.get_cursor_tracker();
    const move = pointer();
    const Monitors = await import(`${lib}/monitors.js`);
    const at = async kind => {
        const m = Main.layoutManager.monitors[Monitors.classify()[kind][0]];
        await move(m.x + 60, m.y + 60);
    };
    const primaryIsVirtual = () => Monitors.classify().virtual.includes(Main.layoutManager.primaryIndex);

    for (let i = 0; i < 3; i++) {
        const local = i === 1; // one session ends with the local password, others by disconnect
        const h = new MetaRemoteDesktopSessionHandle();
        ext._watcher._onHandle(h);
        await sleep(1500);
        check(ext._sm.state === 'remote' && ext._fakeLock.visible, `s${i}: covered`);
        check(primaryIsVirtual(), `s${i}: remote monitor is primary`);
        await at('virtual');
        check(ext._cursor._actor.visible && !t.get_pointer_visible(), `s${i}: pointer drawn remotely`);
        await at('physical');
        check(!t.get_pointer_visible(), `s${i}: pointer hidden on the laptop`);
        calls.length = 0;
        if (local) {
            ext._fakeLock.inputKey('Click');
            ext._fakeLock._authPrompt._userVerifier.emit('verification-complete', 'gdm-password');
        } else {
            h.stop();
        }
        await sleep(700);
        check(local ? !calls.includes('lock') : calls[0] === 'lock', `s${i}: ${calls}`);
        check(calls.includes('release'), `s${i}: input released`);
        check(!ext._fakeLock.visible, `s${i}: cover removed`);
        check(t.get_pointer_visible(), `s${i}: pointer visible after the session`);
        check(!primaryIsVirtual(), `s${i}: laptop is primary again`);
    }
    ext.disable();
    check(t.get_pointer_visible(), 'pointer visible after disable');
    return 'ok session';
}
