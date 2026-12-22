# SPDX-License-Identifier: GPL-2.0-or-later
"""Line protocol on the pipe from desk-curtain-inputd to the GNOME Shell extension.

  T <base64 utf-8>   text typed on the local keyboard
  K <name>           Return | BackSpace | Escape | Click (mouse button or touchpad tap)
  M <dx> <dy>        local pointer moved, whole logical pixels
  A                  other local activity (pointer, other keys)
"""
import base64

KEYS = ('Return', 'BackSpace', 'Escape', 'Click')


def encode_text(text):
    return b'T ' + base64.b64encode(text.encode('utf-8')) + b'\n'


def encode_key(name):
    if name not in KEYS:
        raise ValueError(name)
    return b'K ' + name.encode('ascii') + b'\n'


def encode_activity():
    return b'A\n'


def encode_motion(dx, dy):
    return b'M %d %d\n' % (dx, dy)


def decode_line(line):
    line = line.rstrip(b'\n')
    if line.startswith(b'T '):
        return 'text', base64.b64decode(line[2:]).decode('utf-8')
    if line.startswith(b'K '):
        name = line[2:].decode('ascii')
        if name not in KEYS:
            raise ValueError(name)
        return 'key', name
    if line.startswith(b'M '):
        dx, dy = line[2:].split()
        return 'motion', (int(dx), int(dy))
    if line == b'A':
        return 'activity', None
    raise ValueError(line)
