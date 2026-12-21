"""Disk checks and rotation for completed Biletvsem frontend rollbacks only."""
import os
from pathlib import Path
import re
import shutil
import sys

ROOT = Path('/var/lib/biletvsem-releases')
NAME = re.compile(r'(halls|venue-copy|chat)-[a-zA-Z0-9]{8}')
GIB = 1024**3


def check(paths, reserve):
    for path in paths:
        usage = shutil.disk_usage(path)
        stats = os.statvfs(path)
        if usage.free < reserve or (stats.f_files and stats.f_favail < 20000):
            raise SystemExit(f'Biletvsem low storage on {path}, {usage.free / GIB:.2f} GiB and '
                             f'{stats.f_favail} inodes free. Need {reserve / GIB:.1f} GiB and 20000 inodes.')


def private(directory):
    st = directory.lstat()
    return (not directory.is_symlink() and directory.is_dir() and
            st.st_uid == os.geteuid() and st.st_mode & 0o077 == 0)


def rotate(root):
    if not private(root):
        raise SystemExit('Unsafe release root')
    completed = []
    for path in root.iterdir():
        if not NAME.fullmatch(path.name) or not private(path):
            continue
        if {p.name for p in path.iterdir()} != {'dist', 'dist-ssr', '.ready'}:
            continue
        if any(p.is_symlink() for p in path.iterdir()):
            continue
        marker = path / '.ready'
        if marker.is_file() and (path/'dist/index.html').is_file() and (path/'dist-ssr/renderTickets.js').is_file():
            completed.append((marker.stat().st_mtime_ns, path))
    for _, old in sorted(completed, reverse=True)[3:]:
        shutil.rmtree(old)


if __name__ == '__main__':
    mode = sys.argv[1]
    if mode == 'prepare':
        ROOT.mkdir(mode=0o700, exist_ok=True)
        if not private(ROOT) or ROOT.stat().st_dev != Path('frontend').stat().st_dev:
            raise SystemExit('Need private release directory on frontend filesystem')
        size = sum(p.stat().st_size for d in ['dist','dist-ssr'] for p in (Path('frontend')/d).rglob('*')
                   if p.is_file() and not p.is_symlink())
        check([ROOT, '/', '/var/tmp'], 3*GIB + max(GIB, 2*size))
    elif mode == 'before-swap':
        check([ROOT, '/'], 3*GIB)
    elif mode == 'rotate':
        rotate(ROOT)
    elif mode == 'monitor':
        check(['/', '/var/lib/postgresql', '/var/tmp'], 5*GIB)
    else:
        raise SystemExit('Unknown storage operation')
