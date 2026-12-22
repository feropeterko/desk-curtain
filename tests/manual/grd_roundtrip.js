// SPDX-License-Identifier: GPL-2.0-or-later
// gjs -m tests/manual/grd_roundtrip.js — S1: apply() then restore() against the real settings.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {GrdConfig} from '../../extension/desk-curtain@feropeterko.github.io/lib/config.js';
import * as P from '../../extension/desk-curtain@feropeterko.github.io/lib/platform.js';

const here = GLib.path_get_dirname(GLib.filename_from_uri(import.meta.url)[0]);
const src = Gio.SettingsSchemaSource.new_from_directory(
    GLib.build_filenamev([here, '../../extension/desk-curtain@feropeterko.github.io/schemas']),
    Gio.SettingsSchemaSource.get_default(), false);
const own = P.wrapSettings(new Gio.Settings({settings_schema: src.lookup('org.gnome.shell.extensions.desk-curtain', false)}));
const rdp = P.wrapSettings(new Gio.Settings({schema_id: 'org.gnome.desktop.remote-desktop.rdp'}));
const cfg = new GrdConfig({rdp, own, certDir: P.certDir(), fileExists: P.fileExists, run: P.run, storeSecret: P.storeSecret});
print('before :', rdp.get('screen-share-mode'), rdp.get('port'));
await cfg.apply();
Gio.Settings.sync();
print('applied:', rdp.get('screen-share-mode'), rdp.get('port'));
await cfg.restore();
Gio.Settings.sync();
print('restored:', rdp.get('screen-share-mode'), rdp.get('port'), 'saved=', JSON.stringify(own.get('saved-original')));
