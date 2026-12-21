from pathlib import Path
import os
import runpy
import tempfile
import unittest

storage = runpy.run_path(str(Path(__file__).with_name('release-storage.py')))


class StorageTest(unittest.TestCase):
    def test_check(self):
        storage['check'](['.'], 1)
        with self.assertRaises(SystemExit):
            storage['check'](['.'], 2**64)

    def test_rotation(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            for i in range(6):
                path = root / f'halls-{i:08}'
                path.mkdir(mode=0o700)
                for file in ['dist/index.html','dist-ssr/renderTickets.js','.ready']:
                    (path/file).parent.mkdir(exist_ok=True)
                    (path/file).touch()
                os.utime(path/'.ready', (i+1,i+1))
            (root/'halls-00000000/.ready').unlink()
            (root/'halls-00000001/other').touch()
            (root/'chat-12345678').symlink_to(root/'halls-00000003')
            storage['rotate'](root)
            self.assertEqual(sorted(p.name for p in root.iterdir()),
                             ['chat-12345678']+[f'halls-{i:08}' for i in [0,1,3,4,5]])
            root.chmod(0o755)
            with self.assertRaises(SystemExit):
                storage['rotate'](root)


if __name__ == '__main__':
    unittest.main()
