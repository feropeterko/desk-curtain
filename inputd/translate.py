# SPDX-License-Identifier: GPL-2.0-or-later
"""Turn raw evdev events into protocol lines."""
import time

import protocol

EV_SYN, EV_KEY, EV_REL, EV_ABS = 0, 1, 2, 3
AXES = (0, 1)  # REL_X/ABS_X, REL_Y/ABS_Y
SPECIAL = {'Return': 'Return', 'KP_Enter': 'Return', 'BackSpace': 'BackSpace', 'Escape': 'Escape'}
ACTIVITY_INTERVAL = 0.25
MOUSE_BUTTONS = (0x110, 0x111, 0x112)  # BTN_LEFT, BTN_RIGHT, BTN_MIDDLE (also clickpad press)
BTN_TOUCH = 0x14a
MULTI_FINGER = (0x14d, 0x14e, 0x14f, 0x148)  # BTN_TOOL_DOUBLETAP .. QUINTTAP: scrolling, gestures
MOTION_INTERVAL = 0.016  # coalesce: a fast mouse must never fill the pipe (that drops the grab)
TAP_MAX = 0.25  # seconds; taps are libinput's job normally, the grab bypasses libinput


class Translator:
    """Stateful evdev -> protocol translation, shared by all grabbed devices."""

    def __init__(self, keymap):
        self._km = keymap
        self._last_activity = -1e9
        self._touch_down = None
        self._multi = set()
        self._abs_last = [None, None]
        self._pending = [0.0, 0.0]
        self._last_motion = -1e9

    def _collect_motion(self, ev_type, axis, value, units):
        if ev_type == EV_REL:
            self._pending[axis] += value
        elif units and self._touch_down is not None and not self._multi:
            last, self._abs_last[axis] = self._abs_last[axis], value
            if last is not None:
                self._pending[axis] += (value - last) * units[axis]

    def _flush_motion(self, now):
        dx, dy = int(self._pending[0]), int(self._pending[1])
        if not dx and not dy:
            return []
        now = time.monotonic() if now is None else now
        if now - self._last_motion < MOTION_INTERVAL:
            return []
        self._last_motion = now
        self._pending[0] -= dx  # keep the fraction
        self._pending[1] -= dy
        return [protocol.encode_motion(dx, dy)]

    # At most one activity line per ACTIVITY_INTERVAL.
    def _activity(self, now):
        now = time.monotonic() if now is None else now
        if now - self._last_activity < ACTIVITY_INTERVAL:
            return []
        self._last_activity = now
        return [protocol.encode_activity()]

    def handle(self, ev_type, code, value, now=None, units=None):
        """units: (x, y) logical pixels per touchpad unit; None = absolute axes do not move."""
        if ev_type == EV_SYN:
            return self._flush_motion(now)
        if ev_type != EV_KEY:
            if ev_type in (EV_REL, EV_ABS) and code in AXES:
                self._collect_motion(ev_type, code, value, units)
            return self._activity(now)
        if code in MOUSE_BUTTONS:
            return [protocol.encode_key('Click')] if value == 1 else []
        if code in MULTI_FINGER:
            (self._multi.add if value else self._multi.discard)(code)
            self._abs_last = [None, None]
            return []
        if code == BTN_TOUCH:
            self._abs_last = [None, None]
            now = time.monotonic() if now is None else now
            if value == 1:
                self._touch_down = now
                return self._activity(now)
            down, self._touch_down = self._touch_down, None
            if value == 0 and down is not None and now - down <= TAP_MAX:
                return [protocol.encode_key('Click')]
            return []
        if value == 0:
            self._km.feed(code, False)
            return []
        name = self._km.keysym_name(code)
        if name in SPECIAL:
            if value == 1:
                self._km.feed(code, True)
            return [protocol.encode_key(SPECIAL[name])]
        if value == 2:  # autorepeat of ordinary keys: ignore (password entry)
            return []
        text = self._km.feed(code, True)
        if text:
            return [protocol.encode_text(text)]
        if name.startswith(('Shift', 'Control', 'Alt', 'Super', 'Meta', 'ISO_Level', 'Caps', 'Num')):
            return []
        # key presses always count; only pointer motion is throttled
        return [protocol.encode_activity()]
