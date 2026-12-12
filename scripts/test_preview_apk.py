import importlib.util
import tempfile
import unittest
import zipfile
from pathlib import Path

spec = importlib.util.spec_from_file_location("verify_preview", Path(__file__).with_name("verify-preview-apk.py"))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

class PreviewPackagingTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.apk = Path(self.temp.name) / "preview.apk"
        self.badging = "package: name='io.github.eeekcct.naikan.preview' versionCode='1'\nlaunchable-activity: name='MainActivity'\n"
        self.files = {"AndroidManifest.xml": b"manifest", "classes.dex": b"dex", "assets/index.android.bundle": b"bundle", "lib/arm64-v8a/libsample.so": b"lib"}
    def archive(self):
        with zipfile.ZipFile(self.apk, "w") as z:
            for name, data in self.files.items():
                z.writestr(name, data)
    def test_valid_packaging(self):
        self.archive()
        module.verify(self.apk, self.badging)
    def test_production_id_rejected(self):
        self.archive()
        with self.assertRaisesRegex(ValueError, "application ID"):
            module.verify(self.apk, self.badging.replace(".preview", ""))
    def test_debuggable_rejected(self):
        self.archive()
        with self.assertRaisesRegex(ValueError, "debuggable"):
            module.verify(self.apk, self.badging + "application-debuggable\n")
    def test_missing_bundle_rejected(self):
        del self.files["assets/index.android.bundle"]
        self.archive()
        with self.assertRaisesRegex(ValueError, "index.android.bundle"):
            module.verify(self.apk, self.badging)
    def test_other_abi_rejected(self):
        self.files["lib/x86_64/libsample.so"] = b"lib"
        self.archive()
        with self.assertRaisesRegex(ValueError, "ABIs"):
            module.verify(self.apk, self.badging)
    def test_no_launcher_rejected(self):
        self.archive()
        with self.assertRaisesRegex(ValueError, "launchable"):
            module.verify(self.apk, self.badging.splitlines()[0])

if __name__ == "__main__":
    unittest.main()
