#!/usr/bin/python3 -I
# SPDX-License-Identifier: GPL-2.0-or-later
"""Test client for desk-curtain-inputd: Grab, print masked messages, Release after N s.

  python3 -I tests/manual/inputd_client.py [--session-bus] [--seconds 15] [--layout cz]
"""
import argparse
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.realpath(__file__)), '..', '..', 'inputd'))
import gi  # noqa: E402
gi.require_version('Gio', '2.0')
from gi.repository import Gio, GLib  # noqa: E402
try:
    from gi.repository import GLibUnix  # noqa: E402
    fd_add, signal_add = GLibUnix.fd_add_full, GLibUnix.signal_add
except ImportError:  # older PyGObject
    fd_add, signal_add = GLib.unix_fd_add_full, GLib.unix_signal_add
import protocol  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument('--session-bus', action='store_true')
ap.add_argument('--seconds', type=int, default=15)
ap.add_argument('--layout', default='cz')
args = ap.parse_args()

bus = Gio.bus_get_sync(Gio.BusType.SESSION if args.session_bus else Gio.BusType.SYSTEM, None)
try:
    res, fdlist = bus.call_with_unix_fd_list_sync(
        'io.github.feropeterko.DeskCurtain.Input', '/io/github/feropeterko/DeskCurtain/Input', 'io.github.feropeterko.DeskCurtain.Input1',
        'Grab', GLib.Variant('(sss)', (args.layout, '', '')), GLib.VariantType('(h)'),
        Gio.DBusCallFlags.NONE, 10000, None, None)
except GLib.Error as e:
    print('Grab failed:', e.message)
    sys.exit(1)
fd = fdlist.get(res.unpack()[0])
print(f'grabbed; listening for {args.seconds} s', flush=True)
loop = GLib.MainLoop()
buf = b''


def on_data(fd_, cond):
    global buf
    chunk = os.read(fd_, 4096)
    if not chunk:
        print('pipe closed by service')
        loop.quit()
        return GLib.SOURCE_REMOVE
    buf += chunk
    while b'\n' in buf:
        line, buf = buf.split(b'\n', 1)
        kind, value = protocol.decode_line(line + b'\n')
        print(kind, '*' * len(value) if kind == 'text' else (value or ''), flush=True)
    return GLib.SOURCE_CONTINUE


fd_add(GLib.PRIORITY_DEFAULT, fd, GLib.IOCondition.IN | GLib.IOCondition.HUP, on_data)
GLib.timeout_add_seconds(args.seconds, lambda: (loop.quit(), False)[1])
loop.run()
bus.call_sync('io.github.feropeterko.DeskCurtain.Input', '/io/github/feropeterko/DeskCurtain/Input', 'io.github.feropeterko.DeskCurtain.Input1',
              'Release', None, None, Gio.DBusCallFlags.NONE, 5000, None)
print('released')
