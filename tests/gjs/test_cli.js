// SPDX-License-Identifier: GPL-2.0-or-later
import {parseArgs, parseValue} from '../../cli/args.js';
import {eq} from './assert.js';

export function test_parse_commands() {
    eq(parseArgs(['status']), {cmd: 'status'});
    eq(parseArgs(['set-credentials', 'alice']), {cmd: 'set-credentials', user: 'alice'});
    eq(parseArgs(['set', 'blank-timeout', '120']), {cmd: 'set', key: 'blank-timeout', value: '120'});
}

export function test_parse_errors() {
    eq(parseArgs([]).error !== undefined, true);
    eq(parseArgs(['set-credentials']).error !== undefined, true);
    eq(parseArgs(['set', 'autologin', 'true']).error !== undefined, true, 'autologin needs root: not settable here');
    eq(parseArgs(['set', 'saved-original', 'x']).error !== undefined, true, 'internal key');
    eq(parseArgs(['frobnicate']).error !== undefined, true);
}

export function test_parse_value_by_type() {
    eq(parseValue('b', 'true'), true);
    eq(parseValue('b', 'no'), false);
    eq(parseValue('u', '60'), 60);
    eq(parseValue('u', '-1'), null);
    eq(parseValue('b', 'maybe'), null);
}
