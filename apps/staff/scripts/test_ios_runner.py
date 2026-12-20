"""Exercise the runner CLI with private fixtures and no simulator, SSH or real accounts."""
import contextlib
import io
import json
import os
import plistlib
import runpy
import secrets
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

DEVICE = "A" * 36
ORIGIN = "https://preview.example.test"
TUNNEL = "http://localhost:8000"
KEYS = ("CAFE_ADMIN_PASSWORD", "CAFE_SALES_PASSWORD", "CAFE_ORDER_PASSWORD")


class IOSRunnerTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name)
        self.script = root / "apps/staff/scripts/test-ios.py"
        self.script.parent.mkdir(parents=True)
        shutil.copyfile(Path(__file__).with_name("test-ios.py"), self.script)
        self.build = root / ".local/ios/Build/Products"
        self.build.mkdir(parents=True)
        self.plan("CafeStaffHost", "Debug")
        self.plan("CafeStaffHost-Test", "Test")
        self.debug_info = self.build / "Debug-iphonesimulator/CafeStaffHost.app/Info.plist"
        self.debug_info.parent.mkdir(parents=True)
        self.debug_origin(TUNNEL)
        self.info = self.build / "Test-iphonesimulator/CafeStaffHost.app/Info.plist"
        self.info.parent.mkdir(parents=True)
        self.info.write_bytes(plistlib.dumps({"CAFE_API_BASE_URL": ORIGIN}))
        self.file = root / ".local/experience/accounts.json"
        self.file.parent.mkdir()
        self.preview = {role: secrets.token_hex(8) for role in ("admin", "sales", "orders")}
        self.file.write_text(json.dumps(dict(self.preview, origin=ORIGIN)))
        self.env = {key: secrets.token_hex(8) for key in KEYS}
        self.output = io.StringIO()
        self.launch = Mock(side_effect=self.capture)
        self.fetch = Mock(side_effect=AssertionError("Unexpected SSH"))

    def debug_origin(self, origin):
        self.debug_info.write_bytes(plistlib.dumps({"CafeDebugEnvironments": {
            "developmentOrigin": origin, "testOrigin": ORIGIN, "productionOrigin": "",
        }}))

    def debug_refused(self):
        with self.assertRaises(SystemExit):
            self.invoke()
        self.launch.assert_not_called()

    def plan(self, scheme, configuration, app_vars=None):
        prefix = "__TESTROOT__/" + configuration + "-iphonesimulator/"
        path = self.build / (scheme + "_iphonesimulator26.4-arm64.xctestrun")
        path.write_bytes(plistlib.dumps({"CafeStaffUITests": {
            "TestHostPath": prefix + "CafeStaffUITests-Runner.app",
            "UITargetAppPath": prefix + "CafeStaffHost.app",
            "EnvironmentVariables": {},
            "UITargetAppEnvironmentVariables": app_vars or {},
        }}))

    def capture(self, cmd, env, **kwargs):
        self.assertEqual(cmd[:2], ["xcodebuild", "test-without-building"])
        self.assertFalse(set(env).intersection(KEYS))
        self.assertFalse(any("SIMCTL_CHILD_" + key in env for key in KEYS))
        self.run_file = Path(cmd[cmd.index("-xctestrun") + 1])
        self.assertEqual(self.run_file.stat().st_mode & 0o777, 0o600)
        self.test = plistlib.loads(self.run_file.read_bytes())["CafeStaffUITests"]
        self.selector = next(item for item in cmd if item.startswith("-only-testing:"))
        method = self.selector.rsplit("/", 1)[1]
        process = Mock(stdout=[*self.preview.values(), method + " passed\n"])
        process.wait.return_value = 0
        return process

    def invoke(self, *args):
        with patch.dict(os.environ, self.env, clear=True), \
                patch("sys.argv", [str(self.script), DEVICE, *args]), \
                patch("subprocess.check_output", self.fetch), \
                patch("subprocess.Popen", self.launch), contextlib.redirect_stdout(self.output):
            runpy.run_path(str(self.script), run_name="__main__")

    def refused(self):
        with self.assertRaises(SystemExit):
            self.invoke("--configuration", "Test")
        self.launch.assert_not_called()

    def test_selects_matching_app_and_preview_accounts_only_for_runner(self):
        self.env["SIMCTL_CHILD_CAFE_ADMIN_PASSWORD"] = secrets.token_hex(8)
        original = self.file.read_bytes()
        self.invoke("--configuration", "Test")
        self.assertIn("/Test-iphonesimulator/", self.test["UITargetAppPath"])
        self.assertEqual(self.test["EnvironmentVariables"], dict(zip(KEYS, self.preview.values())))
        self.assertEqual(self.test["UITargetAppEnvironmentVariables"], {})
        self.assertEqual(self.file.read_bytes(), original)
        self.assertFalse(self.run_file.exists())
        for value in self.preview.values():
            self.assertNotIn(value, self.output.getvalue())

    def test_refuses_different_or_non_https_origin(self):
        for origin in ("https://other.example.test", "http://preview.example.test", ORIGIN + "/api"):
            with self.subTest(origin=origin):
                if origin != "https://other.example.test":
                    self.file.write_text(json.dumps(dict(self.preview, origin=origin)))
                self.info.write_bytes(plistlib.dumps({"CAFE_API_BASE_URL": origin}))
                self.refused()

    def test_refuses_misdirected_plan(self):
        self.plan("CafeStaffHost-Test", "Debug")
        self.refused()

    def test_refuses_credentials_in_app_launch_environment(self):
        self.plan("CafeStaffHost-Test", "Test", self.env)
        self.refused()

    def test_no_fallback_for_invalid_app_info(self):
        self.info.unlink()
        self.refused()
        for data in (b"<plist>", plistlib.dumps({}), plistlib.dumps([])):
            self.info.write_bytes(data)
            self.refused()

    def test_no_fallback_for_missing_or_invalid_accounts(self):
        self.file.unlink()
        self.refused()
        self.env.clear()
        for data in ("{", json.dumps(dict(self.preview, origin=ORIGIN, orders=" "))):
            self.file.write_text(data)
            self.refused()

    def test_refuses_alert_mode(self):
        self.env.update(CAFE_SIMULATOR_ALERTS="1", CAFE_SIMULATOR_ORDER="fixture")
        self.refused()

    def test_debug_uses_existing_environment(self):
        self.file.unlink()
        self.invoke()
        self.assertIn("/Debug-iphonesimulator/", self.test["UITargetAppPath"])
        self.assertEqual(self.test["EnvironmentVariables"], self.env)

    def test_default_debug_tunnel_still_supports_its_own_accounts(self):
        accounts = self.env.copy()
        self.fetch = Mock(return_value="\n".join(f"{k}={v}" for k, v in accounts.items()))
        self.env.clear()
        self.invoke()
        self.fetch.assert_called_once()
        self.assertEqual(self.fetch.call_args.args[0][0], "ssh")
        self.assertEqual(self.test["EnvironmentVariables"], accounts)
        self.assertEqual(self.test["UITargetAppEnvironmentVariables"], {})

    def test_debug_refuses_missing_malformed_or_unrelated_picker_before_ssh(self):
        self.env.clear()
        self.debug_info.unlink()
        self.debug_refused()
        for data in (b"<plist>", plistlib.dumps([]), plistlib.dumps({"CAFE_API_BASE_URL": TUNNEL}),
                     plistlib.dumps({"CafeDebugEnvironments": []})):
            self.debug_info.write_bytes(data)
            self.debug_refused()
        for origin in (ORIGIN, "", TUNNEL + "1", 8000):
            self.debug_origin(origin)
            self.debug_refused()

    def test_debug_requires_exact_loopback_even_for_explicit_address(self):
        for origin in (ORIGIN, "http://localhost.example.test:8000", "http://localhost:65536",
                       "http://localhost:0", "http://localhost:8000/path", "http://127.0.0.1:8080/"):
            with self.subTest(origin=origin):
                self.debug_origin(origin)
                self.env["CAFE_API_BASE_URL"] = origin
                self.debug_refused()

    def test_debug_uses_explicit_local_build_and_credentials(self):
        local = "http://127.0.0.1:46511"
        self.env["CAFE_API_BASE_URL"] = local
        self.debug_refused()
        self.debug_origin(local)
        self.invoke()
        self.assertEqual(self.test["EnvironmentVariables"], {key: self.env[key] for key in KEYS})

    def test_debug_custom_port_must_not_use_tunnel_credentials(self):
        local = "http://localhost:8080"
        self.debug_origin(local)
        self.env = {"CAFE_API_BASE_URL": local}
        self.debug_refused()

    def test_debug_rejects_secrets_in_application_environment(self):
        self.plan("CafeStaffHost", "Debug", self.env)
        self.debug_refused()

    def test_debug_alerts_keep_isolated_products_and_order(self):
        self.debug_origin("http://localhost:45678")
        self.build.parents[1].rename(self.build.parents[1].with_name("ios-alerts"))
        self.env.update(CAFE_SIMULATOR_ALERTS="1", CAFE_SIMULATOR_ORDER="fixture", CAFE_PORT="45679")
        self.debug_refused()
        self.env["CAFE_PORT"] = "45678"
        self.invoke()
        self.assertEqual(self.test["EnvironmentVariables"], {k: v for k, v in self.env.items() if k != "CAFE_PORT"})

    def order_fixture(self):
        root = self.build.parents[2]
        folder = root / "fixture"
        folder.mkdir()
        private = folder / "staff.json"
        private.write_text(json.dumps(dict(zip(KEYS, self.preview.values()))))
        private.chmod(0o600)
        receipt = dict(status="UNPAID", orderId="QA-order", name="Sample", customerName="Buyer",
                       specName="Box", quantity=2, totalFen=12345)
        (folder / "expected.json").write_text(json.dumps(receipt))
        labels = self.script.parents[1] / "resources" / "zh-Hans.json"
        labels.parent.mkdir()
        shutil.copyfile(Path(__file__).resolve().parents[1] / "resources" / "zh-Hans.json", labels)
        local = "http://localhost:12345"
        self.debug_origin(local)
        app = self.debug_info.parent
        (app / "CafeStaffHost.debug.dylib").write_bytes((local + "\x00").encode("utf-16le"))
        self.build.parents[1].rename(root / "ios-order")
        self.debug_info = root / "ios-order/Build/Products" / self.debug_info.relative_to(self.build)
        self.env.update(CAFE_IOS_ORDER_FLOW=str(folder), CAFE_API_BASE_URL=local)
        return folder

    def test_order_flow_uses_only_isolated_runner_credentials(self):
        self.order_fixture()
        self.invoke()
        self.assertTrue(self.selector.endswith("/WorkspaceTests/testMiniOrderVisibility"))
        variables = self.test["EnvironmentVariables"]
        self.assertEqual({k: variables[k] for k in KEYS}, dict(zip(KEYS, self.preview.values())))
        self.assertEqual(json.loads(variables["CAFE_IOS_EXPECTED_ORDER"])["id"], "QA-order")
        self.assertEqual(self.test["UITargetAppEnvironmentVariables"], {})
        for value in self.preview.values():
            self.assertNotIn(value, self.output.getvalue())

    def test_order_flow_fails_closed_outside_matching_local_build(self):
        folder = self.order_fixture()
        self.refused()
        original = self.env["CAFE_API_BASE_URL"]
        for origin in (ORIGIN, original[:-1]):
            self.env["CAFE_API_BASE_URL"] = origin
            with self.assertRaises(SystemExit):
                self.invoke()
        self.env["CAFE_API_BASE_URL"] = original
        self.debug_origin(TUNNEL)
        self.debug_refused()
        self.debug_origin(original)
        (folder / "staff.json").chmod(0o644)
        with self.assertRaises(SystemExit):
            self.invoke()
        self.launch.assert_not_called()


if __name__ == "__main__":
    unittest.main()
