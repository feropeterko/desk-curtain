// SPDX-License-Identifier: GPL-2.0-or-later
import {GrdConfig, PowerConfig} from '../../extension/desk-curtain@feropeterko.github.io/lib/config.js';
import {FakeSettings} from './fakes.js';
import {eq, ok} from './assert.js';

const RDP = () => new FakeSettings({
    'enable': true, 'screen-share-mode': 'mirror-primary', 'view-only': true, 'port': 3390,
    'negotiate-port': false, 'tls-cert': '/c.crt', 'tls-key': '/c.key',
});
const OWN = () => new FakeSettings({'saved-original': '', 'rdp-username': '', 'remote-enabled': true});

function grd({exists = true} = {}) {
    const rdp = RDP(), own = OWN(), runs = [], secrets = [];
    const cfg = new GrdConfig({
        rdp, own, certDir: '/certs',
        fileExists: () => exists,
        run: async argv => { runs.push(argv); },
        storeSecret: async (u, p) => { secrets.push([u, p]); },
    });
    return {cfg, rdp, own, runs, secrets};
}

export async function test_apply_saves_original_once() {
    const {cfg, rdp, own} = grd();
    await cfg.apply();
    eq(rdp.values['screen-share-mode'], 'extend');
    eq(rdp.values['view-only'], false);
    eq(rdp.values['port'], 3389);
    eq(rdp.values['negotiate-port'], true);
    const saved = JSON.parse(own.values['saved-original']);
    eq(saved.rdp, {'screen-share-mode': 'mirror-primary', 'view-only': true, 'port': 3390, 'negotiate-port': false, 'enable': true});
    rdp.values['view-only'] = true; // something changed later
    await cfg.apply();
    eq(JSON.parse(own.values['saved-original']).rdp['screen-share-mode'], 'mirror-primary', 'original kept');
}

export async function test_apply_generates_cert_when_missing() {
    const {cfg, rdp, runs} = grd({exists: false});
    await cfg.apply();
    ok(runs.some(a => a[0] === 'openssl' && a.includes('-x509') && a.includes('/certs/rdp-tls.crt') && a.includes('/certs/rdp-tls.key')), JSON.stringify(runs));
    eq(rdp.values['tls-cert'], '/certs/rdp-tls.crt');
    eq(rdp.values['tls-key'], '/certs/rdp-tls.key');
}

export async function test_apply_keeps_existing_cert() {
    const {cfg, rdp, runs} = grd({exists: true});
    await cfg.apply();
    eq(runs.filter(a => a[0] === 'openssl').length, 0);
    eq(rdp.values['tls-cert'], '/c.crt');
}

export async function test_restore_puts_back_and_clears() {
    const {cfg, rdp, own} = grd();
    await cfg.apply();
    await cfg.restore();
    eq(rdp.values['screen-share-mode'], 'mirror-primary');
    eq(rdp.values['view-only'], true);
    eq(rdp.values['port'], 3390);
    eq(rdp.values['negotiate-port'], false);
    eq(rdp.values['enable'], true);
    eq(own.values['saved-original'], '');
}

export async function test_restore_without_apply_is_noop() {
    const {cfg, rdp} = grd();
    await cfg.restore();
    eq(rdp.values['screen-share-mode'], 'mirror-primary');
}

export async function test_set_credentials() {
    const {cfg, own, runs, secrets} = grd();
    await cfg.setCredentials('alice', 's3cret');
    eq(secrets, [['alice', 's3cret']]);
    eq(own.values['rdp-username'], 'alice');
    ok(runs.some(a => a.join(' ') === 'systemctl --user try-restart gnome-remote-desktop.service'), JSON.stringify(runs));
    ok(!runs.some(a => a.includes('s3cret')), 'password must never appear on a command line');
}

export async function test_set_enabled() {
    const {cfg, rdp, own} = grd();
    cfg.setEnabled(false);
    eq(rdp.values['enable'], false);
    eq(own.values['remote-enabled'], false);
}

export function test_power_apply_and_restore_merge_with_rdp() {
    const power = new FakeSettings({'sleep-inactive-ac-type': 'suspend'});
    const own = OWN();
    own.values['saved-original'] = JSON.stringify({rdp: {port: 1}});
    const pc = new PowerConfig({power, own});
    pc.apply(true);
    eq(power.values['sleep-inactive-ac-type'], 'nothing');
    eq(JSON.parse(own.values['saved-original']), {rdp: {port: 1}, power: {'sleep-inactive-ac-type': 'suspend'}});
    pc.apply(false);
    eq(power.values['sleep-inactive-ac-type'], 'suspend');
    pc.apply(true);
    pc.restore();
    eq(power.values['sleep-inactive-ac-type'], 'suspend');
    eq(JSON.parse(own.values['saved-original']), {rdp: {port: 1}});
}

const START = 'systemctl --user enable --now gnome-remote-desktop.service';

export async function test_apply_starts_user_service_when_enabled() {
    // on a fresh machine nothing listens until the user-mode daemon runs
    const {cfg, runs} = grd();
    await cfg.apply();
    ok(runs.some(a => a.join(' ') === START), JSON.stringify(runs));
}

export async function test_apply_does_not_start_service_when_disabled() {
    const {cfg, own, runs} = grd();
    own.values['remote-enabled'] = false;
    await cfg.apply();
    ok(!runs.some(a => a.join(' ') === START), JSON.stringify(runs));
}

export async function test_set_enabled_starts_service() {
    const {cfg, runs} = grd();
    await cfg.setEnabled(true);
    ok(runs.some(a => a.join(' ') === START), JSON.stringify(runs));
}
