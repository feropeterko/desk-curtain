# SPDX-License-Identifier: GPL-2.0-or-later
"""Every translation covers exactly the strings used in the extension."""
import glob
import os
import unittest

from babel.messages.extract import extract_from_dir
from babel.messages.pofile import read_po

ROOT = os.path.join(os.path.dirname(__file__), '..', '..')


class TranslationsTest(unittest.TestCase):
    def test_complete(self):
        [ext] = glob.glob(os.path.join(ROOT, 'extension', '*'))
        used = {m[2] for m in extract_from_dir(ext, [('**.js', 'javascript')], keywords={'_': None})}
        self.assertGreater(len(used), 20)
        files = glob.glob(os.path.join(ROOT, 'po', '*.po'))
        self.assertTrue(files)
        for path in files:
            with self.subTest(path=os.path.basename(path)), open(path, 'rb') as f:
                translated = {m.id for m in read_po(f) if m.id and m.string and not m.fuzzy}
                self.assertEqual(translated, used)


if __name__ == '__main__':
    unittest.main()
