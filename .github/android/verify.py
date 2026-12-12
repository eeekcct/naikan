"""Read only build evidence; never print raw logs, XML, map sources or DEX."""
import hashlib
import json
import os
from pathlib import Path
import re
import struct
import subprocess
import sys
import xml.etree.ElementTree as ET
import zipfile

REPO = 'eeekcct/naikan'
REF = 'refs/heads/feat/first-release'
HEAD = 'd330d7c4b5862ca6d3111ea021e26243235ef251d58dea2c5260be87fe5b2de8'
TREE = '04b146a4b228b2d65f88f6044b7cdf3fa89d55e3bd7aa57ce934ea7222c04631'
LOCK = '44518706095759ef5c68c334fb56de0dd4eb054bcf8d5d4ff00922e06ad353d4'
PACKAGE = 'io.github.eeekcct.naikan'
SCHEME = 'naikan'
MODULES = ('expo.modules.naikannetwork.NaikanGitHubNetworkModule',
           'expo.modules.naikanstorage.NaikanPrivateStorageModule')
FIXTURE = re.compile(r'fixture|preflow|launchcheck|expo[.-]dev[.-](?:client|launcher|menu)', re.I)
A = '{http://schemas.android.com/apk/res/android}'


class GateError(ValueError):
    pass


def need(ok, gate):
    if not ok:
        raise GateError(gate)


def digest(path):
    with path.open('rb') as fp:
        return hashlib.file_digest(fp, 'sha256').hexdigest()


def git(root, *args):
    return subprocess.check_output(['git', '-C', str(root), *args], text=True).strip()


def check_event(event, env, actual):
    need(re.fullmatch(r'[0-9a-f]{64}', actual) is not None and actual != HEAD, 'candidate commit')
    need(all(env.get(k) == v for k, v in {
        'GITHUB_EVENT_NAME':'push', 'GITHUB_REPOSITORY':REPO, 'GITHUB_REF':REF,
        'GITHUB_RUN_ATTEMPT':'1', 'GITHUB_SHA':actual, 'GITHUB_WORKFLOW_SHA':actual,
        'GITHUB_WORKFLOW_REF':f'{REPO}/.github/workflows/android-validation.yml@{REF}',
    }.items()), 'event context')
    need(event.get('ref') == REF and event.get('before') == HEAD and event.get('after') == actual
         and all(event.get(k) is False for k in ('created','deleted','forced')), 'push transition')


CANDIDATE_PATHS = {
    ".github/android/release-packaging.cjs",
    ".github/android/test-packaging.cjs",
    "app.json",
    "src/application/native-runtime.test.ts",
    "src/application/native-runtime.ts",
    "src/connection/controller.ts",
    "src/connection/screen.tsx",
    '.github/android/verify.py',
    '.github/workflows/android-validation.yml',
}


def check_review_pin(env, candidate, tree):
    need(all(isinstance(value, str) and re.fullmatch(r'[0-9a-f]{64}', value)
             for value in (candidate, tree))
         and env.get('NAIKAN_ANDROID_REVIEWED_HEAD') == candidate
         and env.get('NAIKAN_ANDROID_REVIEWED_TREE') == tree, 'reviewed candidate pin')


def check_source(root):
    need(git(root, 'rev-parse', '--show-object-format') == 'sha256', 'object format')
    candidate, *parents = git(root, 'rev-list', '--parents', '-n', '1', 'HEAD').split()
    tree = git(root, 'rev-parse', 'HEAD^{tree}')
    check_review_pin(os.environ, candidate, tree)
    permission_pin(os.environ)
    need(candidate == os.environ['GITHUB_SHA'] and parents == [HEAD]
         and git(root, 'rev-parse', HEAD+'^{tree}') == TREE, 'Draft candidate and exact parent tree')
    need(set(git(root, 'diff', '--name-only', '--no-renames', HEAD, candidate).splitlines()) == CANDIDATE_PATHS,
         'unexpected candidate paths')
    need(not git(root, 'status', '--porcelain=v1', '--untracked-files=all'), 'dirty Draft')
    need(digest(root/'bun.lock') == LOCK, 'lock digest')
    source = (root/'src/application/root.android.tsx').read_text()
    need(source.count('composeAndroidApplication(() =>') == 1, 'ordinary Android root')
    print(f'Draft={candidate} tree={tree} reviewed_app={HEAD} app_tree={TREE} android=ordinary')


def check_wrapper(android):
    wrapper = android/'gradle/wrapper'
    need(digest(wrapper/'gradle-wrapper.jar') == 'b3a875ddc1f044746e1b1a55f645584505f4a10438c1afea9f15e92a7c42ec13', 'wrapper JAR')
    path = wrapper/'gradle-wrapper.properties'
    props = path.read_text()
    need(re.findall(r'^distributionUrl=(.*)$', props, re.M) ==
         [r'https\://services.gradle.org/distributions/gradle-9.4.1-bin.zip'] and 'distributionSha256Sum' not in props, 'wrapper URL')
    with path.open('a') as fp:
        fp.write('\ndistributionSha256Sum=2ab2958f2a1e51120c326cad6f385153bb11ee93b3c216c5fccebfdfbb7ec6cb\n')
    text = (android/'app/build.gradle').read_text()
    need(text.count('signingConfig signingConfigs.debug') == 1 and text.count('signingConfig null') == 1, 'unsigned release DSL')


def check_package_delta(original, actual):
    allowed = json.loads(json.dumps(original))
    scripts = allowed.get('scripts', {})
    # Expo 58's updatePkgScripts updates both recognized stock scripts even
    # for --platform android. Do not allow any other package manifest edits.
    for platform in ('android', 'ios'):
        if scripts.get(platform) in (f'expo start --{platform}', f'react-native run-{platform}'):
            scripts[platform] = f'expo run:{platform}'
    need(actual in (original, allowed), 'unexpected prebuild package.json change')


def check_unsigned_structure(path):
    # AGP emits a single-disk ZIP, without ZIP64 or ZIP comments. Reject
    # signature markers independently of apksig's typed verification result.
    with zipfile.ZipFile(path) as z, path.open('rb') as fp:
        fp.seek(-22, 2)
        sig, disk, cd_disk, here, total, size, offset, comment = struct.unpack('<4s4H2IH', fp.read(22))
        need(sig == b'PK\x05\x06' and disk == cd_disk == comment == 0 and
             here == total == len(z.infolist()) and offset == z.start_dir and
             offset + size + 22 == path.stat().st_size and offset >= 16, 'invalid unsigned APK ZIP layout')
        fp.seek(offset - 16)
        need(fp.read(16) != b'APK Sig Block 42', 'APK signing block present')
        for name in z.namelist():
            need(not re.fullmatch(r'META-INF/(?:[^/]+\.(?:SF|RSA|DSA|EC)|SIG-[^/]+)|stamp-cert-sha256', name, re.I),
                 'APK v1 signature or source stamp present')
        need(len(set(z.namelist())) == total and z.testzip() is None, 'invalid unsigned APK entries')


def mapped_sources(mappings, count):
    alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
    source = original_line = original_column = 0
    for line in mappings.split(';'):
        if not line:
            continue
        for segment in line.split(','):
            fields, value, shift = [], 0, 0
            for char in segment:
                digit = alphabet.find(char)
                need(digit >= 0 and shift < 35, 'invalid source map VLQ')
                value |= (digit & 31) << shift
                shift += 5
                if digit < 32:
                    fields.append(-(value >> 1) if value & 1 else value >> 1)
                    value = shift = 0
            need(shift == 0 and len(fields) in (1, 4, 5) and fields[0] >= 0, 'invalid source map segment')

            if len(fields) >= 4:
                source += fields[1]
                original_line += fields[2]
                original_column += fields[3]
                need(0 <= source < count and original_line >= 0 and original_column >= 0, 'invalid source map index')
                yield source


def check_maps(doc):
    def sources(obj):
        need(isinstance(obj, dict) and obj.get('version') == 3, 'source map version')
        if 'sections' in obj:
            need(isinstance(obj['sections'], list) and obj['sections'] and 'sources' not in obj, 'indexed source map')
            for section in obj['sections']:
                need(isinstance(section, dict) and 'map' in section and 'url' not in section, 'unresolved map section')
                yield from sources(section['map'])
        else:
            need(isinstance(obj.get('sources'), list) and isinstance(obj.get('mappings'), str), 'flat source map')
            mapped = set(mapped_sources(obj['mappings'], len(obj['sources'])))
            for index, item in enumerate(obj['sources']):
                need(isinstance(item, str), 'invalid source path')
                yield '/' + item.replace('\\', '/').lstrip('/'), index in mapped
    paths = list(sources(doc))
    for required in ('root.android.tsx','android-release.ts'):
        need(any(mapped and p.endswith('/src/application/'+required) for p, mapped in paths), 'Android production root missing in map')
    # integration/preview.ts renders authorized document bytes, not demo data.
    demo_sources = ('/src/ui/fixture.ts', '/src/ui/demo-provider.tsx', '/src/application/root.tsx')
    need(not any(p.endswith(demo_sources) or re.search(r'/(?:fixtures?|__fixtures__|__tests__|scripts/android-[^/]*fixture)/|/root\.(?:web|native)\.tsx$|/(?:fixture(?:[.-][^/]*)?|[^/]*\.fixture\.[^/]*)$|/preflow(?:[/.]|$)', p, re.I) for p, _ in paths), 'fixture/web/preflow in production map')


def check_hbc(data):
    need(len(data) > 148 and struct.unpack_from('<QI', data) == (0x1f1903c103bc1fc6, 99)
         and struct.unpack_from('<I', data,32)[0] == len(data)
         and hashlib.sha1(data[:-20]).digest() == data[-20:], 'Hermes v99 header, length or footer')


BACKUP_RULES = {'fullBackupContent': 'secure_store_backup_rules',
                'dataExtractionRules': 'secure_store_data_extraction_rules'}


def check_backup_xml(legacy, modern):
    sections = []
    for xml, tag in ((legacy, 'full-backup-content'), (modern, 'data-extraction-rules')):
        root = ET.fromstring(xml)
        need(root.tag == tag and not root.attrib, 'wrong backup XML root')
        if tag == 'full-backup-content':
            sections.append(root)
        else:
            need([child.tag for child in root] == ['cloud-backup', 'device-transfer'], 'cloud or transfer rules missing')
            sections.extend(root)
    for section in sections:
        need(not section.attrib and [(child.tag, child.attrib, len(child)) for child in section] == [
            ('include', {'domain':'sharedpref','path':'.'}, 0),
            ('exclude', {'domain':'sharedpref','path':'SecureStore'}, 0),
        ], 'unexpected backup/transfer policy')


def permission_pin(env):
    allowed = {'android.permission.INTERNET', 'android.permission.ACCESS_NETWORK_STATE', 'android.permission.VIBRATE',
               'android.permission.WAKE_LOCK', 'android.permission.USE_BIOMETRIC', 'android.permission.USE_FINGERPRINT',
               PACKAGE+'.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION'}
    names = env.get('NAIKAN_ANDROID_REVIEWED_PERMISSIONS', '').split(',')
    need(names == sorted(set(names)) and 'android.permission.INTERNET' in names and set(names) <= allowed,
         'reviewed Android permissions pin')
    return frozenset(names)


def check_manifest(xml, resource_ids=None, *, expected_permissions=None):
    root = ET.fromstring(xml)
    app = root.find('application')
    if app is None or root.tag != 'manifest' or root.get('package') != PACKAGE:
        raise GateError('manifest identity')
    need(all(app.get(A+k) == v for k,v in {'allowBackup':'false','usesCleartextTraffic':'false'}.items())
         and app.get(A+'testOnly','false') == 'false'
         and app.get(A+'enabled','true') == 'true' and app.get(A+'debuggable','false') == 'false'
         and app.get(A+'networkSecurityConfig') is None, 'manifest safety flags')
    for attr, name in BACKUP_RULES.items():
        expected = {'@xml/'+name}
        if resource_ids is not None:
            expected |= {'@'+PACKAGE+':xml/'+name, '@ref/'+resource_ids[name], '@'+resource_ids[name]}
        need(app.get(A+attr) in expected, 'wrong manifest backup/transfer references')
    need(root.find('instrumentation') is None, 'instrumentation in ordinary APK')
    expected = permission_pin(os.environ) if expected_permissions is None else expected_permissions
    permissions = [el for el in root if el.tag.startswith('uses-permission')]
    need(all(el.tag == 'uses-permission' and set(el.attrib) == {A+'name'} and not len(el) for el in permissions)
         and len(permissions) == len(expected) and {el.get(A+'name') for el in permissions} == expected,
         'unexpected or missing manifest permission')
    launcher = []
    schemes = set()
    main_filters = 0
    for el in app:
        if el.tag in ('activity','activity-alias','service','receiver','provider'):
            name = el.get(A+'name','')
            need(name and not FIXTURE.search(name), 'fixture or unnamed component')
            main = el.tag == 'activity' and name in ('.MainActivity',PACKAGE+'.MainActivity')
            if main:
                need(el.get(A+'enabled','true') == 'true', 'disabled MainActivity')
            need(el.get(A+'exported','false') == ('true' if main else 'false') or
                 (el.tag=='receiver' and name=='androidx.profileinstaller.ProfileInstallReceiver' and
                  el.get(A+'exported')=='true' and el.get(A+'permission')=='android.permission.DUMP'), 'unexpected exported component')
            if not main and el.findall('intent-filter'):
                need(el.get(A+'exported') in ('true','false'), 'implicit exported component')
            if el.tag == 'provider':
                authorities = el.get(A+'authorities','').split(';')
                need(all(a.startswith(PACKAGE+'.') for a in authorities), 'provider authority collision')
            for f in el.findall('intent-filter'):
                actions = {i.get(A+'name') for i in f.findall('action')}
                cats = {i.get(A+'name') for i in f.findall('category')}
                if main:
                    main_filters += 1
                    launch_filter = actions == {'android.intent.action.MAIN'} and cats == {'android.intent.category.LAUNCHER'} and not f.findall('data')
                    link_filter = actions == {'android.intent.action.VIEW'} and cats == {'android.intent.category.DEFAULT','android.intent.category.BROWSABLE'} and len(f.findall('data')) == 1
                    need(not f.attrib and (launch_filter or link_filter) and
                         all(child.tag in ('action','category','data') for child in f), 'unexpected public intent-filter')
                if 'android.intent.category.LAUNCHER' in cats:
                    need(main and 'android.intent.action.MAIN' in actions, 'invalid launcher')
                    launcher.append(el)
                if 'android.intent.category.BROWSABLE' in cats or 'android.intent.action.VIEW' in actions:
                    items = f.findall('data')
                    need(main and items and all(i.attrib == {A+'scheme':SCHEME} for i in items), 'unexpected public link')
                    schemes.add(SCHEME)
    need(main_filters==2 and len(launcher)==1 and schemes=={SCHEME}, 'missing or duplicated launcher/scheme')
    return root, launcher[0]


def only(paths, gate):
    entries = sorted(set(paths))
    need(len(entries) == 1 and entries[0].is_file() and entries[0].stat().st_size > 0, gate)
    return entries[0]


def run_capture(argv, *, text=True):
    try:
        return subprocess.check_output(argv, stderr=subprocess.PIPE, text=text)
    except subprocess.CalledProcessError as exc:
        raise GateError(f'packaging tool exit={exc.returncode}') from None


def check_recomposed_map(composed, recorded):
    need(json.loads(composed) == json.loads(recorded), 'Metro/Hermes map composition mismatch')


def elf_build_id(notes):
    matches = re.findall(r'^\s*Build ID: ([0-9a-f]{16,128})\s*$', notes, re.M)
    need(len(matches) == 1, 'missing or ambiguous ELF Build ID')
    return matches[0]


def check_app_jni(build, archive, sdk):
    name = 'libappmodules.so'  # React Native default-app-setup CMake target
    linked = only([path for variant in ('Release', 'RelWithDebInfo')
                   for path in build.glob(f'intermediates/cxx/{variant}/*/obj/arm64-v8a/{name}')], 'app CMake link output')
    stripped = only(build.glob('intermediates/stripped_native_libs/release/stripReleaseDebugSymbols/out/lib/arm64-v8a/'+name), 'app JNI packaging input')
    packaged = archive.read('lib/arm64-v8a/'+name)
    need(stripped.read_bytes() == packaged, 'packaged JNI differs from app stripping output')
    readelf = sdk/'ndk/27.1.12297006/toolchains/llvm/prebuilt/linux-x86_64/bin/llvm-readelf'
    need(elf_build_id(run_capture([str(readelf),'-n',str(linked)])) ==
         elf_build_id(run_capture([str(readelf),'-n',str(stripped)])), 'app CMake and packaged JNI build IDs differ')


def check_packaged_labels(root, launcher, table, badging):
    unresolved = 'unresolved or ambiguous APK display label'
    apps = root.findall('application')
    need(len(apps) == 1, unresolved)
    need([el for el in apps[0].findall('activity')
          if el.get(A+'name') in ('.MainActivity', PACKAGE+'.MainActivity')] == [launcher], unresolved)

    def check(value):
        need(bool(value), unresolved)
        if value.startswith(('@', '?')):
            rid = re.fullmatch(r'@(?:ref/)?(0x[0-9a-f]{8})', value)
            name = re.fullmatch(r'@(?:'+re.escape(PACKAGE)+r':)?(string/[a-zA-Z0-9_.]+)', value)
            need(rid or name, unresolved)
            # aapt2 uses two spaces per package/type/resource/config level.
            # Require one local string and a single unqualified, plain value;
            # do not guess on references, locale/config variants or flag rows.
            packages = re.findall(r'^Package name=([^\n]*)$', table, re.M)
            need(len(packages) == 1, unresolved)
            package_id = re.fullmatch(re.escape(PACKAGE)+r' id=([0-9a-f]{2})', packages[0])
            need(package_id, unresolved)
            entries = re.findall(r'^ {4}resource (0x[0-9a-f]{8}) (\S+)[^\n]*\n'
                                 r'((?: {6}[^\n]*\n|\n)*)', table, re.M)
            matches = [(key, rows) for entry_id, key, rows in entries
                       if entry_id.startswith('0x'+package_id[1]) and
                       (entry_id == rid[1] if rid else key == name[1])]
            need(len(matches) == 1 and matches[0][0].startswith('string/'), unresolved)
            text = re.fullmatch(r' {6}\(\) (?:\(string\) )?"([^"\r\n]*)"\n'
                                r'(?: {6}Flag disabled values:\n)?', matches[0][1])
            need(text, unresolved)
            value = text[1]
        need(value == 'Naikan', 'APK display label mismatch')

    check(apps[0].get(A+'label'))
    # The existing manifest policy rejects launcher aliases and any launcher
    # filter attributes. Its one admitted activity may override the app label.
    override = launcher.get(A+'label')
    if override is not None:
        check(override)
    # The XML rendering can look like a reference even for a literal beginning
    # with '@'. Cross-check AAPT's resolved, typed default labels as well.
    app_labels = re.findall(r'^application-label[^\n]*$', badging, re.M)
    launcher_rows = re.findall(r'^launchable-activity:[^\n]*$', badging, re.M)
    need("application-label:'Naikan'" in app_labels and
         sum(row.startswith('application-label:') for row in app_labels) == 1 and
         all(re.fullmatch(r"application-label(?:-[a-zA-Z0-9+_-]+)?:'Naikan'", row)
             for row in app_labels) and len(launcher_rows) == 1, unresolved)
    activity_label = 'Naikan' if override is not None else ''
    need(re.fullmatch(r"launchable-activity: +name='"+re.escape(PACKAGE+'.MainActivity')+
                      r"' +label='"+activity_label+r"' icon='[^'\r\n]*'", launcher_rows[0]),
         'APK display label mismatch')


def read_packaged_backup_rules(apk, table, analyzer):
    pattern = r'^[ \t]*resource (0x[0-9a-f]{8}) (\S+)[^\n]*\n((?:[ \t]+\([^\n]+\n)+)'
    entries = re.findall(pattern, table, re.M)
    ids, xml = {}, []
    for name in BACKUP_RULES.values():
        matches = [(rid, values) for rid, key, values in entries
                   if key in ('xml/'+name, PACKAGE+':xml/'+name)]
        need(len(matches) == 1, 'missing or ambiguous packaged backup resource')
        rid, values = matches[0]
        rows = values.strip().splitlines()
        match = re.fullmatch(r'\(\)\s+\(file\)\s+(res/[\w./-]+\.xml)\s+type=XML', rows[0].strip()) if len(rows) == 1 else None
        if match is None or '..' in Path(match[1]).parts:
            raise GateError('backup resource is not one default XML')
        ids[name] = rid
        xml.append(run_capture([str(analyzer), 'resources', 'xml', '--file', '/'+match[1], str(apk)]))
    check_backup_xml(*xml)
    return ids


# Reject common accidental secrets and development artifacts. This complements,
# not replaces, the independent public-safe source/diff review before launch.
SECRET_BYTES = re.compile(rb'github_pat_[A-Za-z0-9_]{50,}|gh[pousr]_[A-Za-z0-9]{36,}|-----BEGIN (?:[A-Z0-9]+ )?PRIVATE KEY-----|AIza[A-Za-z0-9_-]{35}|(?:AKIA|ASIA)[A-Z0-9]{16}')
PRIVATE_MEMBER = re.compile(r'(^|/)(?:\.env(?:[./]|$)|google-services\.json$)|\.(?:map|jks|keystore|p12|pfx|pem|key|log)$', re.I)


def check_public_members(archive):
    names = archive.namelist()
    need(len(set(names)) == len(names), 'duplicate APK entries')
    for info in archive.infolist():
        need(not FIXTURE.search(info.filename) and not PRIVATE_MEMBER.search(info.filename), 'unexpected APK entries')
        with archive.open(info) as member:
            overlap = b''
            for chunk in iter(lambda: member.read(1 << 20), b''):
                window = overlap + chunk
                need(not SECRET_BYTES.search(window), 'possible embedded credential')
                overlap = window[-128:]


def check_native_archive(archive):
    libs = {n for n in archive.namelist() if n.startswith('lib/') and n.endswith('.so')}
    need(all(len(n.split('/')) == 3 for n in libs) and
         {n.split('/')[1] for n in libs} == {'arm64-v8a'} and
         {'lib/arm64-v8a/libreactnative.so','lib/arm64-v8a/libexpo-modules-core.so'} <= libs and
         bool({'lib/arm64-v8a/libhermes.so','lib/arm64-v8a/libhermesvm.so'} & libs), 'ABI/JNI libraries')
    for name in libs:
        with archive.open(name) as fp:
            prefix = fp.read(20)
        need(prefix[:6] == b'\x7fELF\x02\x01' and prefix[18:20] == b'\xb7\0', 'non-AArch64 ELF')


def check_package(root, apk, sdk, tools, temp):
    build = root/'android/app/build'
    manifest = only(build.glob('intermediates/merged_manifests/release/processReleaseManifest/AndroidManifest.xml'), 'release merged manifest')
    check_manifest(manifest.read_text())
    analyzer = sdk/'cmdline-tools/latest/bin/apkanalyzer'
    table = run_capture([str(tools/'aapt2'), 'dump', 'resources', str(apk)], text=False).decode('utf-8')
    ids = read_packaged_backup_rules(apk, table, analyzer)
    manifest_root, launcher = check_manifest(run_capture([str(analyzer),'manifest','print',str(apk)]), ids)
    badging = run_capture([str(tools/'aapt2'), 'dump', 'badging', str(apk)])
    check_packaged_labels(manifest_root, launcher, table, badging)
    registration = only((root/'node_modules/expo/android/build/generated/expo').rglob('ExpoModulesPackageList.kt'), 'generated registration')
    body = registration.read_text()
    module_map = re.search(r'val modulesMap:[^\n]+\bmapOf\(\n(.*?)^\s*\)', body, re.S | re.M)
    need(module_map and all(len(re.findall(r'^\s*'+re.escape(m)+r'::class\.java to (?:null|"[^"\n]+"),?\s*$',
                                          module_map[1], re.M)) == 1 for m in MODULES)
         and not FIXTURE.search(body), 'wrong Expo registration')
    maps = build/'intermediates/sourcemaps/react/release'
    final_map = (build/'generated/sourcemaps/react/release/index.android.bundle.map').read_text()
    recomposed = temp/'recomposed.map'
    run_capture(['node', str(root/'node_modules/react-native/scripts/compose-source-maps.js'),
                 str(maps/'index.android.bundle.packager.map'), str(maps/'index.android.bundle.compiler.map'),
                 '-o', str(recomposed)])
    check_recomposed_map(recomposed.read_text(), final_map)
    check_maps(json.loads(final_map))
    generated = (build/'generated/assets/react/release/index.android.bundle').read_bytes()
    with zipfile.ZipFile(apk) as z:
        check_public_members(z)
        bundle = z.read('assets/index.android.bundle')
        need(bundle == generated, 'embedded bundle differs from release build')
        check_hbc(bundle)
        check_native_archive(z)
        check_app_jni(build, z, sdk)
    print('release package verified: manifest, display labels, generated registration, arm64 JNI, HBC and product map; DEX class inspection not assessed')


def check_log(path):
    states = {m[1]:m[2] for m in re.finditer(r'^> Task (\S+)(?: (.*))?$',path.read_text(),re.M)}
    ran = {k for k,v in states.items() if v is None}
    for task in (':naikan-github-network:compileReleaseKotlin', ':naikan-private-storage:compileReleaseKotlin',
                 ':app:compileReleaseKotlin', ':app:createBundleReleaseJsAndAssets', ':app:processReleaseManifest'):
        need(task in ran, 'missing executed task '+task)
    need(any(re.fullmatch(r':app:buildCMake[^\[]+\[arm64-v8a\]', k) for k in ran), 'missing app arm64 native build task')
    print('Gradle evidence: Kotlin, bundle, merged manifest and app arm64 native build tasks completed')


if __name__ == '__main__':
    try:
        mode, *args = sys.argv[1:]
        if mode == 'event' and not args:
            check_event(json.loads(Path(os.environ['GITHUB_EVENT_PATH']).read_text()), os.environ, git(Path.cwd(),'rev-parse','HEAD'))
            print(f"candidate={os.environ['GITHUB_SHA']} run={os.environ['GITHUB_RUN_ID']} attempt=1")
        elif mode == 'source' and len(args)==1: check_source(Path(args[0]))
        elif mode == 'wrapper' and len(args)==1: check_wrapper(Path(args[0]))
        elif mode == 'prebuild-delta' and len(args)==1:
            root = Path(args[0])
            check_package_delta(json.loads(git(root, 'show', 'HEAD:package.json')), json.loads((root/'package.json').read_text()))
            need(set(git(root, 'ls-files', '--others', '--exclude-standard').splitlines()) <= {'app.config.js'}, 'unexpected untracked source')
        elif mode == 'unsigned' and len(args)==1: check_unsigned_structure(Path(args[0]))
        elif mode == 'gradle-log' and len(args)==1: check_log(Path(args[0]))
        elif mode == 'package' and len(args)==5: check_package(*map(Path,args))
        else: raise GateError('invalid verifier command')
    except (ValueError, OSError, KeyError, ET.ParseError, zipfile.BadZipFile, subprocess.SubprocessError) as exc:
        # Error text from parser/IO exceptions may include paths or raw values.
        print('Validation failed: '+(str(exc) if type(exc) is GateError else type(exc).__name__),file=sys.stderr)
        sys.exit(1)
