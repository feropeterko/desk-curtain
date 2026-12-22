# SPDX-License-Identifier: GPL-2.0-or-later
"""Choose which local input devices to grab, from the text of /proc/bus/input/devices."""

EV_KEY, EV_REL, EV_ABS = 1, 2, 3
KEY_A = 30
BUS_VIRTUAL = 0x0006


def _bitmap_has(words, bit):
    """Kernel bitmaps are space-separated hex words (64-bit), most significant first."""
    if not words:
        return False
    idx = len(words) - 1 - bit // 64
    return idx >= 0 and bool(int(words[idx], 16) >> (bit % 64) & 1)


def select(proc_text):
    out = []
    for block in proc_text.split('\n\n'):
        name, bus, handlers, ev, key = None, None, [], [], []
        for line in block.splitlines():
            if line.startswith('I: '):
                for part in line[3:].split():
                    if part.startswith('Bus='):
                        bus = int(part[4:], 16)
            elif line.startswith('N: Name='):
                name = line.split('=', 1)[1].strip().strip('"')
            elif line.startswith('H: Handlers='):
                handlers = line.split('=', 1)[1].split()
            elif line.startswith('B: EV='):
                ev = line.split('=', 1)[1].split()
            elif line.startswith('B: KEY='):
                key = line.split('=', 1)[1].split()
        node = next((h for h in handlers if h.startswith('event')), None)
        if not name or not node or bus == BUS_VIRTUAL:
            continue
        keyboard = _bitmap_has(ev, EV_KEY) and _bitmap_has(key, KEY_A)
        pointer = _bitmap_has(ev, EV_REL) or _bitmap_has(ev, EV_ABS)
        if keyboard or pointer:
            out.append((name, '/dev/input/' + node))
    return out
