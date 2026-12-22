// SPDX-License-Identifier: GPL-2.0-or-later
import {decodeLine, layoutFromSources} from '../../extension/desk-curtain@feropeterko.github.io/lib/protocol.js';
import {eq} from './assert.js';

export function test_decode_text_utf8() {
    // 'žluť' base64 of UTF-8, produced by inputd/protocol.py
    eq(decodeLine('T xb5sdcWl'), ['text', 'žluť']);
}

export function test_decode_keys_and_activity() {
    eq(decodeLine('K Return'), ['key', 'Return']);
    eq(decodeLine('K BackSpace'), ['key', 'BackSpace']);
    eq(decodeLine('A'), ['activity', null]);
    eq(decodeLine('K Click'), ['key', 'Click']);
}

export function test_decode_garbage_is_null() {
    eq(decodeLine('K Delete'), null);
    eq(decodeLine('X'), null);
    eq(decodeLine(''), null);
}

export function test_layout_from_sources() {
    eq(layoutFromSources([['xkb', 'cz']], [], []), {layout: 'cz', variant: '', options: ''});
    eq(layoutFromSources([['xkb', 'cz+qwerty'], ['xkb', 'us']], [['xkb', 'us']], ['grp:alt_shift_toggle', 'caps:none']),
        {layout: 'us', variant: '', options: 'grp:alt_shift_toggle,caps:none'});
    eq(layoutFromSources([['ibus', 'anthy'], ['xkb', 'de+nodeadkeys']], [], []),
        {layout: 'de', variant: 'nodeadkeys', options: ''});
    eq(layoutFromSources([], [], []), {layout: 'us', variant: '', options: ''});
}

export function test_decode_motion() {
    eq(decodeLine('M 5 -3'), ['motion', [5, -3]]);
    eq(decodeLine('M 5'), null);
    eq(decodeLine('M a b'), null);
}
