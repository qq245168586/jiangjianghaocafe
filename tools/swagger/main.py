"""Run developer Swagger or an isolated end-to-end verification."""

import argparse
import threading
import time
from pathlib import Path

import uvicorn
from gateway import application
from runtime import LOOPBACK, ROOT, backend, build


def main():
    if not __debug__:
        raise RuntimeError("Python assertions must stay enabled")
    parser = argparse.ArgumentParser()
    parser.add_argument("command", choices=["serve", "verify"])
    parser.add_argument("--binary", type=Path)
    parser.add_argument("--port", type=int)
    parser.add_argument("--backend-port", type=int)
    parser.add_argument("--state", type=Path)
    parser.add_argument("--report", type=Path, default=ROOT / ".local/tdd/swagger-results.json")
    opt = parser.parse_args()
    verify = opt.command == "verify"
    if verify and opt.state:
        parser.error("verification requires fresh test data")
    public_port = opt.port or (18480 if verify else 18000)
    port = opt.backend_port or (18481 if verify else 18443)
    binary = opt.binary.resolve() if opt.binary else build()
    with backend(binary, port, public_port, opt.state) as env:
        config = uvicorn.Config(
            application(env),
            host=LOOPBACK,
            port=public_port,
            access_log=False,
            log_level="warning",
            proxy_headers=False,
            server_header=False,
            timeout_graceful_shutdown=6,
        )
        server = uvicorn.Server(config)
        if not verify:

            def worker():
                env.process.wait()
                server.should_exit = True

            threading.Thread(target=worker, daemon=True).start()
            print(f"Swagger UI → http://{LOOPBACK}:{public_port}/docs", flush=True)
            server.run()
            if env.process.poll() is not None:
                raise RuntimeError("backend exited")
            return
        from check import validate

        thread = threading.Thread(target=server.run, daemon=True)
        thread.start()
        try:
            for _ in range(120):
                if server.started:
                    break
                if not thread.is_alive():
                    raise RuntimeError("test gateway startup failed")
                time.sleep(0.05)
            if not server.started:
                raise RuntimeError("gateway readiness timed out")
            validate(env, opt.report)
        finally:
            server.should_exit = True
            thread.join(timeout=12)


if __name__ == "__main__":
    main()
