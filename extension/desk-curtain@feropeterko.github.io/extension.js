// SPDX-License-Identifier: GPL-2.0-or-later
// Desk Curtain - GNOME Shell extension entry point.
//
// Wires the parts together: RemoteWatcher reports RDP sessions, StateMachine decides what has
// to happen and in which order, and the `effects` below carry it out. See docs/ARCHITECTURE.md.
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import {ExtensionState} from 'resource:///org/gnome/shell/misc/extensionUtils.js';

import {StateMachine, State} from './lib/stateMachine.js';
import {GrdConfig, PowerConfig} from './lib/config.js';
import * as Platform from './lib/platform.js';
import * as Monitors from './lib/monitors.js';
import {FakeLock} from './lib/fakeLock.js';
import {InputRouter} from './lib/inputRouter.js';
import {WindowMover} from './lib/windowMover.js';
import {Guards} from './lib/guards.js';
import {RemoteWatcher} from './lib/remoteWatcher.js';
import {RemoteCursor} from './lib/remoteCursor.js';
import {makePrimary} from './lib/primaryMonitor.js';
import {setAutologin} from './lib/autologin.js';

const VIRTUAL_MONITOR_WAIT_MS = 5000;
// Exists once this login has been locked; lives in XDG_RUNTIME_DIR.
const AUTOLOCK_MARKER = 'desk-curtain-autolocked';

// GNOME "rebases" extensions: disabling or locking can call disable() and enable() on an
// extension that stays ACTIVE. Such a temporary disable must not end a remote session or
// revert settings, so the extension simply keeps running through it.
function isTemporaryDisable(uuid) {
    return Main.extensionManager.lookup(uuid)?.state === ExtensionState.ACTIVE;
}

export default class DeskCurtainExtension extends Extension {
    enable() {
        if (this._keptRunning) {
            this._keptRunning = false;
            return;
        }
        const log = msg => console.log(`[desk-curtain] ${msg}`);
        this._log = log;
        this._settings = this.getSettings();

        // Autologin: lock once per login, before anything of the session can show.
        // A marker in the runtime dir (cleared at logout/reboot) makes this independent of timing.
        const marker = GLib.build_filenamev([GLib.get_user_runtime_dir(), AUTOLOCK_MARKER]);
        if (this._settings.get_boolean('autologin') && !GLib.file_test(marker, GLib.FileTest.EXISTS)) {
            log('first start of this login with autologin: locking immediately');
            Main.screenShield.lock(false);
        }
        try {
            GLib.file_set_contents(marker, '');
        } catch {}

        const own = Platform.wrapSettings(this._settings);
        this._grd = new GrdConfig({
            rdp: Platform.wrapSettings(new Gio.Settings({schema_id: 'org.gnome.desktop.remote-desktop.rdp'})),
            own, certDir: Platform.certDir(), fileExists: Platform.fileExists,
            run: Platform.run, storeSecret: Platform.storeSecret,
        });
        this._power = new PowerConfig({
            power: Platform.wrapSettings(new Gio.Settings({schema_id: 'org.gnome.settings-daemon.plugins.power'})),
            own,
        });
        this._grd.apply().catch(e => log(`configuring remote desktop failed: ${e.message}`));
        this._power.apply(this._settings.get_boolean('no-suspend-on-ac'));

        this._fakeLock = new FakeLock({
            blankTimeoutSec: this._settings.get_uint('blank-timeout'),
            onPasswordOk: () => this._sm.onLocalPasswordOk(),
            log,
        });
        this._input = new InputRouter({
            log,
            onLost: () => {
                const id = this._sm?.activeSession;
                if (id !== null && id !== undefined)
                    this._watcher.stopSession(id); // 'stopped' then engages the real lock first
            },
        });
        this._mover = new WindowMover({log});
        const _ = this.gettext.bind(this);
        this._guards = new Guards({log, reason: _('Remote session in progress')});
        this._cursor = new RemoteCursor({log});
        this._remoteActive = false;

        const effects = {
            showFakeLock: () => this._fakeLock.show(),
            hideFakeLock: () => this._fakeLock.hide(),
            unlockRealShield: () => Main.screenShield.deactivate(false),
            lockRealShield: () => {
                Main.screenShield.lock(false);
                if (!Main.screenShield.locked)
                    throw new Error('screen lock refused');
            },
            enterRemote: () => this._enterRemote(),
            leaveRemote: mode => this._leaveRemote(mode),
            stopRemoteSession: id => this._watcher.stopSession(id),
        };
        this._sm = new StateMachine(effects, Main.screenShield.locked ? State.LOCKED : State.UNLOCKED, log);
        this._shieldId = Main.screenShield.connect('locked-changed', () =>
            Main.screenShield.locked ? this._sm.onLocked() : this._sm.onUnlocked());
        this._watcher = new RemoteWatcher({
            onStarted: id => this._sm.onRemoteStarted(id),
            onStopped: id => this._sm.onRemoteStopped(id),
            log,
        });

        this._settingsIds = [
            this._settings.connect('changed::no-suspend-on-ac', () =>
                this._power.apply(this._settings.get_boolean('no-suspend-on-ac'))),
            this._settings.connect('changed::blank-timeout', () => {
                this._fakeLock.blankTimeoutSec = this._settings.get_uint('blank-timeout');
            }),
            this._settings.connect('changed::remote-enabled', () =>
                this._grd.setEnabled(this._settings.get_boolean('remote-enabled'))
                    .catch(e => log(`starting remote desktop failed: ${e.message}`))),
        ];
        log(`enabled (state ${this._sm.state})`);
    }

    // A remote session has started and the fake lock is up: grab input, move the work over.
    _enterRemote() {
        this._remoteActive = true;
        this._input.start(this._fakeLock);
        this._guards.start({
            mute: this._settings.get_boolean('mute-audio'),
            ignoreLid: this._settings.get_boolean('ignore-lid-in-session'),
        });
        // The virtual monitor appears shortly after the session handle.
        const tryMove = () => {
            const {virtual} = Monitors.classify();
            if (!virtual.length)
                return false;
            // Snapshot in today's layout (the one restore() sees again), then make the remote
            // monitor primary (top bar, dock, overview, notifications and dialogs follow it),
            // and only then move the windows: a layout change can move windows on its own.
            this._mover.snapshot();
            const {virtual: vc} = Monitors.connectors();
            const moveNow = () => {
                if (!this._remoteActive)
                    return;
                const {virtual: v} = Monitors.classify();
                if (v.length)
                    this._mover.moveAll(v[0]);
            };
            (vc ? makePrimary(vc, this._log) : Promise.resolve(false))
                .catch(e => this._log(`making the remote monitor primary failed: ${e.message}`))
                .finally(() => {
                    moveNow();
                    // second pass for windows that did not follow the first time
                    this._movePassId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1000, () => {
                        this._movePassId = 0;
                        moveNow();
                        return GLib.SOURCE_REMOVE;
                    });
                });
            this._cursor.start({draw: this._settings.get_boolean('draw-cursor')});
            return true;
        };
        if (!tryMove()) {
            this._monitorWaitId = Main.layoutManager.connect('monitors-changed', () => {
                if (tryMove())
                    this._stopMonitorWait();
            });
            this._monitorWaitTimeout = GLib.timeout_add(GLib.PRIORITY_DEFAULT, VIRTUAL_MONITOR_WAIT_MS, () => {
                this._monitorWaitTimeout = 0;
                this._log('no virtual monitor appeared');
                this._stopMonitorWait();
                return GLib.SOURCE_REMOVE;
            });
        }
    }

    _stopMonitorWait() {
        if (this._monitorWaitId)
            Main.layoutManager.disconnect(this._monitorWaitId);
        this._monitorWaitId = 0;
        if (this._monitorWaitTimeout)
            GLib.source_remove(this._monitorWaitTimeout);
        this._monitorWaitTimeout = 0;
    }

    // Undo _enterRemote(). Safe to call more than once.
    _leaveRemote(mode) {
        // 'keep-input': the real lock failed, the fake lock stays and must still get the password
        if (mode !== 'keep-input')
            this._input.stop();
        if (!this._remoteActive)
            return;
        this._remoteActive = false;
        if (this._movePassId)
            GLib.source_remove(this._movePassId);
        this._movePassId = 0;
        this._cursor.stop();
        this._stopMonitorWait();
        this._guards.stop();
        // Physical monitor primary again first (Mutter would also fall back to it once the
        // virtual one disappears), then windows back: workspaces exist only on the primary.
        const mover = this._mover, log = this._log;
        const restore = () => {
            const {physical} = Monitors.classify();
            mover.restore(physical[0] ?? 0, physical.length || 1);
        };
        const {physical: pc} = Monitors.connectors();
        (pc ? makePrimary(pc, log) : Promise.resolve(false))
            .catch(e => log(`making the physical monitor primary again failed: ${e.message}`))
            .finally(restore);
    }

    disable() {
        if (this._sm && isTemporaryDisable(this.uuid)) {
            this._log('temporary disable by GNOME (extension order rebase): keeping state');
            this._keptRunning = true;
            return;
        }
        this._log?.('disabling');
        this._sm?.onDisable(); // locks first if a remote session is active
        const stillCovering = this._sm?.state === State.REMOTE; // real lock failed
        this._watcher?.destroy();
        if (this._shieldId)
            Main.screenShield.disconnect(this._shieldId);
        this._settingsIds?.forEach(id => this._settings.disconnect(id));
        if (!stillCovering) {
            this._fakeLock?.hide();
            this._leaveRemote?.();
        } else {
            this._log('real lock failed: leaving the fake lock and input grab in place');
            const fakeLock = this._fakeLock, input = this._input;
            fakeLock._onPasswordOk = () => {
                input.stop();
                fakeLock.hide();
            };
        }
        // Give back the original remote desktop and power settings (also at logout; enable()
        // applies them again at the next login).
        this._grd?.restore().catch(e => this._log(`restoring remote desktop failed: ${e.message}`));
        this._power?.restore();
        const settings = this._settings;
        const turnedOff = Main.extensionManager.lookup(this.uuid)?.enabled === false;
        if (turnedOff && settings?.get_boolean('autologin')) {
            setAutologin(false)
                .then(() => settings.set_boolean('autologin', false))
                .catch(e => console.log(`[desk-curtain] turning off automatic login failed: ${e.message}`));
        }
        this._cursor?.stop();
        this._sm = this._watcher = this._input = this._mover = this._guards = this._cursor = null;
        if (!stillCovering)
            this._fakeLock = null;
        this._grd = this._power = this._settings = null;
        this._shieldId = 0;
        this._settingsIds = null;
    }
}
