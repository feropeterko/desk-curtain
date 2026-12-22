# SPDX-License-Identifier: GPL-2.0-or-later
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', '..', 'helper'))
import gdmconf  # noqa: E402

with open(os.path.join(os.path.dirname(__file__), 'data', 'gdm_custom.conf')) as f:
    UBUNTU_DEFAULT = f.read()


def daemon_section(text):
    out, inside = [], False
    for line in text.splitlines():
        if line.startswith('['):
            inside = line.strip() == '[daemon]'
            continue
        if inside and line.strip() and not line.lstrip().startswith('#'):
            out.append(line.strip())
    return out


class GdmConfTest(unittest.TestCase):
    def test_enable_adds_keys_keeps_comments(self):
        out = gdmconf.set_autologin(UBUNTU_DEFAULT, 'alice', True)
        self.assertEqual(daemon_section(out), ['AutomaticLoginEnable=true', 'AutomaticLogin=alice'])
        # every original line is still there, in order
        orig = UBUNTU_DEFAULT.splitlines()
        it = iter(out.splitlines())
        self.assertTrue(all(any(o == n for n in it) for o in orig))

    def test_disable_sets_false(self):
        on = gdmconf.set_autologin(UBUNTU_DEFAULT, 'alice', True)
        off = gdmconf.set_autologin(on, 'alice', False)
        self.assertEqual(daemon_section(off), ['AutomaticLoginEnable=false', 'AutomaticLogin=alice'])

    def test_missing_daemon_section_created(self):
        out = gdmconf.set_autologin('[security]\n', 'alice', True)
        self.assertEqual(daemon_section(out), ['AutomaticLoginEnable=true', 'AutomaticLogin=alice'])
        self.assertIn('[security]', out)

    def test_idempotent(self):
        once = gdmconf.set_autologin(UBUNTU_DEFAULT, 'alice', True)
        self.assertEqual(gdmconf.set_autologin(once, 'alice', True), once)

    def test_existing_keys_with_spaces_replaced(self):
        text = '[daemon]\nAutomaticLoginEnable = false\nAutomaticLogin = other\nWaylandEnable=true\n'
        out = gdmconf.set_autologin(text, 'alice', True)
        self.assertEqual(daemon_section(out), ['AutomaticLoginEnable=true', 'AutomaticLogin=alice', 'WaylandEnable=true'])

    def test_bad_username_rejected(self):
        for bad in ['', 'a\nb', 'x=y', '[daemon]']:
            with self.assertRaises(ValueError):
                gdmconf.set_autologin(UBUNTU_DEFAULT, bad, True)


if __name__ == '__main__':
    unittest.main()
