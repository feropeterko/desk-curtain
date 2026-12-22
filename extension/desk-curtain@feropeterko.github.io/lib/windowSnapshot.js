// SPDX-License-Identifier: GPL-2.0-or-later
// Pure logic: remember where windows were before moving them to the virtual monitor,
// and plan how to put them back. Windows are plain objects:
//   {id, monitor, rect: {x, y, w, h}, maximized, minimized, workspace}

// -> Map id -> copy of the window object
export function takeSnapshot(windows) {
    const snap = new Map();
    for (const win of windows)
        snap.set(win.id, {...win, rect: {...win.rect}});
    return snap;
}

// -> [{id, monitor, rect or null, maximized, minimized, workspace}]
// physicalMonitor: monitor index to use for new windows and for windows whose monitor is gone.
// physicalMonitorCount: monitors with index < count are physical (default: up to physicalMonitor).
export function planRestore(snapshot, currentWindows, physicalMonitor, physicalMonitorCount = physicalMonitor + 1) {
    const plan = [];
    for (const cur of currentWindows) {
        const old = snapshot.get(cur.id);
        if (!old) {
            plan.push({id: cur.id, monitor: physicalMonitor, rect: null,
                maximized: cur.maximized, minimized: cur.minimized, workspace: cur.workspace});
            continue;
        }
        const monitorOk = old.monitor < physicalMonitorCount;
        plan.push({
            id: cur.id,
            monitor: monitorOk ? old.monitor : physicalMonitor,
            rect: monitorOk ? {...old.rect} : null,
            maximized: old.maximized,
            minimized: old.minimized,
            workspace: old.workspace,
        });
    }
    return plan;
}
