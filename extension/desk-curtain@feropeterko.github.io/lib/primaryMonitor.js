// SPDX-License-Identifier: GPL-2.0-or-later
// Make the virtual (remote) monitor the primary one during a session, so the top bar, dock,
// overview, notifications and dialogs appear for the remote user instead of under the fake lock.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import * as DBus from './dbus.js';

const DEST = 'org.gnome.Mutter.DisplayConfig';
const PATH = '/org/gnome/Mutter/DisplayConfig';
const METHOD_TEMPORARY = 1;

// Pure: logical monitor config for ApplyMonitorsConfig with `connector` primary, from the
// unpacked GetCurrentState monitors/logical lists. null if unknown or already primary.
export function planPrimary(monitors, logical, connector) {
    const current = new Map();
    for (const [spec, modes] of monitors) {
        const mode = modes.find(m => m[6]?.['is-current']);
        if (mode)
            current.set(spec[0], {id: mode[0], scales: mode[5]});
    }
    if (!current.has(connector))
        return null;
    // After a switch mutter reports the previous primary as primary too, so "nothing to do"
    // only holds when the wanted monitor is the sole primary.
    const primaries = logical.filter(l => l[4]).map(l => l[5][0][0]);
    if (primaries.length === 1 && primaries[0] === connector)
        return null;
    return logical.map(([x, y, scale, transform, , specs]) => {
        const c = specs[0][0];
        const {scales} = current.get(c);
        // mutter may run a monitor at a scale its own validation rejects (seen: 2.5 for 4096x2160)
        if (!scales.some(v => Math.abs(v - scale) < 1e-3))
            scale = scales.reduce((a, b) => Math.abs(b - scale) < Math.abs(a - scale) ? b : a);
        return [x, y, scale, transform, c === connector,
            specs.map(s => [s[0], current.get(s[0]).id, {}])];
    });
}

// Resolves to true if the layout was changed. Temporary: monitors.xml is not touched.
export async function makePrimary(connector, log = () => {}) {
    const state = await DBus.call(Gio.DBus.session, DEST, PATH, DEST, 'GetCurrentState');
    const [serial, monitors, logical] = state.recursiveUnpack();
    const lms = planPrimary(monitors, logical, connector);
    if (!lms)
        return false;
    await DBus.call(Gio.DBus.session, DEST, PATH, DEST, 'ApplyMonitorsConfig',
        new GLib.Variant('(uua(iiduba(ssa{sv}))a{sv})', [serial, METHOD_TEMPORARY, lms, {}]));
    log(`primary monitor: ${connector}`);
    return true;
}
