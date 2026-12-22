// SPDX-License-Identifier: GPL-2.0-or-later
import Clutter from 'gi://Clutter';
import {sleep, check, fakePhysical, pointer} from './util.js';

export async function run(lib) {
    fakePhysical();
    const Main = await import('resource:///org/gnome/shell/ui/main.js');
    const Monitors = await import(`${lib}/monitors.js`);
    const {RemoteCursor} = await import(`${lib}/remoteCursor.js`);
    const {physical, virtual} = Monitors.classify();
    check(physical.length === 1 && virtual.length === 1, `classify ${JSON.stringify({physical, virtual})}`);
    const p = Main.layoutManager.monitors[physical[0]], v = Main.layoutManager.monitors[virtual[0]];
    const t = global.backend.get_cursor_tracker();
    const move = pointer();
    const onP = [p.x + 100, p.y + 100], onV = [v.x + 100, v.y + 100];
    await move(...onP);
    check(t.get_pointer_visible(), 'precondition: visible');

    // count our own calls: the Shell itself may hold an unfocus inhibit too
    let unfocus = 0;
    const proto = Clutter.Seat.prototype, {inhibit_unfocus: inh, uninhibit_unfocus: uninh} = proto;
    proto.inhibit_unfocus = function () { unfocus++; inh.call(this); };
    proto.uninhibit_unfocus = function () { unfocus--; uninh.call(this); };

    const c = new RemoteCursor({});
    c.start();
    const actor = c._actor;
    await sleep(100);
    check(!t.get_pointer_visible(), 'real pointer must be hidden on the physical monitor');
    check(!actor.visible, 'drawn pointer must not be on the physical monitor');
    for (let i = 0; i < 3; i++) {
        await move(...onV);
        check(!t.get_pointer_visible(), `round ${i}: real pointer hidden, we draw our own`);
        check(unfocus === 1, `round ${i}: windows must keep receiving the mouse`);
        check(actor.visible, `round ${i}: drawn on the remote monitor`);
        check(actor.width > 0 && actor.height > 0, `size ${actor.width}x${actor.height}`);
        await move(...onP);
        check(!t.get_pointer_visible(), `round ${i}: hidden again on the physical monitor`);
    }
    // left edge: the hot spot is on the remote monitor, the rest of the sprite reaches out of it
    await move(v.x, v.y + 100);
    check(actor.visible, 'drawn at the edge');
    check(!t.get_pointer_visible(), 'real pointer must not show through at the edge');
    const clip = actor.get_parent();
    check(clip.clip_to_allocation && clip.x === v.x && clip.y === v.y && clip.width === v.width &&
        clip.height === v.height, `drawn pointer must be clipped to the remote monitor: ${clip}`);
    const [ax, ay] = actor.get_transformed_position();
    check(Math.abs(ax - v.x) < 40 && Math.abs(ay - v.y - 100) < 40, `drawn at ${ax},${ay}`);
    c.stop();

    // drawing switched off: the real pointer stays, except where it would reach the laptop
    c.start({draw: false});
    await move(...onV);
    check(t.get_pointer_visible() && !c._actor.visible, 'draw off: real pointer on the remote monitor');
    await move(v.x, v.y + 100);
    check(!t.get_pointer_visible(), 'draw off: hidden at the edge');
    c.stop();
    await sleep(100);
    check(t.get_pointer_visible(), 'pointer must be visible again after the session');
    check(unfocus === 0, `unfocus inhibit released: ${unfocus}`);
    return 'ok remote_cursor';
}
