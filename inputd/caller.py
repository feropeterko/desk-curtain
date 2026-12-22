# SPDX-License-Identifier: GPL-2.0-or-later
"""Who may grab local input: only the GNOME Shell of the active seat0 session."""

ALLOWED_EXES = ('/usr/bin/gnome-shell',)


def check(exe, uid, session, active_session, active_uid):
    """Return None if allowed, else the reason for refusing."""
    if active_session is None:
        return 'no active session on seat0'
    if uid != active_uid:
        return 'caller is not the user of the active session'
    if session != active_session:
        return 'caller does not belong to the active session'
    exe = (exe or '').removesuffix(' (deleted)')  # binary replaced by an upgrade
    if exe not in ALLOWED_EXES:
        return 'only gnome-shell may grab input'
    return None


def resolve_session(by_pid, cgroup_text, uid, display_session):
    """logind session of the caller.

    by_pid: result of logind GetSessionByPID (None if the PID is in no session).
    GNOME 50 runs gnome-shell as a systemd user service, outside any session scope; such a
    shell serves the user's graphical (Display) session, so it is attributed to that one,
    but only when its cgroup is the org.gnome.Shell@ unit of that same user's manager.
    """
    if by_pid:
        return by_pid
    prefix = f'/user.slice/user-{uid}.slice/user@{uid}.service/session.slice/org.gnome.Shell@'
    for line in (cgroup_text or '').splitlines():
        path = line.split(':', 2)[-1]
        if path.startswith(prefix) and path.endswith('.service') and '/' not in path[len(prefix):]:
            return display_session
    return None
