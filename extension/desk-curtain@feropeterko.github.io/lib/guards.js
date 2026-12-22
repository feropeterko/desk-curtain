// SPDX-License-Identifier: GPL-2.0-or-later
// Everything that must not betray the remote session or interrupt it:
// local speakers muted, no suspend (including on lid close), no idle lock.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import * as Volume from 'resource:///org/gnome/shell/ui/status/volume.js';
import * as DBus from './dbus.js';

export class Guards {
    // reason: shown by GNOME when something else wants to suspend or shut down
    constructor({log = () => {}, reason = 'Remote session in progress'} = {}) {
        this._reason = reason;
        this._log = log;
        this._inhibitFd = null;
        this._sessionCookie = 0;
        this._mutedSink = null;
        this._wasMuted = false;
    }

    async start({mute, ignoreLid}) {
        const gen = this._gen = (this._gen ?? 0) + 1; // stop() bumps it: late replies are undone
        if (mute)
            this._mute();
        const what = ignoreLid ? 'sleep:handle-lid-switch' : 'sleep';
        try {
            this._inhibitFd = await DBus.callForFd(Gio.DBus.system, 'org.freedesktop.login1',
                '/org/freedesktop/login1', 'org.freedesktop.login1.Manager', 'Inhibit',
                new GLib.Variant('(ssss)', [what, 'Desk Curtain', this._reason, 'block']),
                new GLib.VariantType('(h)'));
            if (gen !== this._gen) {
                this._inhibitFd.close(null);
                this._inhibitFd = null;
            }
        } catch (e) {
            this._log(`logind inhibit failed: ${e.message}`);
        }
        try {
            const [cookie] = (await DBus.call(Gio.DBus.session, 'org.gnome.SessionManager',
                '/org/gnome/SessionManager', 'org.gnome.SessionManager', 'Inhibit',
                new GLib.Variant('(susu)', ['desk-curtain', 0, this._reason, 8 /* idle */]),
                new GLib.VariantType('(u)'))).deepUnpack();
            this._sessionCookie = cookie;
            if (gen !== this._gen)
                await this._uninhibitSession();
        } catch (e) {
            this._log(`session idle inhibit failed: ${e.message}`);
        }
    }

    async stop() {
        this._gen = (this._gen ?? 0) + 1;
        this._unmute();
        try {
            this._inhibitFd?.close(null);
        } catch {}
        this._inhibitFd = null;
        await this._uninhibitSession();
    }

    async _uninhibitSession() {
        if (this._sessionCookie) {
            const cookie = this._sessionCookie;
            this._sessionCookie = 0;
            try {
                await DBus.call(Gio.DBus.session, 'org.gnome.SessionManager', '/org/gnome/SessionManager',
                    'org.gnome.SessionManager', 'Uninhibit', new GLib.Variant('(u)', [cookie]));
            } catch (e) {
                this._log(`session uninhibit failed: ${e.message}`);
            }
        }
    }

    // Remembers the sink it muted: the default one may change during the session.
    _mute() {
        const sink = Volume.getMixerControl().get_default_sink();
        if (!sink)
            return;
        this._mutedSink = sink;
        this._wasMuted = sink.is_muted;
        if (!sink.is_muted)
            sink.change_is_muted(true);
    }

    _unmute() {
        if (this._mutedSink && !this._wasMuted)
            this._mutedSink.change_is_muted(false);
        this._mutedSink = null;
    }
}
