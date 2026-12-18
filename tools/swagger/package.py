"""Build a reproducible, closed-list release on the workstation."""
import gzip
import re
import sys
import tarfile
from pathlib import Path

FIXED = {"cafe", "REVISION", "jiangjianghao-test.service", "admin/index.html"}
ASSET = re.compile(r"admin/assets/[A-Za-z0-9_][A-Za-z0-9_-]*-[A-Za-z0-9_-]{8,}\.(?:js|css|svg)")


def manifest(root):
    files = {}
    for path in root.rglob("*"):
        name = path.relative_to(root).as_posix()
        if not path.is_symlink():
            if path.is_dir() and name in ("admin", "admin/assets"):
                continue
            if path.is_file() and (name in FIXED or ASSET.fullmatch(name)):
                if path.stat().st_size and (
                    not name.startswith("admin/") or b"sourceMappingURL=" not in path.read_bytes()
                ):
                    files[name] = path
                    continue
        raise ValueError("unexpected release entry: " + name)
    if not FIXED.issubset(files) or not {".js", ".css"}.issubset({p.suffix for p in files.values()}):
        raise ValueError("incomplete release")
    return files


def package(root, sink):
    files = manifest(root)
    with gzip.GzipFile(filename="", mode="wb", fileobj=sink, mtime=0) as compressed:
        with tarfile.open(fileobj=compressed, mode="w|", format=tarfile.USTAR_FORMAT) as archive:
            for name, path in sorted(files.items()):
                info = tarfile.TarInfo(name)
                info.mode = 0o755 if name == "cafe" else 0o644
                info.size = path.stat().st_size
                with path.open("rb") as data:
                    archive.addfile(info, data)


if __name__ == "__main__":
    package(Path(sys.argv[1]), sys.stdout.buffer)
