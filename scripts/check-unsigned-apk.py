#!/usr/bin/env python3
"""Reject APKs carrying standard ZIP/JAR or APK signing metadata.

Structural check only, not a security review of the APK. Use trusted Android
Build Tools to validate the manifest and signature separately.
"""
import re
import sys
import zipfile
from pathlib import Path


def check_unsigned(path: Path) -> None:
    with zipfile.ZipFile(path) as archive:
        names = archive.namelist()
        if "AndroidManifest.xml" not in names or "classes.dex" not in names:
            raise ValueError("APK manifest or DEX missing")
        if len(names) != len(set(names)):
            raise ValueError("Duplicate ZIP entries")
        for name in names:
            if re.fullmatch(r"META-INF/(?:[^/]+\.(?:SF|RSA|DSA|EC)|SIG-[^/]+)", name, re.I):
                raise ValueError("JAR signing metadata present")
        # v2/v3 APK Signing Block terminates directly before the central directory.
        if archive.start_dir < 16:
            raise ValueError("Invalid APK central directory")
        with path.open("rb") as stream:
            stream.seek(archive.start_dir - 16)
            if stream.read(16) == b"APK Sig Block 42":
                raise ValueError("APK signing block present")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("Usage: check-unsigned-apk.py APK")
    try:
        check_unsigned(Path(sys.argv[1]))
    except (OSError, ValueError, zipfile.BadZipFile) as exc:
        sys.exit(str(exc))
