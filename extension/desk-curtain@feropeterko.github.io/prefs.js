// SPDX-License-Identifier: GPL-2.0-or-later
// Preferences window. Runs in its own GTK process, not in GNOME Shell.
import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {GrdConfig} from './lib/config.js';
import {call} from './lib/dbus.js';
import * as Platform from './lib/platform.js';
import {setAutologin} from './lib/autologin.js';

const MIN_PASSWORD_LENGTH = 8;

// [seconds, label]; _ is the extension's gettext
const blankChoices = _ => [
    [30, _('30 seconds')], [60, _('1 minute')], [120, _('2 minutes')],
    [300, _('5 minutes')], [600, _('10 minutes')],
];

// Warns while the extension is off: RDP connections work then too, but nothing hides the screen.
function addOffBanner(page, uuid, _, toast) {
    const ACTIVE = 1; // ExtensionState of GNOME Shell
    const IFACE = 'org.gnome.Shell.Extensions', PATH = '/org/gnome/Shell';
    const bus = Gio.DBus.session;
    const banner = new Adw.Banner({
        title: _('Desk Curtain is off. The screen stays visible during remote sessions.'),
        button_label: _('_Turn on'),
    });
    const update = info => {
        const state = info.state?.deepUnpack();
        if (state !== undefined)
            banner.revealed = state !== ACTIVE;
    };
    banner.connect('button-clicked', async () => {
        try {
            const reply = await call(bus, 'org.gnome.Shell', PATH, IFACE, 'EnableExtension',
                new GLib.Variant('(s)', [uuid]));
            if (!reply.deepUnpack()[0])
                throw new Error('refused by GNOME Shell');
        } catch (e) {
            console.error(`desk-curtain: turning on failed: ${e.message}`);
            toast(_('Turning on failed. Try the Extensions app.'));
        }
    });
    const id = bus.signal_subscribe('org.gnome.Shell', IFACE, 'ExtensionStateChanged', PATH, uuid,
        Gio.DBusSignalFlags.NONE, (_bus, _sender, _path, _iface, _signal, params) =>
            update(params.deepUnpack()[1]));
    page.connect('destroy', () => bus.signal_unsubscribe(id));
    call(bus, 'org.gnome.Shell', PATH, IFACE, 'GetExtensionInfo', new GLib.Variant('(s)', [uuid]))
        .then(reply => update(reply.deepUnpack()[0]))
        .catch(e => console.error(`desk-curtain: reading the extension state failed: ${e.message}`));
    page.set_banner(banner);
}

// IPv4 addresses of this computer.
function localAddresses() {
    try {
        const [, out] = GLib.spawn_command_line_sync('hostname -I');
        return new TextDecoder().decode(out).trim().split(/\s+/).filter(a => a && !a.includes(':'));
    } catch {
        return [];
    }
}

export default class DeskCurtainPrefs extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const _ = this.gettext.bind(this);
        const settings = this.getSettings();
        const rdp = new Gio.Settings({schema_id: 'org.gnome.desktop.remote-desktop.rdp'});
        const grd = new GrdConfig({
            rdp: Platform.wrapSettings(rdp), own: Platform.wrapSettings(settings),
            certDir: Platform.certDir(), fileExists: Platform.fileExists,
            run: Platform.run, storeSecret: Platform.storeSecret,
        });
        const toast = text => window.add_toast(new Adw.Toast({title: text, timeout: 4}));
        const page = new Adw.PreferencesPage();
        addOffBanner(page, this.uuid, _, toast);
        window.add(page);
        window.set_default_size(560, 760);

        // --- Status ---
        const status = new Adw.PreferencesGroup({title: _('Status')});
        page.add(status);
        const enabledRow = new Adw.SwitchRow({title: _('Remote access')});
        settings.bind('remote-enabled', enabledRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        status.add(enabledRow);
        const addrRow = new Adw.ActionRow({title: _('Address to connect to')});
        const updateAddr = () => {
            const port = rdp.get_value('port').deepUnpack();
            const addrs = localAddresses();
            addrRow.subtitle = addrs.length ? addrs.map(a => `${a}:${port}`).join(', ') : `port ${port}`;
        };
        rdp.connect('changed::port', updateAddr);
        updateAddr();
        addrRow.subtitle_selectable = true;
        status.add(addrRow);

        // --- RDP credentials ---
        const creds = new Adw.PreferencesGroup({
            title: _('RDP credentials'),
            description: _('User name and password to enter in the remote desktop client.'),
        });
        page.add(creds);
        const userRow = new Adw.EntryRow({title: _('User name'),
            text: settings.get_string('rdp-username') || GLib.get_user_name()});
        creds.add(userRow);
        const passRow = new Adw.PasswordEntryRow({title: _('New password'), show_apply_button: true});
        passRow.connect('apply', async () => {
            const user = userRow.text.trim(), pass = passRow.text;
            if (!user || pass.length < MIN_PASSWORD_LENGTH) {
                toast(_('Enter a user name and a password of at least 8 characters'));
                return;
            }
            try {
                await grd.setCredentials(user, pass);
                passRow.text = '';
                toast(_('Credentials saved'));
            } catch (e) {
                toast(`${_('Saving failed')}: ${e.message}`);
            }
        });
        creds.add(passRow);

        // --- During a remote session ---
        // draw-cursor is left out on purpose: without it there is no pointer (see README)
        const session = new Adw.PreferencesGroup({title: _('During a remote session')});
        page.add(session);
        const choices = blankChoices(_);
        const blankRow = new Adw.ComboRow({
            title: _('Blank the lock screen after'),
            model: Gtk.StringList.new(choices.map(c => c[1])),
        });
        const curBlank = settings.get_uint('blank-timeout');
        blankRow.selected = Math.max(0, choices.findIndex(c => c[0] === curBlank));
        blankRow.connect('notify::selected', () =>
            settings.set_uint('blank-timeout', choices[blankRow.selected][0]));
        session.add(blankRow);
        for (const [key, title] of [
            ['mute-audio', _('Mute the speakers')],
            ['ignore-lid-in-session', _('Ignore closing the lid')],
        ]) {
            const row = new Adw.SwitchRow({title});
            settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
            session.add(row);
        }

        // --- Power saving ---
        const power = new Adw.PreferencesGroup({title: _('Power saving (outside a remote session)')});
        page.add(power);
        const acRow = new Adw.SwitchRow({title: _('Do not suspend on AC power')});
        settings.bind('no-suspend-on-ac', acRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        power.add(acRow);

        // --- After a restart ---
        const boot = new Adw.PreferencesGroup({title: _('After a restart')});
        page.add(boot);
        const autoRow = new Adw.SwitchRow({
            title: _('Log in automatically and lock'),
            subtitle: _('The computer logs in by itself after booting and locks at once, so you can connect ' +
                'after a restart too. The keyring (saved passwords) stays locked: store the Wi-Fi ' +
                'password for all users.'),
            active: settings.get_boolean('autologin'),
        });
        let reverting = false; // set while the switch is put back after a failure
        autoRow.connect('notify::active', async () => {
            if (reverting)
                return;
            const want = autoRow.active;
            autoRow.sensitive = false;
            try {
                await setAutologin(want);
                settings.set_boolean('autologin', want);
                toast(want ? _('Automatic login turned on') : _('Automatic login turned off'));
            } catch {
                reverting = true;
                autoRow.active = !want;
                reverting = false;
                toast(_('The change failed or was cancelled'));
            } finally {
                autoRow.sensitive = true;
            }
        });
        boot.add(autoRow);
    }
}
