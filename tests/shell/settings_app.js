// SPDX-License-Identifier: GPL-2.0-or-later
// The settings application opens and identifies itself, which gives it its own icon in the dock.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {sleep, check, shot} from './util.js';

export async function run(lib) {
    const ext = Gio.File.new_for_uri(lib).get_parent();
    const script = ext.get_parent().get_parent().resolve_relative_path('app/desk-curtain-settings').get_path();
    const env = [...GLib.get_environ(), 'WAYLAND_DISPLAY=dc-test', `DESK_CURTAIN_EXT_DIR=${ext.get_path()}`];
    const start = () => GLib.spawn_async(null, ['gjs', '-m', script], env, GLib.SpawnFlags.SEARCH_PATH, null);
    const windows = () => global.display.list_all_windows().filter(w => w.get_title());

    start();
    for (let i = 0; i < 40 && !windows().length; i++)
        await sleep(250);
    const found = windows().map(w => `${w.get_title()} / ${w.get_wm_class()}`);
    check(found.join() === 'Desk Curtain / io.github.feropeterko.DeskCurtain', `windows: ${JSON.stringify(found)}`);
    await sleep(1000);
    await shot('settings-app');

    start();
    await sleep(2500);
    check(windows().length === 1, 'starting it again must not open a second window');
    return 'ok settings_app';
}
