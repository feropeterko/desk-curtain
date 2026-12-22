// SPDX-License-Identifier: GPL-2.0-or-later
// Argument parsing for desk-curtain-ctl (pure, unit-tested).
// Keys `set` may change, with their GVariant types.
export const SETTABLE = {
    'remote-enabled': 'b', 'blank-timeout': 'u', 'mute-audio': 'b',
    'ignore-lid-in-session': 'b', 'no-suspend-on-ac': 'b', 'draw-cursor': 'b',
};

export const USAGE = `Usage:
  desk-curtain-ctl status
  desk-curtain-ctl set-credentials <user>         (password is read from standard input)
  desk-curtain-ctl set <key> <value>              keys: ${Object.keys(SETTABLE).join(', ')}
Automatic login is changed in the preferences window (needs an administrator password).`;

// -> {cmd, ...} or {error: text}
export function parseArgs(argv) {
    const [cmd, ...rest] = argv;
    if (cmd === 'status' && rest.length === 0)
        return {cmd};
    if (cmd === 'set-credentials' && rest.length === 1 && rest[0])
        return {cmd, user: rest[0]};
    if (cmd === 'set' && rest.length === 2) {
        if (!(rest[0] in SETTABLE))
            return {error: `unknown or read-only key: ${rest[0]}`};
        return {cmd, key: rest[0], value: rest[1]};
    }
    return {error: USAGE};
}

// -> value, or null if the text does not fit the type
export function parseValue(type, text) {
    if (type === 'b') {
        if (['true', 'yes', '1', 'on'].includes(text))
            return true;
        if (['false', 'no', '0', 'off'].includes(text))
            return false;
        return null;
    }
    if (type === 'u')
        return /^\d+$/.test(text) ? Number(text) : null;
    return null;
}
