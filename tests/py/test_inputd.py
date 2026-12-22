# SPDX-License-Identifier: GPL-2.0-or-later
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', '..', 'inputd'))

import devices  # noqa: E402
import protocol  # noqa: E402
import translate  # noqa: E402
import xkb  # noqa: E402

DATA = os.path.join(os.path.dirname(__file__), 'data', 'proc_bus_input_devices.txt')

KEY_2, KEY_A, KEY_LEFTSHIFT, KEY_ENTER, KEY_BACKSPACE, KEY_ESC, KEY_F5 = 3, 30, 42, 28, 14, 1, 63
EV_KEY, EV_REL, EV_ABS, EV_SYN = 1, 2, 3, 0


class DevicesTest(unittest.TestCase):
    def test_selects_keyboard_mouse_touchpad_only(self):
        with open(DATA) as f:
            got = devices.select(f.read())
        self.assertEqual(got, [
            ('AT Translated Set 2 keyboard', '/dev/input/event1'),
            ('SYNA2BA6:00 06CB:CEFE Mouse', '/dev/input/event4'),
            ('SYNA2BA6:00 06CB:CEFE Touchpad', '/dev/input/event5'),
        ])

    def test_empty(self):
        self.assertEqual(devices.select(''), [])


class ProtocolTest(unittest.TestCase):
    def test_text_roundtrip(self):
        line = protocol.encode_text('žluť ě')
        self.assertTrue(line.endswith(b'\n'))
        self.assertNotIn('ž'.encode(), line)
        self.assertEqual(protocol.decode_line(line), ('text', 'žluť ě'))

    def test_keys_and_activity(self):
        self.assertEqual(protocol.decode_line(protocol.encode_key('Return')), ('key', 'Return'))
        self.assertEqual(protocol.decode_line(protocol.encode_activity()), ('activity', None))

    def test_unknown_key_rejected(self):
        with self.assertRaises(ValueError):
            protocol.encode_key('Delete')


class XkbTest(unittest.TestCase):
    def test_cz_number_row(self):
        km = xkb.Keymap('cz', '', '')
        self.assertEqual(km.feed(KEY_2, True), 'ě')
        km.feed(KEY_2, False)
        km.feed(KEY_LEFTSHIFT, True)
        self.assertEqual(km.feed(KEY_2, True), '2')
        km.feed(KEY_2, False)
        km.feed(KEY_LEFTSHIFT, False)

    def test_us_letter_and_names(self):
        km = xkb.Keymap('us', '', '')
        self.assertEqual(km.feed(KEY_A, True), 'a')
        self.assertEqual(km.keysym_name(KEY_ENTER), 'Return')
        self.assertEqual(km.feed(KEY_LEFTSHIFT, True), '')


class TranslateTest(unittest.TestCase):
    def setUp(self):
        self.tr = translate.Translator(xkb.Keymap('us', '', ''))

    def test_typing_produces_text_lines(self):
        out = self.tr.handle(EV_KEY, KEY_A, 1) + self.tr.handle(EV_KEY, KEY_A, 0)
        self.assertEqual([protocol.decode_line(x) for x in out], [('text', 'a')])

    def test_special_keys(self):
        for code, name in [(KEY_ENTER, 'Return'), (KEY_BACKSPACE, 'BackSpace'), (KEY_ESC, 'Escape')]:
            out = self.tr.handle(EV_KEY, code, 1)
            self.assertEqual([protocol.decode_line(x) for x in out], [('key', name)])
            self.tr.handle(EV_KEY, code, 0)

    def test_backspace_repeats(self):
        out = self.tr.handle(EV_KEY, KEY_BACKSPACE, 2)
        self.assertEqual([protocol.decode_line(x) for x in out], [('key', 'BackSpace')])

    def test_other_key_and_motion_are_activity(self):
        out = self.tr.handle(EV_KEY, KEY_F5, 1)
        self.assertEqual([protocol.decode_line(x) for x in out], [('activity', None)])
        out = self.tr.handle(EV_REL, 0, 5)
        self.assertEqual([protocol.decode_line(x) for x in out], [('activity', None)])

    def test_motion_activity_throttled(self):
        first = self.tr.handle(EV_ABS, 0, 100, now=10.0)
        second = self.tr.handle(EV_ABS, 0, 101, now=10.1)
        third = self.tr.handle(EV_ABS, 0, 102, now=10.5)
        self.assertEqual((len(first), len(second), len(third)), (1, 0, 1))

    def test_mouse_button_press_is_click(self):
        # the lock screen says "Click or press a key to unlock"
        for btn in (0x110, 0x111, 0x112):  # BTN_LEFT, BTN_RIGHT, BTN_MIDDLE
            out = self.tr.handle(EV_KEY, btn, 1, now=1.0)
            self.assertEqual([protocol.decode_line(x) for x in out], [('key', 'Click')])
            self.assertEqual(self.tr.handle(EV_KEY, btn, 0, now=1.1), [])

    def test_touchpad_tap_is_click(self):
        BTN_TOUCH = 0x14a
        self.assertEqual([protocol.decode_line(x) for x in self.tr.handle(EV_KEY, BTN_TOUCH, 1, now=5.0)],
                         [('activity', None)])
        out = self.tr.handle(EV_KEY, BTN_TOUCH, 0, now=5.15)
        self.assertEqual([protocol.decode_line(x) for x in out], [('key', 'Click')])

    def test_touchpad_long_touch_is_not_click(self):
        BTN_TOUCH = 0x14a
        self.tr.handle(EV_KEY, BTN_TOUCH, 1, now=5.0)
        self.assertEqual(self.tr.handle(EV_KEY, BTN_TOUCH, 0, now=6.0), [])

    def _lines(self, events, **kw):
        out = []
        for typ, code, value, now in events:
            out += self.tr.handle(typ, code, value, now=now, **kw)
        return [protocol.decode_line(x) for x in out]

    def test_mouse_motion_reported_per_frame(self):
        got = self._lines([(EV_REL, 0, 5, 1.0), (EV_REL, 1, -3, 1.0), (EV_SYN, 0, 0, 1.0)])
        self.assertEqual(got, [('activity', None), ('motion', (5, -3))])

    def test_fast_mouse_is_coalesced_without_losing_distance(self):
        # a 1000 Hz mouse must not fill the pipe: a full pipe releases the grab
        events = []
        for i in range(1000):
            t = 1.0 + i / 1000
            events += [(EV_REL, 0, 1, t), (EV_SYN, 0, 0, t)]
        events.append((EV_REL, 0, 0, 3.0))
        events.append((EV_SYN, 0, 0, 3.0))
        moves = [v for k, v in self._lines(events) if k == 'motion']
        self.assertLessEqual(len(moves), 70)
        self.assertEqual(sum(dx for dx, _ in moves), 1000)

    def test_wheel_is_not_motion(self):
        got = self._lines([(EV_REL, 8, 1, 1.0), (EV_SYN, 0, 0, 1.0)])
        self.assertEqual(got, [('activity', None)])

    def _touch(self, x, y, now):
        return [(EV_ABS, 0, x, now), (EV_ABS, 1, y, now), (EV_SYN, 0, 0, now)]

    def test_touchpad_motion_is_relative_and_scaled(self):
        ev = [(EV_KEY, 0x14a, 1, 1.0)] + self._touch(1000, 500, 1.0) + self._touch(1040, 520, 1.1)
        moves = [v for k, v in self._lines(ev, units=(0.5, 0.5)) if k == 'motion']
        self.assertEqual(moves, [(20, 10)])

    def test_new_touch_elsewhere_does_not_jump(self):
        ev = ([(EV_KEY, 0x14a, 1, 1.0)] + self._touch(100, 100, 1.0) + [(EV_KEY, 0x14a, 0, 1.1)] +
              [(EV_KEY, 0x14a, 1, 2.0)] + self._touch(900, 900, 2.0))
        self.assertEqual([v for k, v in self._lines(ev, units=(1, 1)) if k == 'motion'], [])

    def test_two_fingers_do_not_move_the_pointer(self):
        ev = ([(EV_KEY, 0x14a, 1, 1.0)] + self._touch(100, 100, 1.0) + [(EV_KEY, 0x14d, 1, 1.1)] +
              self._touch(400, 400, 1.1) + [(EV_KEY, 0x14d, 0, 1.2)] + self._touch(700, 700, 1.2))
        self.assertEqual([v for k, v in self._lines(ev, units=(1, 1)) if k == 'motion'], [])

    def test_syn_ignored(self):
        self.assertEqual(self.tr.handle(EV_SYN, 0, 0), [])


if __name__ == '__main__':
    unittest.main()
