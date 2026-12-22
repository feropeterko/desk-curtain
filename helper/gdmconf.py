# SPDX-License-Identifier: GPL-2.0-or-later
"""Edit only the automatic-login keys in GDM's custom.conf, keeping everything else verbatim."""
import re

KEYS = ('AutomaticLoginEnable', 'AutomaticLogin')
_USER_RE = re.compile(r'^[a-z_][a-z0-9_.-]*\$?$', re.I)


def set_autologin(text, user, enabled):
    if not _USER_RE.match(user or ''):
        raise ValueError('invalid user name')
    wanted = {'AutomaticLoginEnable': 'true' if enabled else 'false', 'AutomaticLogin': user}
    lines = text.splitlines()
    try:
        start = next(i for i, l in enumerate(lines) if l.strip() == '[daemon]')
    except StopIteration:
        lines = ['[daemon]'] + lines
        start = 0
    end = next((i for i in range(start + 1, len(lines)) if lines[i].lstrip().startswith('[')), len(lines))
    section = lines[start + 1:end]
    kept = [l for l in section
            if not (l.split('=', 1)[0].strip() in KEYS and '=' in l and not l.lstrip().startswith('#'))]
    # insert our keys right after the header (after leading blank line, if any)
    insert_at = 1 if kept and kept[0].strip() == '' else 0
    new_keys = [f'{k}={wanted[k]}' for k in KEYS]
    section = kept[:insert_at] + new_keys + kept[insert_at:]
    out = lines[:start + 1] + section + lines[end:]
    return '\n'.join(out) + ('\n' if text.endswith('\n') or not text else '')
