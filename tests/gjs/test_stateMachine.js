// SPDX-License-Identifier: GPL-2.0-or-later
import {StateMachine, State} from '../../extension/desk-curtain@feropeterko.github.io/lib/stateMachine.js';
import {eq} from './assert.js';

function recorder(throwOn = null) {
    const calls = [];
    const names = ['showFakeLock', 'hideFakeLock', 'unlockRealShield', 'lockRealShield',
        'enterRemote', 'leaveRemote', 'stopRemoteSession'];
    const fx = {calls};
    for (const n of names) {
        fx[n] = (...args) => {
            calls.push(args.length ? `${n}(${args.join(',')})` : n);
            if (n === throwOn) throw new Error(`boom in ${n}`);
        };
    }
    return fx;
}

function machine(initial, throwOn) {
    const fx = recorder(throwOn);
    const sm = new StateMachine(fx, initial);
    return {sm, fx};
}

export function test_remote_from_locked() {
    const {sm, fx} = machine(State.LOCKED);
    sm.onRemoteStarted('a');
    eq(fx.calls, ['showFakeLock', 'unlockRealShield', 'enterRemote']);
    eq(sm.state, State.REMOTE);
}

export function test_remote_from_unlocked() {
    const {sm, fx} = machine(State.UNLOCKED);
    sm.onRemoteStarted('a');
    eq(fx.calls, ['showFakeLock', 'enterRemote']);
    eq(sm.state, State.REMOTE);
}

export function test_local_password_ends_remote() {
    const {sm, fx} = machine(State.UNLOCKED);
    sm.onRemoteStarted('a');
    fx.calls.length = 0;
    sm.onLocalPasswordOk();
    eq(fx.calls, ['stopRemoteSession(a)', 'leaveRemote', 'hideFakeLock']);
    eq(sm.state, State.UNLOCKED);
    fx.calls.length = 0;
    sm.onRemoteStopped('a');
    eq(fx.calls, []);
    eq(sm.state, State.UNLOCKED);
}

export function test_remote_stop_locks_first() {
    const {sm, fx} = machine(State.LOCKED);
    sm.onRemoteStarted('a');
    fx.calls.length = 0;
    sm.onRemoteStopped('a');
    eq(fx.calls, ['lockRealShield', 'leaveRemote', 'hideFakeLock']);
    eq(sm.state, State.LOCKED);
}

export function test_disable_while_remote_locks_first() {
    const {sm, fx} = machine(State.UNLOCKED);
    sm.onRemoteStarted('a');
    fx.calls.length = 0;
    sm.onDisable();
    eq(fx.calls, ['lockRealShield', 'leaveRemote', 'hideFakeLock']);
}

export function test_disable_while_not_remote_does_nothing() {
    const {sm, fx} = machine(State.UNLOCKED);
    sm.onDisable();
    eq(fx.calls, []);
}

export function test_second_session_keeps_remote_state() {
    const {sm, fx} = machine(State.UNLOCKED);
    sm.onRemoteStarted('a');
    fx.calls.length = 0;
    sm.onRemoteStarted('b');
    eq(fx.calls, ['stopRemoteSession(b)']);
    eq(sm.state, State.REMOTE);
    fx.calls.length = 0;
    sm.onRemoteStopped('b');
    eq(fx.calls, [], 'stopping the rejected session must not end the active one');
    eq(sm.state, State.REMOTE);
}

export function test_shield_events_ignored_in_remote() {
    const {sm} = machine(State.UNLOCKED);
    sm.onRemoteStarted('a');
    sm.onLocked();
    eq(sm.state, State.REMOTE);
    sm.onUnlocked();
    eq(sm.state, State.REMOTE);
}

export function test_shield_events_outside_remote() {
    const {sm} = machine(State.UNLOCKED);
    sm.onLocked();
    eq(sm.state, State.LOCKED);
    sm.onUnlocked();
    eq(sm.state, State.UNLOCKED);
}

export function test_effect_throw_still_locks() {
    const {sm, fx} = machine(State.UNLOCKED, 'leaveRemote');
    sm.onRemoteStarted('a');
    fx.calls.length = 0;
    sm.onRemoteStopped('a');
    eq(fx.calls[0], 'lockRealShield');
    eq(fx.calls.includes('hideFakeLock'), true, 'cleanup continues after a failing effect');
    eq(sm.state, State.LOCKED);
}

export function test_lock_throw_keeps_fake_lock() {
    // if the real lock cannot be engaged, the fake lock must stay up (never reveal the session)
    const {sm, fx} = machine(State.UNLOCKED, 'lockRealShield');
    sm.onRemoteStarted('a');
    fx.calls.length = 0;
    sm.onRemoteStopped('a');
    eq(fx.calls.includes('hideFakeLock'), false);
}

export function test_lock_throw_keeps_local_input_grabbed() {
    // the local password must still reach the fake lock, so the input grab stays
    const {sm, fx} = machine(State.UNLOCKED, 'lockRealShield');
    sm.onRemoteStarted('a');
    fx.calls.length = 0;
    sm.onRemoteStopped('a');
    eq(fx.calls, ['lockRealShield', 'leaveRemote(keep-input)']);
    eq(sm.state, State.REMOTE);
    fx.calls.length = 0;
    sm.onLocalPasswordOk();
    eq(fx.calls, ['leaveRemote', 'hideFakeLock']);
    eq(sm.state, State.UNLOCKED);
}

export function test_reentrant_disable_during_exit_locks_once() {
    // GNOME disables/re-enables extensions synchronously while the lock screen comes up
    const {sm, fx} = machine(State.UNLOCKED);
    const lock = fx.lockRealShield;
    fx.lockRealShield = () => {
        lock();
        sm.onDisable();
    };
    sm.onRemoteStarted('a');
    fx.calls.length = 0;
    sm.onRemoteStopped('a');
    eq(fx.calls, ['lockRealShield', 'leaveRemote', 'hideFakeLock']);
    eq(sm.state, State.LOCKED);
}
