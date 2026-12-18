"""Use the installed simulator and the server's three test accounts. No app login shortcuts."""
import os
import plistlib
import re
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
ALERT_TEST = os.environ.get("CAFE_SIMULATOR_ALERTS") == "1"
BUILD = ROOT / (".local/ios-alerts" if ALERT_TEST else ".local/ios") / "Build/Products"
HOST = os.environ.get("CAFE_TEST_HOST", "cafe")
CREDENTIAL_KEYS = ("CAFE_ADMIN_PASSWORD", "CAFE_SALES_PASSWORD", "CAFE_ORDER_PASSWORD")


def credentials():
    if all(os.environ.get(k) for k in CREDENTIAL_KEYS):
        return {k:os.environ[k] for k in CREDENTIAL_KEYS}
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


def main(device):
    if not re.fullmatch(r"[a-fA-F0-9-]{36}", device):
        raise ValueError("Pass an iOS simulator UDID")
    draft = next(BUILD.glob("CafeStaffHost_iphonesimulator*-arm64.xctestrun"))
    config = plistlib.loads(draft.read_bytes())
    test_vars = config["CafeStaffUITests"]["EnvironmentVariables"]
    if ALERT_TEST:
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
        ]
        process = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
                                   env={k:v for k,v in os.environ.items() if k not in CREDENTIAL_KEYS})
        passed = False
        for line in process.stdout:
            # XCTest keyboard activity can contain raw or escaped field values.
            if "type " in line.lower() or "typeText" in line:
                continue
            for value in sorted(secrets.values(), key=len, reverse=True):
                line = line.replace(value, "***")
            if "testAllStaffRoles" in line and "passed" in line:
                passed = True
            print(line, end="", flush=True)
        if process.wait() or not passed:
            raise SystemExit("iOS UI checks did not pass")


if __name__ == "__main__":
    main(sys.argv[1])
