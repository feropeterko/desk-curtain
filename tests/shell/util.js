// SPDX-License-Identifier: GPL-2.0-or-later
import GLib from 'gi://GLib';
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

export const sleep = ms => new Promise(r => GLib.timeout_add(0, ms, () => (r(), false)));
export function check(cond, msg) {
    if (!cond)
        throw new Error(msg);
}
// Headless monitors are all virtual: pretend Meta-0 is the laptop panel, Meta-1 the RDP one.
export function fakePhysical() {
    Meta.Monitor.prototype.is_virtual = function () {
        return this.get_connector() !== 'Meta-0';
    };
}
export function pointer() {
    const dev = global.stage.context.get_backend().get_default_seat()
        .create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
    return async (x, y) => {
        dev.notify_absolute_motion(GLib.get_monotonic_time(), x, y);
        await sleep(120);
    };
}
// SHOTS=<dir>: save screenshots there
export async function shot(name) {
    const dir = GLib.getenv('SHOTS');
    if (!dir)
        return;
    const f = Gio.File.new_for_path(`${dir}/${name}.png`).replace(null, false, 0, null);
    const s = new Shell.Screenshot();
    await new Promise(res => s.screenshot(false, f, (o, r) => (o.screenshot_finish(r), f.close(null), res())));
}
