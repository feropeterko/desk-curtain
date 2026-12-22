// SPDX-License-Identifier: GPL-2.0-or-later
export function eq(actual, expected, msg = '') {
    const a = JSON.stringify(actual), e = JSON.stringify(expected);
    if (a !== e) throw new Error(`${msg} expected ${e}, got ${a}`);
}
export function ok(v, msg = 'expected truthy') {
    if (!v) throw new Error(msg);
}
