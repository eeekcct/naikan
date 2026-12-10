import unittest

from resource_path import network_security_path


class ResourcePathTests(unittest.TestCase):
    manifest = '  A: android:networkSecurityConfig(0x01010527)=@0x7f120005\n'
    table = '''  type xml id=12 entryCount=2
    resource 0x7f120004 xml/other
      () (file) res/ab.xml type=XML
    resource 0x7f120005 xml/fixture_network_security
      () (file) res/K2.xml type=XML
'''

    def test_selects_manifest_referenced_optimized_resource(self):
        self.assertEqual(network_security_path(self.manifest, self.table), 'res/K2.xml')

    def test_rejects_missing_resource_and_ambiguous_config(self):
        for table in [self.table.replace('0x7f120005', '0x7f120006'),
                      self.table + '      (v34) (file) res/K3.xml type=XML\n']:
            with self.assertRaises(ValueError):
                network_security_path(self.manifest, table)


if __name__ == '__main__':
    unittest.main()
