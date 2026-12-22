// SPDX-License-Identifier: GPL-2.0-or-later
// Configuration of gnome-remote-desktop and power settings, with the user's original values
// kept in our own 'saved-original' key so that disabling the extension puts them back.
//
// Settings objects are adapters with get(key)/set(key, value) (see wrapSettings in
// platform.js); side effects (files, processes, keyring) are injected so the
// logic is unit-tested without a session.

const RDP_KEYS = ['screen-share-mode', 'view-only', 'port', 'negotiate-port', 'enable'];
const RDP_PORT = 3389;

function readSaved(own) {
    const raw = own.get('saved-original');
    return raw ? JSON.parse(raw) : {};
}

function writeSaved(own, saved) {
    own.set('saved-original', Object.keys(saved).length ? JSON.stringify(saved) : '');
}

// gnome-remote-desktop (user mode, "Desktop Sharing") set up for the extend mode.
export class GrdConfig {
    constructor({rdp, own, certDir, fileExists, run, storeSecret}) {
        Object.assign(this, {_rdp: rdp, _own: own, _certDir: certDir,
            _fileExists: fileExists, _run: run, _storeSecret: storeSecret});
    }

    // Save the user's values once, then switch to ours.
    async apply() {
        const saved = readSaved(this._own);
        if (!saved.rdp) {
            saved.rdp = Object.fromEntries(RDP_KEYS.map(k => [k, this._rdp.get(k)]));
            writeSaved(this._own, saved);
        }
        await this._ensureCertificate();
        this._rdp.set('screen-share-mode', 'extend');
        this._rdp.set('view-only', false);
        this._rdp.set('port', RDP_PORT);
        this._rdp.set('negotiate-port', true);
        this._rdp.set('enable', this._own.get('remote-enabled'));
        if (this._own.get('remote-enabled'))
            await this._startService();
    }

    // The user-mode daemon is what listens; on a fresh machine it is neither enabled nor running.
    async _startService() {
        await this._run(['systemctl', '--user', 'enable', '--now', 'gnome-remote-desktop.service']);
    }

    async restore() {
        const saved = readSaved(this._own);
        if (!saved.rdp)
            return;
        for (const [k, v] of Object.entries(saved.rdp))
            this._rdp.set(k, v);
        delete saved.rdp;
        writeSaved(this._own, saved);
    }

    async setCredentials(username, password) {
        await this._storeSecret(username, password);
        this._own.set('rdp-username', username);
        await this._run(['systemctl', '--user', 'try-restart', 'gnome-remote-desktop.service']);
    }

    async setEnabled(enabled) {
        this._own.set('remote-enabled', enabled);
        this._rdp.set('enable', enabled);
        if (enabled)
            await this._startService();
    }

    // RDP needs a TLS certificate; make a self-signed one unless the user already has any.
    async _ensureCertificate() {
        const cert = this._rdp.get('tls-cert'), key = this._rdp.get('tls-key');
        if (cert && key && this._fileExists(cert) && this._fileExists(key))
            return;
        const newCert = `${this._certDir}/rdp-tls.crt`, newKey = `${this._certDir}/rdp-tls.key`;
        await this._run(['mkdir', '-p', this._certDir]);
        await this._run(['openssl', 'req', '-x509', '-newkey', 'rsa:4096', '-sha256', '-days', '3650',
            '-nodes', '-subj', '/CN=gnome-remote-desktop', '-keyout', newKey, '-out', newCert]);
        this._rdp.set('tls-cert', newCert);
        this._rdp.set('tls-key', newKey);
    }
}

const POWER_KEY = 'sleep-inactive-ac-type';

// Automatic suspend while on AC power.
export class PowerConfig {
    constructor({power, own}) {
        this._power = power;
        this._own = own;
    }

    apply(noSuspendOnAc) {
        if (!noSuspendOnAc) {
            this.restore();
            return;
        }
        const saved = readSaved(this._own);
        if (!saved.power) {
            saved.power = {[POWER_KEY]: this._power.get(POWER_KEY)};
            writeSaved(this._own, saved);
        }
        this._power.set(POWER_KEY, 'nothing');
    }

    restore() {
        const saved = readSaved(this._own);
        if (!saved.power)
            return;
        this._power.set(POWER_KEY, saved.power[POWER_KEY]);
        delete saved.power;
        writeSaved(this._own, saved);
    }
}
