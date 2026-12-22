// SPDX-License-Identifier: GPL-2.0-or-later
// Moves the user's windows to the virtual (RDP) monitor and back.
import Meta from 'gi://Meta';

import {takeSnapshot, planRestore} from './windowSnapshot.js';

const {NORMAL, DIALOG, MODAL_DIALOG, UTILITY} = Meta.WindowType;

// Windows of applications, as opposed to the desktop, docks and menus. Dialogs count too: one without
// a parent would stay behind under the lock screen. Those attached to their parent move with it.
function appWindows() {
    return global.display.list_all_windows().filter(w =>
        [NORMAL, DIALOG, MODAL_DIALOG, UTILITY].includes(w.get_window_type()) &&
        !w.is_override_redirect() && !w.is_attached_dialog() &&
        (!w.is_skip_taskbar() || w.get_transient_for()));
}

// Meta.Window -> the plain object windowSnapshot.js works with.
function describe(w) {
    const r = w.get_frame_rect();
    return {
        id: w.get_id(),
        monitor: w.get_monitor(),
        rect: {x: r.x, y: r.y, w: r.width, h: r.height},
        maximized: w.is_maximized() ? 1 : 0,
        minimized: w.minimized,
        workspace: w.get_workspace()?.index() ?? -1,
    };
}

export class WindowMover {
    constructor({log = () => {}} = {}) {
        this._log = log;
        this._snapshot = null;
    }

    // Remember where windows are, in the layout that restore() will see again.
    snapshot() {
        this._snapshot = takeSnapshot(appWindows().map(describe));
    }

    moveAll(virtualMonitor) {
        const wins = appWindows();
        let moved = 0;
        for (const w of wins) {
            if (w.get_monitor() === virtualMonitor)
                continue;
            try {
                w.move_to_monitor(virtualMonitor);
                moved++;
            } catch (e) {
                this._log(`moving window failed: ${e.message}`);
            }
        }
        const left = wins.filter(w => w.get_monitor() !== virtualMonitor)
            .map(w => `${w.get_wm_class() ?? '?'}@${w.get_monitor()}`);
        this._log(`moved ${moved} of ${wins.length} windows to monitor ${virtualMonitor}` +
            (left.length ? `; not there: ${left.join(', ')}` : ''));
    }

    // Put the windows back where snapshot() saw them; new ones go to physicalMonitor.
    restore(physicalMonitor, physicalMonitorCount) {
        if (!this._snapshot)
            return;
        const wins = appWindows();
        const byId = new Map(wins.map(w => [w.get_id(), w]));
        for (const p of planRestore(this._snapshot, wins.map(describe), physicalMonitor, physicalMonitorCount)) {
            const w = byId.get(p.id);
            try {
                if (w.get_monitor() !== p.monitor)
                    w.move_to_monitor(p.monitor);
                // with workspaces only on the primary monitor, the trip lost the workspace
                const nWs = global.workspace_manager.get_n_workspaces();
                if (p.workspace >= 0 && p.workspace < nWs && !w.is_on_all_workspaces() &&
                    w.get_workspace()?.index() !== p.workspace)
                    w.change_workspace_by_index(p.workspace, false);
                if (p.rect && !p.maximized) {
                    if (w.is_maximized())
                        w.unmaximize();
                    w.move_resize_frame(true, p.rect.x, p.rect.y, p.rect.w, p.rect.h);
                } else if (p.maximized && !w.is_maximized()) {
                    w.maximize();
                }
            } catch (e) {
                this._log(`restoring window failed: ${e.message}`);
            }
        }
        this._snapshot = null;
        this._log(`restored ${wins.length} windows`);
    }
}
