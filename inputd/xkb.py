# SPDX-License-Identifier: GPL-2.0-or-later
"""Minimal ctypes binding of libxkbcommon: evdev keycode -> text, with modifier state."""
import ctypes

_lib = ctypes.CDLL('libxkbcommon.so.0')


class _RuleNames(ctypes.Structure):
    _fields_ = [(n, ctypes.c_char_p) for n in ('rules', 'model', 'layout', 'variant', 'options')]


_lib.xkb_context_new.restype = ctypes.c_void_p
_lib.xkb_context_new.argtypes = [ctypes.c_int]
_lib.xkb_keymap_new_from_names.restype = ctypes.c_void_p
_lib.xkb_keymap_new_from_names.argtypes = [ctypes.c_void_p, ctypes.POINTER(_RuleNames), ctypes.c_int]
_lib.xkb_state_new.restype = ctypes.c_void_p
_lib.xkb_state_new.argtypes = [ctypes.c_void_p]
_lib.xkb_state_update_key.argtypes = [ctypes.c_void_p, ctypes.c_uint32, ctypes.c_int]
_lib.xkb_state_key_get_utf8.argtypes = [ctypes.c_void_p, ctypes.c_uint32, ctypes.c_char_p, ctypes.c_size_t]
_lib.xkb_state_key_get_one_sym.restype = ctypes.c_uint32
_lib.xkb_state_key_get_one_sym.argtypes = [ctypes.c_void_p, ctypes.c_uint32]
_lib.xkb_keysym_get_name.argtypes = [ctypes.c_uint32, ctypes.c_char_p, ctypes.c_size_t]
for _f in ('xkb_state_unref', 'xkb_keymap_unref', 'xkb_context_unref'):
    getattr(_lib, _f).argtypes = [ctypes.c_void_p]

EVDEV_OFFSET = 8
KEY_DOWN, KEY_UP = 1, 0


class Keymap:
    """One keyboard layout plus its current modifier state; falls back to 'us'."""

    def __init__(self, layout, variant='', options=''):
        self._ctx = _lib.xkb_context_new(0)
        names = _RuleNames(None, None, layout.encode() or None, variant.encode() or None,
                           options.encode() or None)
        self._keymap = _lib.xkb_keymap_new_from_names(self._ctx, ctypes.byref(names), 0)
        if not self._keymap:
            names = _RuleNames(None, None, b'us', None, None)
            self._keymap = _lib.xkb_keymap_new_from_names(self._ctx, ctypes.byref(names), 0)
        self._state = _lib.xkb_state_new(self._keymap)

    def feed(self, evdev_code, pressed):
        """Update modifier state; return the text a key press produces ('' otherwise)."""
        kc = evdev_code + EVDEV_OFFSET
        text = ''
        if pressed:
            buf = ctypes.create_string_buffer(64)
            n = _lib.xkb_state_key_get_utf8(self._state, kc, buf, len(buf))
            text = buf.value.decode('utf-8', 'replace') if n > 0 else ''
            if text and not text.isprintable():
                text = ''
        _lib.xkb_state_update_key(self._state, kc, KEY_DOWN if pressed else KEY_UP)
        return text

    def keysym_name(self, evdev_code):
        sym = _lib.xkb_state_key_get_one_sym(self._state, evdev_code + EVDEV_OFFSET)
        buf = ctypes.create_string_buffer(64)
        _lib.xkb_keysym_get_name(sym, buf, len(buf))
        return buf.value.decode('ascii', 'replace')

    def __del__(self):
        for fn, ptr in (('xkb_state_unref', '_state'), ('xkb_keymap_unref', '_keymap'),
                        ('xkb_context_unref', '_ctx')):
            if getattr(self, ptr, None):
                getattr(_lib, fn)(getattr(self, ptr))
