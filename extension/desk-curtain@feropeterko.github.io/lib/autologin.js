// SPDX-License-Identifier: GPL-2.0-or-later
// Turn GDM automatic login on/off through the polkit-protected helper from the package.
import * as Platform from './platform.js';

export const HELPER = '/usr/libexec/desk-curtain-helper';

export function setAutologin(enabled) {
    return Platform.run(['pkexec', HELPER, enabled ? 'enable' : 'disable']);
}
