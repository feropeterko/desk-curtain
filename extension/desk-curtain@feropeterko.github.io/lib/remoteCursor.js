// SPDX-License-Identifier: GPL-2.0-or-later
// Draws the pointer into the image of the virtual (remote) monitor.
//
// gnome-remote-desktop in "extend" mode does not show the pointer in RDP clients (mstsc and
// Windows App alike), although Mutter tracks it there and considers it visible. A Shell actor
// on the virtual monitor is part of the streamed image, so we paint the current cursor sprite
// ourselves – the same technique GNOME's magnifier uses. It is never shown on physical monitors.
//
// It also hides the real pointer: Mutter paints it on a hardware plane above everything, and at
// the edge the sprite reaches a few pixels past its hot spot, i.e. onto the laptop panel over the
// fake lock. For the same reason our own pointer is clipped to the remote monitor.
import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import Meta from 'gi://Meta';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PointerWatcher from 'resource:///org/gnome/shell/ui/pointerWatcher.js';

import * as Monitors from './monitors.js';
import {cursorPlacement, rectAt, rectInside} from './cursorPlacement.js';

const POLL_MS = 10;

// Adapted from GNOME Shell's magnifier.js (MouseSpriteContent), GPL-2.0-or-later.
const SpriteContent = GObject.registerClass({
    Implements: [Clutter.Content],
}, class DeskCurtainSpriteContent extends GObject.Object {
    _init() {
        super._init();
        this._scale = 1.0;
        this._monitorScale = 1.0;
        this._texture = null;
    }

    vfunc_get_preferred_size() {
        if (!this._texture)
            return [false, 0, 0];
        return [true, this._texture.get_width() / this._scale, this._texture.get_height() / this._scale];
    }

    vfunc_paint_content(actor, node, _paintContext) {
        if (!this._texture)
            return;
        const [minFilter, magFilter] = actor.get_content_scaling_filters();
        const textureNode = new Clutter.TextureNode(this._texture, null, minFilter, magFilter);
        node.add_child(textureNode);
        textureNode.add_rectangle(actor.get_content_box());
    }

    _recomputeScale() {
        let textureScale = 1;
        if (this._texture) {
            const avg = (this._texture.get_width() + this._texture.get_height()) / 2;
            textureScale = Math.max(1, Math.floor(avg / Meta.prefs_get_cursor_size() + .1));
        }
        const scale = textureScale / this._monitorScale;
        if (this._scale === scale)
            return false;
        this._scale = scale;
        return true;
    }

    set texture(tex) {
        if (this._texture === tex)
            return;
        const old = this._texture;
        this._texture = tex;
        this.invalidate();
        if (!old || !tex || old.get_width() !== tex.get_width() || old.get_height() !== tex.get_height()) {
            this._recomputeScale();
            this.invalidate_size();
        }
    }

    set monitorScale(s) {
        this._monitorScale = s;
        if (this._recomputeScale())
            this.invalidate_size();
    }
});

export class RemoteCursor {
    constructor({log = () => {}} = {}) {
        this._log = log;
        this._actor = null;
        this._inhibited = false;
    }

    // draw: paint our own pointer on the remote monitor (setting draw-cursor)
    start({draw = true} = {}) {
        if (this._actor)
            return;
        this._draw = draw;
        this._tracker = global.backend.get_cursor_tracker();
        this._content = new SpriteContent();
        // CONTENT_SIZE: without it the actor stays 0x0 and nothing is painted
        this._actor = new Clutter.Actor({content: this._content, reactive: false, visible: false,
            request_mode: Clutter.RequestMode.CONTENT_SIZE, name: 'desk-curtain-remote-cursor'});
        this._loggedShow = false;
        const ui = Main.layoutManager.uiGroup;
        this._clip = new Clutter.Actor({clip_to_allocation: true, reactive: false,
            name: 'desk-curtain-remote-cursor-clip'});
        this._clip.add_child(this._actor);
        ui.add_child(this._clip);
        const raise = () => {
            if (this._clip?.get_parent() === ui)
                ui.set_child_above_sibling(this._clip, null);
        };
        raise();
        this._uiIds = [ui.connect('child-added', raise)];
        this._trackerIds = [
            this._tracker.connect('cursor-changed', () => this._updateSprite()),
            this._tracker.connect('position-invalidated', () => this._update()),
            this._tracker.connect('visibility-changed', () => this._update()),
        ];
        this._monitorsId = Main.layoutManager.connect('monitors-changed', () => this._update());
        this._watch = PointerWatcher.getPointerWatcher().addWatch(POLL_MS, () => this._update());
        this._updateSprite();
        this._log('drawing the pointer on the remote monitor');
    }

    _virtualRects() {
        const {virtual} = Monitors.classify();
        return virtual.map(i => Main.layoutManager.monitors[i]).filter(Boolean);
    }

    _updateSprite() {
        if (!this._actor)
            return;
        const sprite = this._tracker.get_sprite();
        this._content.texture = sprite;
        const [xHot, yHot] = this._tracker.get_hot();
        // hot spot is in sprite pixels; the actor is in logical pixels
        const k = 1 / this._content._scale;
        this._actor.set({translation_x: -xHot * k, translation_y: -yHot * k});
        this._update();
    }

    _update() {
        if (!this._actor)
            return;
        const [x, y] = global.get_pointer();
        const rects = this._virtualRects();
        const place = cursorPlacement([x, y], rects);
        const m = rectAt([x, y], rects);
        this._content.monitorScale = m?.geometry_scale ?? 1;
        // Drawing our own: the real one is never needed. Otherwise hide it wherever any part of
        // it would reach a physical monitor.
        this._setInhibited(this._draw || !this._spriteInside(x, y, rects));
        const show = this._draw && place.visible && !!this._tracker.get_sprite();
        if (show) {
            this._clip.set({x: m.x, y: m.y, width: m.width, height: m.height});
            const [xHot, yHot] = this._tracker.get_hot();
            const k = 1 / this._content._scale;
            this._actor.set({x: place.x - m.x, y: place.y - m.y, translation_x: -xHot * k, translation_y: -yHot * k});
        }
        this._actor.visible = show;
        if (show && !this._loggedShow) {
            this._loggedShow = true;
            const [w, h] = this._actor.get_preferred_size().slice(2);
            this._log(`pointer drawn at ${place.x},${place.y} size ${Math.round(w)}x${Math.round(h)}`);
        }
    }

    _spriteInside(x, y, rects) {
        const [, width, height] = this._content.vfunc_get_preferred_size();
        const [xHot, yHot] = this._tracker.get_hot();
        const k = 1 / this._content._scale;
        // 1 px reserve for rounding between monitors of different scale
        return rectInside({x: x - xHot * k - 1, y: y - yHot * k - 1, width: width + 2, height: height + 2}, rects);
    }

    // The flag must change BEFORE the call: (un)inhibit emits 'visibility-changed' synchronously,
    // which re-enters _update(); otherwise we inhibit twice and the pointer stays hidden for good.
    _setInhibited(inhibit) {
        if (this._inhibited === inhibit)
            return;
        this._inhibited = inhibit;
        // Like the magnifier: with a hidden pointer Mutter takes pointer focus away from windows
        // (a dead mouse) and drops the sprite, unless unfocusing is inhibited as well.
        const seat = global.stage.context.get_backend().get_default_seat();
        if (inhibit) {
            seat.inhibit_unfocus();
            this._tracker.inhibit_cursor_visibility();
        } else {
            this._tracker.uninhibit_cursor_visibility();
            seat.uninhibit_unfocus();
        }
    }

    stop() {
        if (!this._actor)
            return;
        this._watch?.remove();
        this._watch = null;
        this._trackerIds.forEach(id => this._tracker.disconnect(id));
        this._setInhibited(false);
        this._uiIds.forEach(id => Main.layoutManager.uiGroup.disconnect(id));
        Main.layoutManager.disconnect(this._monitorsId);
        this._clip.destroy();
        this._clip = null;
        this._actor = null;
        this._content = null;
    }
}
