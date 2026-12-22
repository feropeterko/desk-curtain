# SPDX-License-Identifier: GPL-2.0-or-later
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', '..', 'inputd'))
import caller  # noqa: E402

ACTIVE = ('/org/freedesktop/login1/session/_32', 1000)


class CallerTest(unittest.TestCase):
    def ok(self, **kw):
        args = dict(exe='/usr/bin/gnome-shell', uid=1000, session='/org/freedesktop/login1/session/_32')
        args.update(kw)
        return caller.check(args['exe'], args['uid'], args['session'], *ACTIVE)

    def test_gnome_shell_of_active_session_allowed(self):
        self.assertIsNone(self.ok())

    def test_other_program_of_same_user_refused(self):
        self.assertIn('gnome-shell', self.ok(exe='/usr/bin/python3.14'))

    def test_deleted_binary_after_upgrade_allowed(self):
        self.assertIsNone(self.ok(exe='/usr/bin/gnome-shell (deleted)'))

    def test_other_user_refused(self):
        self.assertIsNotNone(self.ok(uid=1001))

    def test_other_session_refused(self):
        self.assertIsNotNone(self.ok(session='/org/freedesktop/login1/session/c1'))

    def test_no_active_session_refused(self):
        self.assertIsNotNone(caller.check('/usr/bin/gnome-shell', 1000, 's', None, None))


if __name__ == '__main__':
    unittest.main()


class ResolveSessionTest(unittest.TestCase):
    # GNOME 50 runs gnome-shell as a systemd user service (org.gnome.Shell@ubuntu.service),
    # outside any logind session scope: GetSessionByPID fails for it.
    SHELL_CG = '0::/user.slice/user-1000.slice/user@1000.service/session.slice/org.gnome.Shell@ubuntu.service\n'

    def test_session_scope_process_uses_its_session(self):
        self.assertEqual(caller.resolve_session('/s/_32', self.SHELL_CG, 1000, '/s/_38'), '/s/_32')

    def test_user_service_shell_belongs_to_users_display_session(self):
        self.assertEqual(caller.resolve_session(None, self.SHELL_CG, 1000, '/s/_38'), '/s/_38')

    def test_other_users_manager_not_accepted(self):
        cg = self.SHELL_CG.replace('1000', '1001')
        self.assertIsNone(caller.resolve_session(None, cg, 1000, '/s/_38'))

    def test_not_a_shell_unit_not_accepted(self):
        cg = '0::/user.slice/user-1000.slice/user@1000.service/app.slice/app-foo.scope\n'
        self.assertIsNone(caller.resolve_session(None, cg, 1000, '/s/_38'))
