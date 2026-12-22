// SPDX-License-Identifier: GPL-2.0-or-later
// Which Shell monitors are physical and which is the virtual monitor created for RDP.
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

function metaMonitors() {
    try {
        return global.backend.get_monitor_manager().get_monitors();
    } catch {
        return [];
    }
}

function isVirtual(metaMonitor) {
    if (typeof metaMonitor.is_virtual === 'function')
        return metaMonitor.is_virtual();
    return metaMonitor.get_connector().startsWith('Meta-');
}

// Rectangles {x, y} of the virtual (RDP) monitors.
function virtualOrigins() {
    const out = [];
    for (const m of metaMonitors()) {
        if (!isVirtual(m))
            continue;
        const lm = m.get_logical_monitor?.();
        const r = lm?.get_layout?.();
        if (r)
            out.push({x: r.x, y: r.y});
    }
    return out;
}

// Shell (layoutManager) monitor indices split into physical and virtual.
export function classify() {
    const virt = virtualOrigins();
    const physical = [], virtual = [];
    const metaVirtCount = metaMonitors().filter(isVirtual).length;
    Main.layoutManager.monitors.forEach((m, i) => {
        const isV = virt.length
            ? virt.some(v => v.x === m.x && v.y === m.y)
            // fallback when logical layout is not introspectable: virtual monitors are appended last
            : i >= Main.layoutManager.monitors.length - metaVirtCount;
        (isV ? virtual : physical).push(i);
    });
    return {physical, virtual};
}

// Meta.Backlight of the laptop panel, or null.
export function builtinBacklight() {
    for (const m of metaMonitors()) {
        if (!isVirtual(m) && m.is_builtin?.())
            return m.get_backlight?.() ?? null;
    }
    return null;
}

// Connector names (as DisplayConfig knows them) of the first virtual and the first physical
// monitor (built-in preferred).
export function connectors() {
    const all = metaMonitors();
    const virt = all.find(isVirtual);
    const phys = all.find(m => !isVirtual(m) && m.is_builtin?.()) ?? all.find(m => !isVirtual(m));
    return {virtual: virt?.get_connector() ?? null, physical: phys?.get_connector() ?? null};
}
