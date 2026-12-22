// SPDX-License-Identifier: GPL-2.0-or-later
import GLib from 'gi://GLib';
import Clutter from 'gi://Clutter';
import Meta from 'gi://Meta';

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
