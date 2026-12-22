// SPDX-License-Identifier: GPL-2.0-or-later
import {planPrimary} from '../../extension/desk-curtain@feropeterko.github.io/lib/primaryMonitor.js';
import {eq} from './assert.js';

// Shapes as GetCurrentState unpacks them (recursively): monitors and logical monitors.
const MONITORS = [
    [['eDP-1', 'SDC', 'P', 'S'], [
        ['2880x1800@60.000', 2880, 1800, 60, 1.6666666, [1, 1.25, 1.6666666, 2], {}],
        ['2880x1800@120.000', 2880, 1800, 120, 1.6666666, [1, 1.25, 1.6666666, 2], {'is-current': true}],
    ], {}],
    [['Meta-0', 'MetaVendor', 'Virtual remote monitor', '0x1'], [
        ['4096x2160@60.000', 4096, 2160, 60, 2.5, [1, 1.3333333, 2, 2.6666667, 4], {'is-current': true}],
    ], {}],
];
const LOGICAL = [
    [0, 0, 1.6666666, 0, true, [['eDP-1', 'SDC', 'P', 'S']], {}],
    [1728, 0, 2.5, 0, false, [['Meta-0', 'MetaVendor', 'Virtual remote monitor', '0x1']], {}],
];

export function test_virtual_becomes_primary_with_current_modes() {
    const lms = planPrimary(MONITORS, LOGICAL, 'Meta-0');
    eq(lms.map(l => [l[0], l[1], l[4], l[5][0][0], l[5][0][1]]), [
        [0, 0, false, 'eDP-1', '2880x1800@120.000'],
        [1728, 0, true, 'Meta-0', '4096x2160@60.000'],
    ]);
}

export function test_unsupported_scale_replaced_by_nearest_supported() {
    // mutter runs the virtual monitor at 2.5 but rejects 2.5 in ApplyMonitorsConfig
    const lms = planPrimary(MONITORS, LOGICAL, 'Meta-0');
    eq(lms[1][2], 2.6666667);
    eq(lms[0][2], 1.6666666, 'supported scale kept');
}

const SWAPPED = LOGICAL.map((l, i) => [...l.slice(0, 4), i === 1, ...l.slice(5)]);

export function test_back_to_physical() {
    const lms = planPrimary(MONITORS, SWAPPED, 'eDP-1');
    eq(lms.map(l => l[4]), [true, false]);
}

export function test_unknown_connector_gives_null() {
    eq(planPrimary(MONITORS, LOGICAL, 'Meta-9'), null);
}

export function test_already_primary_gives_null() {
    eq(planPrimary(MONITORS, SWAPPED, 'Meta-0'), null, 'nothing to change');
    eq(planPrimary(MONITORS, LOGICAL, 'eDP-1'), null);
}

export function test_mutter_reports_both_primary_after_a_switch() {
    // measured on mutter 50: the previous primary keeps its flag in GetCurrentState
    const both = LOGICAL.map(l => [...l.slice(0, 4), true, ...l.slice(5)]);
    eq(planPrimary(MONITORS, both, 'eDP-1').map(l => l[4]), [true, false]);
}
