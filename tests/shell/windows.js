// SPDX-License-Identifier: GPL-2.0-or-later
// Every kind of application window moves to the remote monitor and back, dialogs included.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {sleep, check} from './util.js';

// A main window with a dialog, and a modal window without a parent.
const APP = `
import Gtk from 'gi://Gtk?version=4.0';
import GLib from 'gi://GLib';
Gtk.init();
const main = new Gtk.Window({title: 'main', default_width: 500, default_height: 400});
main.present();
new Gtk.Window({title: 'dialog', transient_for: main, default_width: 200, default_height: 100}).present();
new Gtk.Window({title: 'modal dialog', transient_for: main, modal: true, default_width: 200, default_height: 100}).present();
new Gtk.Window({title: 'lone modal', modal: true, default_width: 300, default_height: 200}).present();
new GLib.MainLoop(null, false).run();
`;

export async function run(lib) {
    const ext = Gio.File.new_for_uri(lib).get_parent();
    const root = ext.get_parent().get_parent();
    const env = [...GLib.get_environ(), 'WAYLAND_DISPLAY=dc-test', `DESK_CURTAIN_EXT_DIR=${ext.get_path()}`];
    const file = `${GLib.getenv('TMP')}/app.js`;
    GLib.file_set_contents(file, APP);
    for (const script of [file, root.resolve_relative_path('app/desk-curtain-settings').get_path()])
        GLib.spawn_async(null, ['gjs', '-m', script], env, GLib.SpawnFlags.SEARCH_PATH, null);

    const expected = ['Desk Curtain', 'dialog', 'lone modal', 'main', 'modal dialog'];
    const windows = () => global.display.list_all_windows().filter(w => expected.includes(w.get_title()));
    for (let i = 0; i < 40 && windows().length < expected.length; i++)
        await sleep(250);
    await sleep(500);
    const describe = () => windows().map(w =>
        `${w.get_title()}@${w.get_monitor()} type ${w.get_window_type()}${w.is_skip_taskbar() ? ' skip-taskbar' : ''}`).sort().join(', ');
    check(windows().length === expected.length, `windows: ${describe()}`);

    const {WindowMover} = await import(`${lib}/windowMover.js`);
    const mover = new WindowMover();
    windows().forEach(w => w.move_to_monitor(0));
    await sleep(500);
    mover.snapshot();
    mover.moveAll(1);
    await sleep(500);
    check(windows().every(w => w.get_monitor() === 1), `left behind: ${describe()}`);
    mover.restore(0, 1);
    await sleep(500);
    check(windows().every(w => w.get_monitor() === 0), `not restored: ${describe()}`);
    return 'ok windows';
}
