// SPDX-License-Identifier: GPL-2.0-or-later
import {cursorPlacement, movePointer, rectInside} from '../../extension/desk-curtain@feropeterko.github.io/lib/cursorPlacement.js';
import {eq} from './assert.js';

const VIRTUAL = {x: 1728, y: 0, width: 1536, height: 864};

export function test_inside_virtual_monitor_shown_at_pointer() {
    eq(cursorPlacement([2000, 300], [VIRTUAL]), {visible: true, x: 2000, y: 300});
}

export function test_on_physical_monitor_hidden() {
    // the drawn cursor must never appear on the laptop panel
    eq(cursorPlacement([500, 300], [VIRTUAL]).visible, false);
}

export function test_edges() {
    eq(cursorPlacement([1728, 0], [VIRTUAL]).visible, true);
    eq(cursorPlacement([1728 + 1536, 0], [VIRTUAL]).visible, false);
    eq(cursorPlacement([2000, 864], [VIRTUAL]).visible, false);
}

export function test_no_virtual_monitor_hidden() {
    eq(cursorPlacement([2000, 300], []).visible, false);
}

const LAPTOP = {x: 0, y: 0, width: 1728, height: 1080};
const EXTERNAL = {x: 0, y: -900, width: 1600, height: 900};

export function test_sprite_overlapping_the_laptop_is_not_inside() {
    // hot spot on the remote monitor, but the sprite starts a few pixels to the left of it
    eq(rectInside({x: 1724, y: 100, width: 30, height: 30}, [VIRTUAL]), false);
    eq(rectInside({x: 1728, y: 100, width: 30, height: 30}, [VIRTUAL]), true);
}

export function test_local_pointer_moves_and_stops_at_the_edge() {
    eq(movePointer([100, 100], [10, -5], [LAPTOP]), [110, 95]);
    // never onto the remote monitor on the right
    eq(movePointer([1700, 100], [500, 0], [LAPTOP]), [1727, 100]);
    eq(movePointer([5, 5], [-50, -50], [LAPTOP]), [0, 0]);
}

export function test_local_pointer_crosses_to_the_second_physical_monitor() {
    eq(movePointer([100, 10], [0, -30], [LAPTOP, EXTERNAL]), [100, -20]);
}

export function test_local_pointer_recovers_when_its_monitor_is_gone() {
    eq(movePointer([100, -500], [0, 0], [LAPTOP]), [864, 540]);
}
