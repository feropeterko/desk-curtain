// SPDX-License-Identifier: GPL-2.0-or-later
// Pure geometry of the two drawn pointers (remoteCursor.js, fakeLock.js).

// Where to draw our own pointer: only inside a virtual (remote) monitor, never on a physical one.
// rects: [{x, y, width, height}] of the virtual monitors in stage coordinates.
export function cursorPlacement([px, py], rects) {
    return rectAt([px, py], rects) ? {visible: true, x: px, y: py} : {visible: false};
}

// The rect containing the point, or null.
export function rectAt([px, py], rects) {
    return rects.find(r => px >= r.x && px < r.x + r.width && py >= r.y && py < r.y + r.height) ?? null;
}

// Whole box (e.g. the cursor sprite, not just its hot spot) within one of the rects?
export function rectInside(b, rects) {
    return rects.some(r => b.x >= r.x && b.y >= r.y &&
        b.x + b.width <= r.x + r.width && b.y + b.height <= r.y + r.height);
}

// Local pointer on the fake lock: move by [dx, dy], staying on the physical monitors (rects).
export function movePointer([x, y], [dx, dy], rects) {
    const from = rectAt([x, y], rects);
    if (!from) {
        const r = rects[0];
        return [r.x + Math.floor(r.width / 2), r.y + Math.floor(r.height / 2)];
    }
    const to = [x + dx, y + dy];
    if (rectAt(to, rects))
        return to;
    return [
        Math.max(from.x, Math.min(from.x + from.width - 1, to[0])),
        Math.max(from.y, Math.min(from.y + from.height - 1, to[1])),
    ];
}
