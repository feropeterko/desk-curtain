# SPDX-License-Identifier: GPL-2.0-or-later
import os
import subprocess
import sys
import tempfile
import unittest

HELPER = os.path.join(os.path.dirname(__file__), '..', '..', 'helper', 'desk-curtain-helper')


# As root the helper ignores DESK_CURTAIN_GDM_CONF and would edit the real GDM configuration.
@unittest.skipIf(os.geteuid() == 0, 'must not run as root')
class HelperTest(unittest.TestCase):
    def run_helper(self, conf, *args, uid=None):
        env = {'PATH': '/usr/bin:/bin', 'DESK_CURTAIN_GDM_CONF': conf}
        if uid is not None:
            env['PKEXEC_UID'] = str(uid)
        return subprocess.run([sys.executable, '-I', HELPER, *args], env=env, capture_output=True, text=True)

    def test_enable_then_disable_with_backup(self):
        with tempfile.TemporaryDirectory() as d:
            conf = os.path.join(d, 'custom.conf')
            with open(conf, 'w') as f:
                f.write('[daemon]\n\n[security]\n')
            r = self.run_helper(conf, 'enable', uid=os.getuid())
            self.assertEqual(r.returncode, 0, r.stderr)
            with open(conf) as f:
                self.assertIn('AutomaticLoginEnable=true', f.read())
            self.assertTrue(os.path.exists(conf + '.desk-curtain.bak'))
            with open(conf + '.desk-curtain.bak') as f:
                self.assertEqual(f.read(), '[daemon]\n\n[security]\n')
            r = self.run_helper(conf, 'disable', uid=os.getuid())
            self.assertEqual(r.returncode, 0, r.stderr)
            with open(conf) as f:
                self.assertIn('AutomaticLoginEnable=false', f.read())

    def test_requires_pkexec_uid(self):
        with tempfile.TemporaryDirectory() as d:
            conf = os.path.join(d, 'custom.conf')
            open(conf, 'w').close()
            r = self.run_helper(conf, 'enable')
            self.assertNotEqual(r.returncode, 0)

    def test_rejects_unknown_action(self):
        with tempfile.TemporaryDirectory() as d:
            conf = os.path.join(d, 'custom.conf')
            open(conf, 'w').close()
            r = self.run_helper(conf, 'rm', uid=os.getuid())
            self.assertNotEqual(r.returncode, 0)


if __name__ == '__main__':
    unittest.main()
