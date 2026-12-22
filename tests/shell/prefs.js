// SPDX-License-Identifier: GPL-2.0-or-later
// The preferences window opens without an error page.
import Gio from 'gi://Gio';
import {sleep, check} from './util.js';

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
    return 'ok prefs';
}
