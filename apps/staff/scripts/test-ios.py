"""Run the staff UI tests on a simulator with the selected build's three test accounts."""
import argparse
import json
import os
import plistlib
import re
import subprocess
import tempfile
from pathlib import Path
from xml.parsers.expat import ExpatError

ROOT = Path(__file__).resolve().parents[3]
ALERT_TEST = os.environ.get("CAFE_SIMULATOR_ALERTS") == "1"
ORDER_FLOW = os.environ.get("CAFE_IOS_ORDER_FLOW")
BUILD = ROOT / (".local/ios-order" if ORDER_FLOW else ".local/ios-alerts" if ALERT_TEST else ".local/ios") / "Build/Products"
HOST = os.environ.get("CAFE_TEST_HOST", "cafe")
CREDENTIAL_KEYS = {
    "CAFE_ADMIN_PASSWORD": "admin",
    "CAFE_SALES_PASSWORD": "sales",
    "CAFE_ORDER_PASSWORD": "orders",
}
PREVIEW_ORIGIN = re.compile(r"https://(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}")
TUNNEL_ORIGIN = "http://localhost:8000"
LOOPBACK_ORIGIN = re.compile(r"http://(?:localhost|127\.0\.0\.1):([1-9][0-9]{0,4})")


def credentials():
    if all(os.environ.get(k) for k in CREDENTIAL_KEYS):
        return {k: os.environ[k] for k in CREDENTIAL_KEYS}
    if not re.fullmatch("[A-Za-z0-9][A-Za-z0-9._-]*", HOST):
        raise ValueError("Invalid test host")
    output = subprocess.check_output([
        "ssh", "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes", HOST,
        "grep -E '^CAFE_(ADMIN|SALES|ORDER)_PASSWORD=' /etc/jiangjianghao-test.env",
    ], text=True)
    pairs = dict(line.split("=", 1) for line in output.splitlines())
    if not all(pairs.get(k) for k in CREDENTIAL_KEYS):
        raise SystemExit("The test host must provide all three staff credentials")
    return {k: pairs[k] for k in CREDENTIAL_KEYS}


def app_info(configuration):
    info = BUILD / f"{configuration}-iphonesimulator/CafeStaffHost.app/Info.plist"
    try:
        settings = plistlib.loads(info.read_bytes())
    except (OSError, ValueError, ExpatError, plistlib.InvalidFileException):
        raise SystemExit(f"Missing or invalid {configuration} app Info.plist") from None
    if not isinstance(settings, dict):
        raise SystemExit(f"Invalid {configuration} app Info.plist")
    return settings


def debug_origin():
    # XCTest taps the development option. Check that exact target before reading any accounts.
    picker = app_info("Debug").get("CafeDebugEnvironments")
    origin = picker.get("developmentOrigin") if isinstance(picker, dict) else None
    match = LOOPBACK_ORIGIN.fullmatch(origin) if isinstance(origin, str) else None
    if not match or int(match[1]) > 65535:
        raise SystemExit("The Debug development environment must be an HTTP loopback origin with a valid port")
    if ALERT_TEST:
        # test-ios-alerts.cjs builds the URL from the disposable Go server's port.
        expected = "http://localhost:" + os.environ.get("CAFE_PORT", "")
    else:
        expected = os.environ.get("CAFE_API_BASE_URL", "" if ORDER_FLOW else TUNNEL_ORIGIN)
    if origin != expected:
        raise SystemExit("The Debug development environment does not match the expected local service")
    if not ORDER_FLOW and (ALERT_TEST or origin != TUNNEL_ORIGIN) and not all(os.environ.get(k) for k in CREDENTIAL_KEYS):
        raise SystemExit("A custom local service requires its own three staff credentials")
    return origin


def preview_credentials():
    origin = app_info("Test").get("CAFE_API_BASE_URL")
    if not isinstance(origin, str) or not PREVIEW_ORIGIN.fullmatch(origin):
        raise SystemExit("The Test app must use an HTTPS domain without a port or path")
    try:
        accounts = json.loads((ROOT / ".local/experience/accounts.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        raise SystemExit("Missing or invalid preview accounts file") from None
    if not isinstance(accounts, dict) or accounts.get("origin") != origin:
        raise SystemExit("The Test app and preview accounts must have the same origin")
    passwords = {key: accounts.get(role) for key, role in CREDENTIAL_KEYS.items()}
    if not all(isinstance(value, str) and value.strip() for value in passwords.values()):
        raise SystemExit("The preview must provide all three staff credentials")
    return passwords


def order_fixture(origin):
    """Supply only the XCTest runner with the isolated mini-program receipt."""
    folder = Path(ORDER_FLOW).resolve()
    if not folder.is_relative_to((ROOT / ".local").resolve()):
        raise SystemExit("Order fixtures must be under .local")
    binary = BUILD / "Debug-iphonesimulator/CafeStaffHost.app/CafeStaffHost.debug.dylib"
    image = binary.read_bytes()
    if not any(origin.encode(codec) + termination in image for codec, termination in
               (("utf-8", b"\x00"), ("utf-16le", b"\x00\x00"))):
        raise SystemExit("Build the Debug order app against the specified local origin first")
    credentials_path = folder / "staff.json"
    if credentials_path.stat().st_mode & 0o077:
        raise SystemExit("The staff fixture must be private")
    staff = json.loads(credentials_path.read_text())
    if not all(isinstance(staff.get(key), str) and staff[key].strip() for key in CREDENTIAL_KEYS):
        raise SystemExit("All three temporary staff accounts are required")
    order = json.loads((folder / "expected.json").read_text())
    if order["status"] != "UNPAID" or not all(order[k] for k in ("orderId", "name", "customerName")):
        raise SystemExit("A new unpaid order is required")
    copy = json.loads((ROOT / "apps/staff/resources/zh-Hans.json").read_text())["Copy"]
    spec = order.get("specName")
    if not spec:
        grams = order["weightGrams"]
        spec = f'{grams / 1000:g}{copy["kg"]}' if grams >= 1000 else f'{grams}{copy["grams"]}'
    amount = order["totalFen"]
    expected = {key: copy[key] for key in ("pending", "total", "team", "own", "teamOrder", "ownOrder", "dispatchRole")}
    expected.update(
        id=order["orderId"], customer=order["customerName"], title=copy["orderDetail"],
        line=order["name"] + copy["gap"] + spec + copy["itemMark"] + str(order["quantity"]) + copy["bags"],
        amount=f'{copy["currency"]}{amount // 100}.{amount % 100:02d}', unpaid=copy["orderUnpaid"],
        notice=copy["newOrder"] + copy["gap"] + order["orderId"], unread=copy["newMessage"],
        prohibited=[copy[key] for key in ("getPaid", "received", "carrier", "number", "ship")],
    )
    return {key: staff[key] for key in CREDENTIAL_KEYS}, json.dumps(expected, ensure_ascii=False)


def main(device, configuration):
    if not re.fullmatch(r"[a-fA-F0-9-]{36}", device):
        raise ValueError("Pass an iOS simulator UDID")
    preview = configuration == "Test"
    if ORDER_FLOW and (preview or ALERT_TEST):
        raise SystemExit("Order checks require an isolated Debug build")
    if preview and ALERT_TEST:
        raise SystemExit("Simulator notification checks require Debug")
    scheme = "CafeStaffHost-Test" if preview else "CafeStaffHost"
    drafts = BUILD.glob(f"{scheme}_iphonesimulator*-arm64.xctestrun")
    draft = max(drafts, key=lambda file: file.stat().st_mtime_ns, default=None)
    if draft is None:
        raise SystemExit(f"Run build-for-testing for {scheme} first")
    config = plistlib.loads(draft.read_bytes())
    test = config["CafeStaffUITests"]
    # Both schemes share a products directory. Never send passwords to a stale target.
    prefix = f"__TESTROOT__/{configuration}-iphonesimulator/"
    if (test.get("UITargetAppPath") != prefix + "CafeStaffHost.app" or
            test.get("TestHostPath") != prefix + "CafeStaffUITests-Runner.app"):
        raise SystemExit(f"Test plan does not target the {configuration} app and runner")
    test_vars = test["EnvironmentVariables"]
    test_method = "testAllStaffRoles"
    if CREDENTIAL_KEYS.keys() & test.get("UITargetAppEnvironmentVariables", {}).keys():
        raise SystemExit("Staff credentials must not be present in the app launch environment")
    if not preview:
        origin = debug_origin()
    if ORDER_FLOW:
        secrets, test_vars["CAFE_IOS_EXPECTED_ORDER"] = order_fixture(origin)
        test_method = "testMiniOrderVisibility"
    elif preview:
        secrets = preview_credentials()
    elif ALERT_TEST:
        # An isolated run must never use credentials from the remote test server.
        secrets = {k: os.environ[k] for k in CREDENTIAL_KEYS}
        test_vars.update(CAFE_SIMULATOR_ALERTS="1", CAFE_SIMULATOR_ORDER=os.environ["CAFE_SIMULATOR_ORDER"])
    else:
        secrets = credentials()
    test_vars.update(secrets)
    # Xcode resolves __TESTROOT__ relative to this short-lived, mode-0600 file.
    with tempfile.NamedTemporaryFile(dir=BUILD, suffix=".xctestrun") as run:
        plistlib.dump(config, run)
        run.flush()
        command = [
            "xcodebuild", "test-without-building", "-xctestrun", run.name,
            "-destination", "platform=iOS Simulator,id=" + device,
            "-parallel-testing-enabled", "NO", "-collect-test-diagnostics", "never",
            "-test-timeouts-enabled", "YES", "-default-test-execution-time-allowance", "210",
            "-only-testing:CafeStaffUITests/WorkspaceTests/" + test_method,
        ]
        env = {k: v for k, v in os.environ.items() if k.removeprefix("SIMCTL_CHILD_") not in CREDENTIAL_KEYS}
        process = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, env=env)
        passed = False
        for line in process.stdout:
            # XCTest keyboard activity can contain raw or escaped field values.
            if "type " in line.lower() or "typeText" in line:
                continue
            for value in sorted(secrets.values(), key=len, reverse=True):
                line = line.replace(value, "***")
            if test_method in line and "passed" in line:
                passed = True
            print(line, end="", flush=True)
        if process.wait() or not passed:
            raise SystemExit("iOS UI checks did not pass")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("device", help="iOS simulator UDID")
    parser.add_argument("--configuration", choices=("Debug", "Test"), default="Debug")
    args = parser.parse_args()
    main(args.device, args.configuration)
