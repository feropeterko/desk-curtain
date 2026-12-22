// SPDX-License-Identifier: GPL-2.0-or-later
// Real implementations of the side effects injected into config.js and others.
// Usable from the Shell, the preferences window (GTK) and the command-line tool.
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Secret from 'gi://Secret';

// Gio.Settings -> the get/set adapter used by config.js, converting to the key's own type.
export function wrapSettings(settings) {
    return {
        get: key => settings.get_value(key).deepUnpack(),
        set: (key, value) => {
            const type = settings.get_value(key).get_type_string();
            settings.set_value(key, new GLib.Variant(type, value));
        },
    };
}

export const fileExists = path => GLib.file_test(path, GLib.FileTest.EXISTS);

// Run a command; rejects with its stderr if it fails.
export function run(argv) {
    return new Promise((resolve, reject) => {
        const proc = Gio.Subprocess.new(argv, Gio.SubprocessFlags.STDOUT_SILENCE | Gio.SubprocessFlags.STDERR_PIPE);
        proc.communicate_utf8_async(null, null, (p, res) => {
            try {
                const [, , stderr] = p.communicate_utf8_finish(res);
                if (p.get_successful())
                    resolve();
                else
                    reject(new Error(`${argv[0]} failed: ${stderr?.trim()}`));
            } catch (e) {
                reject(e);
            }
        });
    });
}

// gnome-remote-desktop (user mode) reads its RDP credentials from this keyring item:
// a GVariant a{sv} {'username': <s>, 'password': <s>} in text form.
const RDP_SCHEMA = new Secret.Schema('org.gnome.RemoteDesktop.RdpCredentials', Secret.SchemaFlags.NONE, {});

export function storeSecret(username, password) {
    const value = new GLib.Variant('a{sv}', {
        username: new GLib.Variant('s', username),
        password: new GLib.Variant('s', password),
    }).print(true);
    return new Promise((resolve, reject) => {
        Secret.password_store(RDP_SCHEMA, {}, Secret.COLLECTION_DEFAULT,
            'GNOME Remote Desktop RDP credentials', value, null, (_o, res) => {
                try {
                    Secret.password_store_finish(res);
                    resolve();
                } catch (e) {
                    reject(e);
                }
            });
    });
}

export const certDir = () => GLib.build_filenamev([GLib.get_user_data_dir(), 'gnome-remote-desktop', 'certificates']);
