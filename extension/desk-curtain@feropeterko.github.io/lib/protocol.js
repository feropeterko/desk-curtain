// SPDX-License-Identifier: GPL-2.0-or-later
// Pure helpers shared with desk-curtain-inputd (see inputd/protocol.py).
import GLib from 'gi://GLib';

const KEYS = new Set(['Return', 'BackSpace', 'Escape', 'Click']);

// One line from the inputd pipe (without the trailing newline) -> [kind, value] or null.
export function decodeLine(line) {
    if (line === 'A')
        return ['activity', null];
    if (line.startsWith('K ')) {
        const name = line.slice(2);
        return KEYS.has(name) ? ['key', name] : null;
    }
    if (line.startsWith('M ')) {
        const m = /^M (-?\d+) (-?\d+)$/.exec(line);
        return m ? ['motion', [Number(m[1]), Number(m[2])]] : null;
    }
    if (line.startsWith('T ')) {
        try {
            return ['text', new TextDecoder('utf-8', {fatal: true}).decode(GLib.base64_decode(line.slice(2)))];
        } catch {
            return null;
        }
    }
    return null;
}

// org.gnome.desktop.input-sources: sources a(ss), mru-sources a(ss), xkb-options as.
// The active source is the first MRU entry, else the first source. Non-xkb sources are skipped.
export function layoutFromSources(sources, mruSources, xkbOptions) {
    const pick = [...mruSources, ...sources].find(([type]) => type === 'xkb');
    const [layout, variant = ''] = pick ? pick[1].split('+') : ['us'];
    return {layout, variant, options: xkbOptions.join(',')};
}
