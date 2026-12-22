// SPDX-License-Identifier: GPL-2.0-or-later
// Fake lock screen shown on the physical monitors during a remote session.
//
// It looks like the GNOME 50 lock screen (blurred wallpaper, clock, user + password prompt)
// and verifies the password with GNOME's own AuthPrompt (GDM re-authentication, i.e. PAM).
// It never takes keyboard focus and is not reactive: local keystrokes arrive through
// desk-curtain-inputd (inputText/inputKey/activity), remote input keeps going to the apps.
import AccountsService from 'gi://AccountsService';
import Clutter from 'gi://Clutter';
import Gdm from 'gi://Gdm';
import GLib from 'gi://GLib';
import GnomeDesktop from 'gi://GnomeDesktop';
import Shell from 'gi://Shell';
import St from 'gi://St';
import Gettext from 'gettext';
import Meta from 'gi://Meta';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as Background from 'resource:///org/gnome/shell/ui/background.js';
import * as AuthPrompt from 'resource:///org/gnome/shell/gdm/authPrompt.js';
import {formatDateWithCFormatString} from 'resource:///org/gnome/shell/misc/dateUtils.js';

import * as Monitors from './monitors.js';
import {backdropActor, createBackdrop, wallpaperPath} from './backdrop.js';
import {movePointer, rectAt} from './cursorPlacement.js';

const shellGettext = Gettext.domain('gnome-shell').gettext;
const BLUR_BRIGHTNESS = 0.65;
const BLUR_RADIUS = 90;
const CARET_BLINK_MS = 600;

// blankTimeoutSec: seconds without local input until the cover goes black
// onPasswordOk: called when the user has authenticated locally
export class FakeLock {
    constructor({blankTimeoutSec = 60, onPasswordOk, log = () => {}}) {
        this._blankTimeoutSec = blankTimeoutSec;
        this._onPasswordOk = onPasswordOk;
        this._log = log;
        this._root = null;
        this._blankId = 0;
        this._blanked = false;
        this._savedBrightness = null;
        this._pointerPos = null;
    }

    get visible() {
        return this._root !== null;
    }

    set blankTimeoutSec(v) {
        this._blankTimeoutSec = v;
    }

    show() {
        if (this._root)
            return;
        // Not reactive: must never capture input (a reactive cover blocks remote input).
        this._root = new St.Widget({reactive: false, name: 'desk-curtain-fake-lock'});
        const ui = Main.layoutManager.uiGroup;
        ui.add_child(this._root);
        ui.set_child_above_sibling(this._root, null);
        // Shell popups (Alt+Tab switcher, OSDs, DnD…) are added to uiGroup later and would sit
        // above us on the physical monitor: keep the fake lock on top.
        const raise = () => {
            if (this._root && this._root.get_parent() === ui)
                ui.set_child_above_sibling(this._root, null);
        };
        this._uiIds = [ui.connect('child-added', raise), ui.connect('child-removed', raise)];
        // No direct scanout of a fullscreen window past the cover.
        global.compositor.disable_unredirect();
        // The prompt must never take key focus (that would steal the remote keyboard).
        this._focusId = global.stage.connect('notify::key-focus', () => {
            const f = global.stage.get_key_focus();
            if (f && this._root?.contains(f))
                global.stage.set_key_focus(null);
        });
        this._monitorsId = Main.layoutManager.connect('monitors-changed', () => this._build());
        this._build();
        this._armBlank();
    }

    hide() {
        if (!this._root)
            return;
        this._unblank();
        if (this._blankId)
            GLib.source_remove(this._blankId);
        this._blankId = 0;
        Main.layoutManager.disconnect(this._monitorsId);
        this._uiIds.forEach(id => Main.layoutManager.uiGroup.disconnect(id));
        global.stage.disconnect(this._focusId);
        global.compositor.enable_unredirect();
        this._destroyContent();
        this._root.destroy();
        this._root = null;
        this._pointerPos = null;
    }

    // --- local input (from desk-curtain-inputd, via InputRouter) -------------
    inputText(text) {
        if (!this._root)
            return;
        this._wake();
        this._showPrompt();
        const entry = this._entryText();
        if (entry && !this._isVerifying())
            entry.insert_text(text, -1);
        this._refreshCaret();
    }

    inputKey(name) {
        if (!this._root)
            return;
        this._wake();
        if (name === 'Escape') {
            this._showClock();
            return;
        }
        this._showPrompt();
        this._refreshCaret();
        if (name === 'Click')
            return; // like the real lock screen: a click only brings up the password prompt
        const entry = this._entryText();
        if (!entry)
            return;
        if (name === 'BackSpace')
            entry.set_text([...entry.get_text()].slice(0, -1).join(''));
        else if (name === 'Return' && entry.get_text() !== '')
            entry.emit('activate');
    }

    // Local mouse/touchpad. This pointer is only a picture on the cover: it cannot click
    // anything beneath, and it never leaves the physical monitors.
    inputMotion(dx, dy) {
        if (!this._root)
            return;
        this._wake();
        const rects = this._physicalRects();
        if (!rects.length)
            return;
        if (!this._pointerPos) {
            const m = this._mainRect;
            this._pointerPos = [m.x + Math.floor(m.width / 2), m.y + Math.floor(m.height / 2)];
        }
        this._pointerPos = movePointer(this._pointerPos, [dx, dy], rects);
        this._placePointer(rects);
    }

    activity() {
        if (this._root)
            this._wake();
    }

    // --- building ------------------------------------------------------------
    // Everything inside the cover; built again whenever the monitors change.
    _build() {
        this._destroyContent();
        const {physical} = Monitors.classify();
        const primary = physical.includes(Main.layoutManager.primaryIndex)
            ? Main.layoutManager.primaryIndex : physical[0];
        this._mainRect = Main.layoutManager.monitors[primary] ?? null;
        this._bgManagers = [];
        for (const i of physical) {
            const m = Main.layoutManager.monitors[i];
            const panel = new St.Widget({
                style_class: 'unlock-dialog',
                x: m.x, y: m.y, width: m.width, height: m.height,
                layout_manager: new Clutter.BinLayout(),
                reactive: false,
            });
            panel.add_child(this._staticBackdrop(m) ?? this._liveBackdrop(i));
            if (i === primary)
                panel.add_child(this._buildStack());
            this._root.add_child(panel);
        }
        this._buildCaret();
        this._buildPointer();
        this._blackout = new St.Widget({style: 'background-color: black;', reactive: false, visible: this._blanked});
        for (const i of physical) {
            const m = Main.layoutManager.monitors[i];
            this._blackout.add_child(new St.Widget({style: 'background-color: black;', x: m.x, y: m.y, width: m.width, height: m.height}));
        }
        this._root.add_child(this._blackout);
    }

    _staticBackdrop(m) {
        try {
            const path = wallpaperPath();
            return path ? backdropActor(createBackdrop(path, m.width, m.height), BLUR_BRIGHTNESS) : null;
        } catch (e) {
            this._log(`static backdrop not available: ${e.message}`);
            return null;
        }
    }

    // The way GNOME's lock screen does it; for wallpapers that are not a plain picture (slideshow, colour).
    _liveBackdrop(monitorIndex) {
        const bg = new St.Widget({
            style_class: 'screen-shield-background',
            x_expand: true, y_expand: true,
            effect: new Shell.BlurEffect({name: 'blur'}),
        });
        const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
        bg.get_effect('blur').set({brightness: BLUR_BRIGHTNESS, radius: BLUR_RADIUS * scale});
        this._bgManagers.push(new Background.BackgroundManager({container: bg, monitorIndex, controlPosition: false}));
        return bg;
    }

    _physicalRects() {
        return Monitors.classify().physical.map(i => Main.layoutManager.monitors[i]).filter(Boolean);
    }

    // The entry never has key focus (that would steal the remote keyboard) and Clutter paints the
    // caret only with it, so the focused look is ours: the :focus style and a blinking caret.
    _buildCaret() {
        this._caret = new St.Widget({style: 'background-color: #f2f2f2;', width: 1, reactive: false, visible: false});
        this._root.add_child(this._caret);
        this._caretOn = true;
        this._caretId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, CARET_BLINK_MS, () => {
            this._caretOn = !this._caretOn;
            this._placeCaret();
            return GLib.SOURCE_CONTINUE;
        });
    }

    _placeCaret() {
        if (!this._caret)
            return;
        const entry = this._authPrompt?._entry;
        const active = !!entry?.mapped && entry.reactive;
        if (active && !entry.has_style_pseudo_class('focus'))
            entry.add_style_pseudo_class('focus');
        else if (!active && entry?.has_style_pseudo_class('focus'))
            entry.remove_style_pseudo_class('focus');
        this._caret.visible = active && this._caretOn;
        if (!active)
            return;
        const text = entry.clutter_text;
        const [ok, x, y, lineHeight] = text.position_to_coords(-1);
        const [tx, ty] = text.get_transformed_position();
        if (ok && Number.isFinite(tx))
            this._caret.set({x: Math.round(tx + x), y: Math.round(ty + y), height: Math.round(lineHeight)});
    }

    // Show the caret right away after typing, once the entry has its new layout.
    _refreshCaret() {
        this._caretOn = true;
        if (this._caretIdle)
            return;
        this._caretIdle = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._caretIdle = 0;
            this._placeCaret();
            return GLib.SOURCE_REMOVE;
        });
    }

    _buildPointer() {
        const size = Meta.prefs_get_cursor_size();
        this._pointerClip = new Clutter.Actor({clip_to_allocation: true, reactive: false});
        this._pointer = new St.DrawingArea({width: size, height: size, reactive: false, visible: false});
        this._pointer.connect('repaint', area => {
            const cr = area.get_context();
            const [w] = area.get_surface_size();
            cr.scale(w / 24, w / 24);
            [[1, 1], [1, 18], [5, 14.5], [7.6, 20.5], [10.4, 19.3], [7.8, 13.4], [13, 13.4]]
                .forEach(([x, y], i) => i ? cr.lineTo(x, y) : cr.moveTo(x, y));
            cr.closePath();
            cr.setSourceRGBA(0, 0, 0, 1);
            cr.fillPreserve();
            cr.setSourceRGBA(1, 1, 1, 1);
            cr.setLineWidth(1.3);
            cr.stroke();
            cr.$dispose();
        });
        this._pointerClip.add_child(this._pointer);
        this._root.add_child(this._pointerClip);
        const rects = this._physicalRects();
        if (this._pointerPos && rects.length) {
            this._pointerPos = movePointer(this._pointerPos, [0, 0], rects);
            this._placePointer(rects);
        }
    }

    _placePointer(rects) {
        const [x, y] = this._pointerPos;
        const m = rectAt([x, y], rects);
        if (!m || !this._pointer)
            return;
        this._pointerClip.set({x: m.x, y: m.y, width: m.width, height: m.height});
        this._pointer.set({x: x - m.x, y: y - m.y, visible: true});
    }

    _buildStack() {
        this._stack = new Shell.Stack({x_expand: true, y_expand: true,
            x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER});
        this._clock = this._buildClock();
        this._promptBox = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, visible: false});
        this._stack.add_child(this._promptBox);
        this._stack.add_child(this._clock);
        this._authPrompt = null;
        return this._stack;
    }

    _buildClock() {
        const box = new St.BoxLayout({style_class: 'unlock-dialog-clock', orientation: Clutter.Orientation.VERTICAL});
        const time = new St.Label({style_class: 'unlock-dialog-clock-time', x_align: Clutter.ActorAlign.CENTER});
        const date = new St.Label({style_class: 'unlock-dialog-clock-date', x_align: Clutter.ActorAlign.CENTER});
        const hint = new St.Label({style_class: 'unlock-dialog-clock-hint', x_align: Clutter.ActorAlign.CENTER,
            text: shellGettext('Click or press a key to unlock')});
        box.add_child(time);
        box.add_child(date);
        box.add_child(hint);
        this._wallClock = new GnomeDesktop.WallClock({time_only: true});
        const update = () => {
            time.text = this._wallClock.clock.trim();
            date.text = formatDateWithCFormatString(new Date(), Shell.util_translate_time_string('%A %B %-d'));
        };
        this._wallClockId = this._wallClock.connect('notify::clock', update);
        update();
        return box;
    }

    _destroyContent() {
        this._dropAuthPrompt();
        for (const k of ['_caretId', '_caretIdle']) {
            if (this[k])
                GLib.source_remove(this[k]);
            this[k] = 0;
        }
        this._caret = null;
        if (this._wallClockId)
            this._wallClock.disconnect(this._wallClockId);
        this._wallClockId = 0;
        this._wallClock?.run_dispose();
        this._wallClock = null;
        this._bgManagers?.forEach(b => b.destroy());
        this._bgManagers = [];
        this._root?.destroy_all_children();
        this._stack = this._clock = this._promptBox = this._blackout = null;
        this._pointer = this._pointerClip = null;
    }

    // --- clock <-> prompt -----------------------------------------------------
    _ensureAuthPrompt() {
        if (this._authPrompt || !this._promptBox)
            return;
        if (!this._gdmClient) {
            this._gdmClient = new Gdm.Client();
            try {
                this._gdmClient.set_enabled_extensions([
                    Gdm.UserVerifierChoiceList.interface_info().name,
                    Gdm.UserVerifierCustomJSON.interface_info().name,
                ]);
            } catch {}
        }
        const user = AccountsService.UserManager.get_default().get_user(GLib.get_user_name());
        const prompt = new AuthPrompt.AuthPrompt(this._gdmClient, AuthPrompt.AuthPromptMode.UNLOCK_ONLY);
        // AuthPrompt grabs key focus in begin()/setQuestion(); that would steal the remote keyboard.
        for (const a of [prompt, prompt._passwordEntry, prompt._textEntry, prompt._message, prompt._authList])
            if (a)
                a.grab_key_focus = () => {};
        const current = () => this._authPrompt === prompt;
        prompt.connect('failed', () => current() && this._showClock());
        prompt.connect('cancelled', () => current() && this._showClock());
        prompt.connect('reset', () => {
            if (!current())
                return;
            prompt.setUser(user);
            prompt.begin({userName: GLib.get_user_name()});
        });
        prompt._userVerifier.connect('verification-complete', () => {
            if (!current())
                return;
            this._log('local password accepted');
            // not from inside the verifier's own signal emission
            GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
                this._onPasswordOk?.();
                return GLib.SOURCE_REMOVE;
            });
        });
        prompt._userVerifier.connect('ask-question', () => this._refreshCaret());
        this._promptBox.add_child(prompt);
        this._authPrompt = prompt;
        prompt.reset();
    }

    _showPrompt() {
        if (!this._promptBox || this._promptBox.visible)
            return;
        this._ensureAuthPrompt();
        this._clock.hide();
        this._promptBox.show();
    }

    // Back to the clock, dropping whatever was typed.
    _showClock() {
        if (!this._promptBox)
            return;
        this._dropAuthPrompt();
        this._promptBox.hide();
        this._clock.show();
    }

    // Detach first, then cancel: cancel() re-emits 'cancelled', which must not re-enter.
    _dropAuthPrompt() {
        const prompt = this._authPrompt;
        this._authPrompt = null;
        if (!prompt)
            return;
        try {
            prompt.cancel();
        } catch (e) {
            this._log(`cancelling prompt: ${e.message}`);
        }
        prompt.destroy();
    }

    // An answer was submitted and has no verdict yet. The status alone is not enough: after a
    // wrong password it stays VERIFICATION_IN_PROGRESS while the entry already accepts a retry.
    _isVerifying() {
        const p = this._authPrompt;
        return p?.verificationStatus === AuthPrompt.AuthPromptStatus.VERIFICATION_IN_PROGRESS &&
            !p._entry.reactive;
    }

    _entryText() {
        return this._authPrompt?._entry?.clutter_text ?? null;
    }

    // --- blanking ---------------------------------------------------------------
    _armBlank() {
        if (this._blankId)
            GLib.source_remove(this._blankId);
        this._blankId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, Math.max(5, this._blankTimeoutSec), () => {
            this._blankId = 0;
            this._blank();
            return GLib.SOURCE_REMOVE;
        });
    }

    _wake() {
        this._unblank();
        this._armBlank();
    }

    // Black cover, clock page underneath, laptop backlight at its minimum.
    _blank() {
        if (this._blanked || !this._root)
            return;
        this._blanked = true;
        this._showClock();
        if (this._blackout)
            this._blackout.visible = true;
        const bl = Monitors.builtinBacklight();
        if (bl) {
            this._savedBrightness = bl.brightness; // given back by _unblank()
            bl.brightness = bl.brightness_min;
        }
    }

    _unblank() {
        if (!this._blanked)
            return;
        this._blanked = false;
        if (this._blackout)
            this._blackout.visible = false;
        const bl = Monitors.builtinBacklight();
        if (bl && this._savedBrightness !== null)
            bl.brightness = this._savedBrightness;
        this._savedBrightness = null;
    }
}
