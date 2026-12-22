// SPDX-License-Identifier: GPL-2.0-or-later
// Client of desk-curtain-inputd: grabs local input for the duration of a remote session
// and forwards local keystrokes only to the fake lock.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import * as DBus from './dbus.js';
import {decodeLine, layoutFromSources} from './protocol.js';

const NAME = 'io.github.feropeterko.DeskCurtain.Input';
const PATH = '/io/github/feropeterko/DeskCurtain/Input';
const IFACE = 'io.github.feropeterko.DeskCurtain.Input1';
const RETRY_DELAYS_MS = [500, 1000, 2000, 4000];

Gio._promisify(Gio.DataInputStream.prototype, 'read_line_async');

export class InputRouter {
    // onLost: called once if local input cannot be (re)grabbed during a session, so the caller
    // can end the session (lock first) instead of letting local keys reach the remote apps.
    constructor({log = () => {}, onLost = () => {}} = {}) {
        this._log = log;
        this._onLost = onLost;
        this._retryId = 0;
        this._stream = null;
        this._cancellable = null;
        this._active = false;
    }

    get active() {
        return this._active;
    }

    // Grab local input and feed it to fakeLock until stop().
    async start(fakeLock) {
        if (this._active)
            return;
        this._active = true;
        this._fakeLock = fakeLock;
        this._attempt = 0;
        await this._grab();
    }

    async _grab() {
        const fakeLock = this._fakeLock;
        const src = new Gio.Settings({schema_id: 'org.gnome.desktop.input-sources'});
        const {layout, variant, options} = layoutFromSources(
            src.get_value('sources').deepUnpack(), src.get_value('mru-sources').deepUnpack(),
            src.get_strv('xkb-options'));
        try {
            const raw = await DBus.callForFd(Gio.DBus.system, NAME, PATH, IFACE, 'Grab',
                new GLib.Variant('(sss)', [layout, variant, options]), new GLib.VariantType('(h)'));
            if (!this._active) { // stopped while the call was in flight
                raw.close(null);
                await this._release();
                return;
            }
            this._cancellable = new Gio.Cancellable();
            this._stream = new Gio.DataInputStream({base_stream: raw});
            this._attempt = 0;
            this._log(`local input grabbed (${layout}${variant ? '+' + variant : ''})`);
            this._readLoop(fakeLock);
        } catch (e) {
            this._log(`grabbing local input failed: ${e.message}`);
            this._retry();
        }
    }

    // Try again with growing delays; give up through onLost().
    _retry() {
        if (!this._active || this._retryId)
            return;
        this._stream = null;
        if (this._attempt >= RETRY_DELAYS_MS.length) {
            this._log('local input could not be grabbed again: ending the remote session');
            this._onLost();
            return;
        }
        const delay = RETRY_DELAYS_MS[this._attempt++];
        this._retryId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, delay, () => {
            this._retryId = 0;
            if (this._active)
                this._grab();
            return GLib.SOURCE_REMOVE;
        });
    }

    async _readLoop(fakeLock) {
        const stream = this._stream, cancellable = this._cancellable;
        try {
            for (;;) {
                const [bytes] = await stream.read_line_async(GLib.PRIORITY_DEFAULT, cancellable);
                if (bytes === null)
                    break; // service closed the pipe
                const msg = decodeLine(new TextDecoder().decode(bytes));
                if (!msg)
                    continue;
                const [kind, value] = msg;
                try { // one bad message must never end the loop
                    if (kind === 'text')
                        fakeLock.inputText(value);
                    else if (kind === 'key')
                        fakeLock.inputKey(value);
                    else if (kind === 'motion')
                        fakeLock.inputMotion(...value);
                    else
                        fakeLock.activity();
                } catch (e) {
                    this._log(`handling local input: ${e.message}`);
                }
            }
            if (this._active)
                this._log('input service closed the pipe');
        } catch (e) {
            if (e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                return;
            this._log(`reading local input failed: ${e.message}`);
        }
        if (this._active && this._stream === stream)
            this._retry();
    }

    async stop() {
        if (!this._active)
            return;
        this._active = false;
        if (this._retryId)
            GLib.source_remove(this._retryId);
        this._retryId = 0;
        this._cancellable?.cancel();
        this._cancellable = null;
        try {
            this._stream?.close(null);
        } catch {}
        this._stream = null;
        await this._release();
    }

    async _release() {
        try {
            await DBus.call(Gio.DBus.system, NAME, PATH, IFACE, 'Release');
            this._log('local input released');
        } catch (e) {
            this._log(`release failed (the service releases on its own when we leave): ${e.message}`);
        }
    }
}
