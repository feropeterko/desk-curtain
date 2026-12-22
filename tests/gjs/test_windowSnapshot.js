// SPDX-License-Identifier: GPL-2.0-or-later
import {takeSnapshot, planRestore} from '../../extension/desk-curtain@feropeterko.github.io/lib/windowSnapshot.js';
import {eq} from './assert.js';

const w = (id, monitor, x, extra = {}) => ({
    id, monitor, rect: {x, y: 10, w: 800, h: 600}, maximized: 0, minimized: false, workspace: 0, ...extra,
});

export function test_snapshot_roundtrip() {
    const before = [w(1, 0, 10, {maximized: 3}), w(2, 0, 200, {workspace: 2, minimized: true})];
    const snap = takeSnapshot(before);
    // after moving everything to the virtual monitor (index 1)
    const now = before.map(x => ({...x, monitor: 1, rect: {x: 2000, y: 0, w: 800, h: 600}, maximized: 0}));
    const plan = planRestore(snap, now, 0);
    eq(plan, [
        {id: 1, monitor: 0, rect: {x: 10, y: 10, w: 800, h: 600}, maximized: 3, minimized: false, workspace: 0},
        {id: 2, monitor: 0, rect: {x: 200, y: 10, w: 800, h: 600}, maximized: 0, minimized: true, workspace: 2},
    ]);
}

export function test_restore_handles_new_and_closed_windows() {
    const snap = takeSnapshot([w(1, 0, 10), w(2, 0, 20)]);
    const now = [w(2, 1, 2000), w(3, 1, 2100, {workspace: 1, maximized: 3})];
    const plan = planRestore(snap, now, 0);
    eq(plan, [
        {id: 2, monitor: 0, rect: {x: 20, y: 10, w: 800, h: 600}, maximized: 0, minimized: false, workspace: 0},
        {id: 3, monitor: 0, rect: null, maximized: 3, minimized: false, workspace: 1},
    ]);
}

export function test_snapshot_monitor_gone() {
    // window was on an external monitor (index 2) that is no longer there; only monitor 0 is physical
    const snap = takeSnapshot([w(1, 2, 3000)]);
    const plan = planRestore(snap, [w(1, 1, 2000)], 0, 1);
    eq(plan[0].monitor, 0);
    eq(plan[0].rect, null, 'rect from a vanished monitor is meaningless');
}

export function test_snapshot_is_a_copy() {
    const src = [w(1, 0, 10)];
    const snap = takeSnapshot(src);
    src[0].rect.x = 999;
    eq(snap.get(1).rect.x, 10);
}
