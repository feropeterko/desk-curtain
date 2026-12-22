// SPDX-License-Identifier: GPL-2.0-or-later
// The preferences window opens without an error page and can turn the extension on.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import {sleep, check} from './util.js';

// PREFS_SHOTS=<dir>: save screenshots there
async function shot(name) {
    const dir = GLib.getenv('PREFS_SHOTS');
    if (!dir)
        return;
    const f = Gio.File.new_for_path(`${dir}/${name}.png`).replace(null, false, 0, null);
    const s = new Shell.Screenshot();
    await new Promise(res => s.screenshot(false, f, (o, r) => (o.screenshot_finish(r), f.close(null), res())));
}

export async function run(lib) {
    const Main = await import('resource:///org/gnome/shell/ui/main.js');
    const uuid = 'desk-curtain@feropeterko.github.io';
    const ext = Main.extensionManager.createExtensionObject(uuid, Gio.File.new_for_uri(lib).get_parent(), 1);
    await Main.extensionManager.loadExtension(ext); // loaded, not enabled
    Main.extensionManager.openExtensionPrefs(uuid, '', {});
    let titles = [];
    for (let i = 0; i < 40 && !titles.length; i++) {
        await sleep(250);
        titles = global.display.list_all_windows().map(w => w.get_title()).filter(Boolean);
    }
    check(titles.join() === 'Desk Curtain', `window titles: ${JSON.stringify(titles)}`);

    // Pretend to enable, so that the real extension does not start in this shell.
    const enabled = [];
    Main.extensionManager.enableExtension = id => {
        enabled.push(id);
        ext.state = 1; // ACTIVE
        Main.extensionManager.emit('extension-state-changed', ext);
        return true;
    };
    const kbd = global.stage.context.get_backend().get_default_seat()
        .create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
    const altT = async () => { // the mnemonic of the banner's button
        for (const [key, state] of [[Clutter.KEY_Alt_L, 1], [Clutter.KEY_t, 1], [Clutter.KEY_t, 0], [Clutter.KEY_Alt_L, 0]]) {
            kbd.notify_keyval(GLib.get_monotonic_time(), key, state);
            await sleep(60);
        }
        await sleep(600);
    };
    await sleep(1200);
    await shot('prefs-off');
    await altT();
    check(enabled.join() === uuid, `the banner must turn the extension on, got ${JSON.stringify(enabled)}`);
    await shot('prefs-on');
    await altT();
    check(enabled.length === 1, 'the banner must go away once the extension is on');
    return 'ok prefs';
}
