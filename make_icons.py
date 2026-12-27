#!/usr/bin/env python3
"""从正式的 icon-512.png 生成手机图标。在 Mac 上执行后用 tools/stamp.py 更新缓存清单。"""
from pathlib import Path
import struct
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parent
MASTER = ROOT / "icon-512.png"


def verify(path, size):
    header = path.read_bytes()[:26]
    if (header[:8] != b"\x89PNG\r\n\x1a\n" or header[12:16] != b"IHDR"
            or header[16:26] != struct.pack(">IIBB", size, size, 8, 2)):
        raise ValueError(f"{path.name} 需要 {size} × {size} 的 RGB PNG")


def main():
    verify(MASTER, 512)
    with tempfile.TemporaryDirectory(dir=ROOT) as folder:
        for size in (180, 192):
            dest = Path(folder) / f"icon-{size}.png"
            subprocess.run(["/usr/bin/sips", "-z", str(size), str(size), str(MASTER),
                            "--out", str(dest)], check=True, stdout=subprocess.DEVNULL)
            verify(dest, size)
        for size in (180, 192):
            dest = Path(folder) / f"icon-{size}.png"
            dest.replace(ROOT / dest.name)


if __name__ == "__main__":
    main()
