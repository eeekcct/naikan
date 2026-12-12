"""Packaging checks, not native runtime or security certification."""
import re
import sys
import zipfile
from pathlib import Path

def verify(apk, badging):
    package = re.search(r"^package: name='([^']+)'", badging, re.MULTILINE)
    if not package or package.group(1) != "io.github.eeekcct.naikan.preview":
        raise ValueError("Unexpected preview application ID")
    if re.search(r"^application-debuggable\b", badging, re.MULTILINE):
        raise ValueError("APK must not be debuggable")
    if not re.search(r"^launchable-activity: name='[^']+'", badging, re.MULTILINE):
        raise ValueError("No launchable activity")
    with zipfile.ZipFile(apk) as z:
        names = z.namelist()
        if len(names) != len(set(names)):
            raise ValueError("Duplicate APK archive entries")
        for required in ("AndroidManifest.xml", "classes.dex", "assets/index.android.bundle"):
            if required not in names or z.getinfo(required).file_size == 0:
                raise ValueError(f"Missing or empty {required}")
        abis = {p.split("/")[1] for p in names if re.fullmatch(r"lib/[^/]+/[^/]+\.so", p)}
        if abis != {"arm64-v8a"}:
            raise ValueError(f"Unexpected native ABIs: {sorted(abis)}")
    print("Verified standalone preview packaging (application ID, launch activity, bundle, ABI)")

if __name__ == "__main__":
    verify(Path(sys.argv[1]), Path(sys.argv[2]).read_text(encoding="utf-8"))
