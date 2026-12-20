"""Check Xcode environment isolation and optional built products without using accounts."""
import argparse
import pathlib
import plistlib
import subprocess
import unittest
import xml.etree.ElementTree as XML

HOST = pathlib.Path(__file__).resolve().parents[1] / 'iosApp'
PROJECT = HOST / 'CafeStaffHost.xcodeproj'
TEST = 'Test'
URL_KEY = 'CAFE_API_BASE_URL'
PRODUCT = None
DEBUG_PRODUCT = None
RELEASE_PRODUCT = None
RELEASE_ORIGIN = None
PICKER = 'CAFE_ENV_PICKER'
PICKER_KEY = 'CafeDebugEnvironments'


def linked_code(product, info):
    # A debug build may use a small launcher that loads the linked code from a dylib.
    name = info['CFBundleExecutable']
    debug_lib = product / (name + '.debug.dylib')
    return (debug_lib if debug_lib.exists() else product / name).read_bytes()


def contains_text(data, value):
    return any(value.encode(codec) in data for codec in ('utf-8', 'utf-16le', 'utf-16be'))


class EnvironmentTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        raw = subprocess.check_output(['plutil', '-convert', 'xml1', '-o', '-', PROJECT / 'project.pbxproj'])
        objects = plistlib.loads(raw)['objects']

        def configs(owner):
            ids = objects[owner['buildConfigurationList']]['buildConfigurations']
            return {objects[key]['name']: objects[key]['buildSettings'] for key in ids}

        project = next(t for t in objects.values() if t.get('isa') == 'PBXProject')
        target = next(t for t in objects.values() if t.get('isa') == 'PBXNativeTarget' and t['name'] == 'CafeStaffHost')
        cls.shared = configs(project)
        cls.settings = configs(target)
        script = next(objects[k]['shellScript'] for k in target['buildPhases'] if 'shellScript' in objects[k])
        cls.guard, separator, _ = script.partition('cd "$SRCROOT/.."')
        if not separator:
            raise AssertionError("Expected validation before the Gradle invocation")

    def test_rejects_mismatched_build_settings_before_compiling(self):
        domain = self.shared[TEST]['CAFE_TEST_DOMAIN']
        preview = 'https://' + domain
        production = 'https://release.example.invalid'
        for build, base, formal, allowed in (
                ('Debug', preview, '', True),
                ('Debug', preview + '/', '', False),
                ('Debug', 'http://localhost:8000', '', False),
                (TEST, production, production, False),
                ('Release', '', '', False),
                ('Release', preview, preview, False),
                ('Release', production, '', False),
                ('Release', 'https://other.example.invalid', production, False),
                ('Release', production, production, True)):
            with self.subTest(build=build, base=base, formal=formal):
                result = subprocess.run(['/bin/bash', '-c', self.guard], capture_output=True, env={
                    'CONFIGURATION': build, 'PLATFORM_NAME': 'iphoneos', 'CAFE_TEST_DOMAIN': domain,
                    URL_KEY: base, 'CAFE_PRODUCTION_ORIGIN': formal})
                self.assertEqual(result.returncode == 0, allowed, result.stdout)

    def test_schemes_keep_release_separate(self):
        for suffix, expected in (('', 'Debug'), ('-Test', TEST)):
            file = PROJECT / 'xcshareddata' / 'xcschemes' / ('CafeStaffHost' + suffix + '.xcscheme')
            self.assertTrue(file.is_file(), file.name)
            scheme = XML.parse(file)
            for action in ['LaunchAction', 'TestAction']:
                self.assertEqual(scheme.find(action).get('buildConfiguration'), expected)
            self.assertEqual(scheme.find('ArchiveAction').get('buildConfiguration'), 'Release')

    def test_no_http_exception_or_embedded_passwords(self):
        source = HOST / 'Config' / 'Info-Test.plist'
        self.assertTrue(source.is_file())
        info = plistlib.loads(source.read_bytes())
        self.assertNotIn('NSAppTransportSecurity', info)
        self.assertEqual(info[URL_KEY], '$(' + URL_KEY + ')')
        self.assertFalse(any('PASSWORD' in k.upper() for k in info))

    def test_picker_is_only_compiled_for_debug(self):
        for name, settings in self.shared.items():
            flags = settings.get('SWIFT_ACTIVE_COMPILATION_CONDITIONS', '')
            picker = name == 'Debug'
            self.assertEqual(PICKER in flags, picker, name)
            info = plistlib.loads((HOST / 'Config' / ('Info-' + name + '.plist')).read_bytes())
            self.assertEqual(PICKER_KEY in info, picker, name)

    def test_build_origins(self):
        settings, shared = self.settings, self.shared
        self.assertIn(TEST, settings)
        preview = {**shared[TEST], **settings[TEST]}
        self.assertEqual(preview['KOTLIN_FRAMEWORK_BUILD_TYPE'].lower(), 'debug')
        self.assertEqual(preview['APS_ENVIRONMENT'], 'development')
        self.assertEqual(preview[URL_KEY], 'https://$(CAFE_TEST_DOMAIN)')
        self.assertRegex(preview['CAFE_TEST_DOMAIN'], r'^(?:[a-z0-9-]+\.)+[a-z]+$')
        self.assertEqual(settings['Debug'][URL_KEY+'[sdk=iphonesimulator*]'], 'http://localhost:8000')
        self.assertEqual(shared['Debug']['CAFE_TEST_DOMAIN'], preview['CAFE_TEST_DOMAIN'])
        self.assertEqual(settings['Debug'][URL_KEY+'[sdk=iphoneos*]'], preview[URL_KEY])
        self.assertEqual(settings['Release'][URL_KEY], '$(CAFE_PRODUCTION_ORIGIN)')
        self.assertNotIn('CAFE_TEST_DOMAIN', settings['Release'])
        self.assertNotIn(preview['CAFE_TEST_DOMAIN'], str(settings['Release']))
        origin = 'https://' + preview['CAFE_TEST_DOMAIN']
        for app, picker in [(DEBUG_PRODUCT, True), (PRODUCT, False), (RELEASE_PRODUCT, False)]:
            if not app:
                continue
            info = plistlib.loads((app / 'Info.plist').read_bytes())
            code = linked_code(app, info)
            self.assertEqual(PICKER_KEY in info, picker, app)
            self.assertEqual(b'staff-environment-' in code, picker, app)
            if picker:
                options = info[PICKER_KEY]
                self.assertEqual(options['testOrigin'], origin)
                if info['DTPlatformName'] == 'iphoneos':
                    self.assertNotIn('localhost', str(options))
                    self.assertNotIn('127.0.0.1', str(options))
                else:
                    self.assertRegex(options['developmentOrigin'], r'^http://(localhost|127\.0\.0\.1):\d+$')
            if app == PRODUCT:
                self.assertEqual(info[URL_KEY], origin)
                self.assertNotIn('NSAppTransportSecurity', info)
                self.assertTrue(contains_text(code, origin), 'Missing HTTPS origin in linked KMP code')
                # The shared formatter concatenates the platform label at runtime.
                # PrivacyTest verifies the complete header on real Ktor requests.
                bridge = HOST.parent / 'composeApp/src/iosMain/kotlin/cafe/MainViewController.kt'
                self.assertIn('StaffPlatform.IOS.userAgent(', bridge.read_text())
                for marker in ('CafeStaff-', 'iOS', 'X-Session-Mode', 'X-Refresh-Token', '/sessions/refresh'):
                    self.assertTrue(contains_text(code, marker), f'Missing KMP client marker {marker}')
            if app == RELEASE_PRODUCT:
                self.assertNotIn('NSAppTransportSecurity', info)
                self.assertTrue(contains_text(code, RELEASE_ORIGIN), 'Missing production origin in linked KMP code')
                forbidden = (preview['CAFE_TEST_DOMAIN'], settings['Debug'][URL_KEY+'[sdk=iphonesimulator*]'],
                             PICKER_KEY, 'staff-environment-')
                for path in app.rglob('*'):
                    if path.is_file():
                        data = path.read_bytes()
                        for token in forbidden:
                            self.assertFalse(contains_text(data, token), f'{path.name} contains {token}')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--app', type=pathlib.Path)
    parser.add_argument('--debug-app', type=pathlib.Path)
    parser.add_argument('--release-app', type=pathlib.Path)
    parser.add_argument('--release-origin')
    args = parser.parse_args()
    if args.release_app and not args.release_origin:
        parser.error('--release-app requires --release-origin')
    PRODUCT, DEBUG_PRODUCT, RELEASE_PRODUCT = args.app, args.debug_app, args.release_app
    RELEASE_ORIGIN = args.release_origin
    unittest.main(argv=[__file__])
