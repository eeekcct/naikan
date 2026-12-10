"""Resolve the compiled network policy from the manifest's resource ID."""
import re
import subprocess
import sys


def network_security_path(manifest, table):
    ids = re.findall(r'\bandroid:networkSecurityConfig(?:\(0x[0-9a-fA-F]+\))?=@(0x[0-9a-fA-F]+)\s*$', manifest, re.M)
    if len(ids) != 1:
        raise ValueError('Expected one manifest network policy reference')
    entries = re.split(r'^\s*resource (0x[0-9a-fA-F]+) ([^\n]+)\n', table, flags=re.M)
    files = []
    for index in range(1, len(entries), 3):
        if int(entries[index], 16) == int(ids[0], 16) and entries[index + 1].startswith('xml/'):
            files.extend(re.findall(r'^[ \t]*\(([^)]*)\) \(file\) (res/[\w./-]+\.xml)(?:[ \t]+type=XML)?(?:[ \t]+src=[^\n]+)?[ \t]*$', entries[index + 2], re.M))
    if len(files) != 1 or files[0][0] or '..' in files[0][1].split('/'):
        raise ValueError('Expected one default compiled network XML resource')
    return files[0][1]


if __name__ == '__main__':
    tools, apk = sys.argv[1:]
    manifest = subprocess.check_output([f'{tools}/aapt', 'dump', 'xmltree', apk, 'AndroidManifest.xml'], text=True)
    table = subprocess.check_output([f'{tools}/aapt2', 'dump', 'resources', apk], text=True)
    print(network_security_path(manifest, table))
