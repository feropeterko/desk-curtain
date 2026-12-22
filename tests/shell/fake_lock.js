// SPDX-License-Identifier: GPL-2.0-or-later
// FakeLock with the real GNOME AuthPrompt; GDM/PAM is stubbed (no real password attempt).
import {sleep, check, fakePhysical} from './util.js';

export async function run(lib) {
    fakePhysical();
    const {FakeLock} = await import(`${lib}/fakeLock.js`);
    let ok = 0;
    const logs = [];
    const fl = new FakeLock({blankTimeoutSec: 600, onPasswordOk: () => ok++, log: m => logs.push(m)});
    const never = () => new Promise(() => {});
    fl._gdmClient = {set_enabled_extensions() {}, open_reauthentication_channel: never, get_user_verifier: never};
    fl.show();
    const answers = [];
    const ask = () => {
        const p = fl._authPrompt;
        p._userVerifier.answerQuery = (_s, text) => answers.push(text);
        p._userVerifier.emit('ask-question', 'gdm-password', 'Password: ', true);
        return p;
    };
    const type = s => [...s].forEach(ch => fl.inputText(ch));

    const Main = await import('resource:///org/gnome/shell/ui/main.js');
    const m = Main.layoutManager.monitors[0];
    check(!fl._pointer.visible, 'no local pointer until the mouse moves');
    fl.inputMotion(30, 20);
    await sleep(100);
    check(fl._pointer.visible && fl._pointer.mapped, 'local pointer shown');
    const [px, py] = fl._pointer.get_transformed_position();
    check(Math.abs(px - (m.x + m.width / 2 + 30)) < 3 && Math.abs(py - (m.y + m.height / 2 + 20)) < 3,
        `local pointer at ${px},${py}`);
    fl.inputMotion(99999, 0);
    const clip = fl._pointer.get_parent();
    check(clip.clip_to_allocation && clip.x === m.x && clip.width === m.width, 'clipped to the laptop');
    fl._build(); // monitors changed
    check(fl._pointer.visible, 'local pointer survives a rebuild');
    fl._blank();
    fl.inputMotion(-5, 0);
    check(!fl._blanked, 'motion wakes the screen');

    fl.inputKey('Click');
    check(fl._promptBox.visible, 'click shows the prompt');
    let p = ask();
    await sleep(50);
    const look = () => ({focus: p._entry.has_style_pseudo_class('focus'), caret: fl._caret.visible, x: fl._caret.x});
    const before = look();
    check(before.focus && before.caret, `entry must look focused: ${JSON.stringify(before)}`);
    type('spatne');
    await sleep(100);
    const after = look();
    check(after.x > before.x + 20, `caret follows the text: ${before.x} -> ${after.x}`);
    check(fl._bgManagers.length === 0, 'static backdrop, no live blur');
    fl.inputKey('Return');
    check(answers.join() === 'spatne', `first answer: ${answers}`);
    type('x'); // while verifying: ignored
    p._userVerifier.emit('verification-failed', 'gdm-password', true);
    ask();
    await sleep(50);
    type('dobrx');
    fl.inputKey('BackSpace');
    type('e');
    fl.inputKey('Return');
    check(answers[1] === 'dobre', `after a wrong password typing must work, got ${JSON.stringify(answers)}`);

    p._userVerifier.emit('verification-failed', 'gdm-password', true);
    ask();
    fl.inputKey('Escape');
    check(!fl._promptBox.visible && fl._clock.visible, 'escape returns to the clock');
    await sleep(50);
    check(!fl._caret.visible, 'no caret on the clock page');
    fl.inputText('a');
    check(fl._promptBox.visible && fl._authPrompt && fl._authPrompt !== p, 'new prompt after escape');
    p = ask();
    fl.inputKey('Return');
    check(answers[2] === 'a', `after escape: ${JSON.stringify(answers)}`);
    check(global.stage.get_key_focus() === null || !fl._root.contains(global.stage.get_key_focus()), 'focus stolen');
    p._userVerifier.emit('verification-complete', 'gdm-password');
    await sleep(50);
    check(ok === 1, `password accepted ${ok}x`);
    fl.hide();
    return `ok fake_lock ${logs.join(' | ')}`;
}
