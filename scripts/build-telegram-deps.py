"""Package the pure-Python runtime from a fresh pip --target folder, excluding caches and binaries."""
from pathlib import Path
import sys
from zipfile import ZIP_DEFLATED, ZipFile

root = Path(sys.argv[1]).resolve()
with ZipFile(sys.argv[2], "x", ZIP_DEFLATED) as archive:
    for package in ("telethon", "qrcode", "pyaes", "pyasn1", "rsa"):
        folder = root / package
        assert (folder / "__init__.py").is_file(), package
        for entry in sorted(folder.rglob("*.py")):
            archive.write(entry, entry.relative_to(root))
        for metadata in root.glob(package + "-*.dist-info"):
            for entry in metadata.rglob("*"):
                if entry.is_file() and (entry.name == "METADATA" or "license" in str(entry).lower()):
                    archive.write(entry, entry.relative_to(root))
