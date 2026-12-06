"""Run the opt-in simulator integration suite against a temporary local API."""

import os
from pathlib import Path
import socket
import subprocess
import sys
from tempfile import TemporaryDirectory
import time
from urllib.error import URLError
from urllib.request import urlopen

root = Path.cwd()

with TemporaryDirectory() as directory:
    output = Path(directory)
    fixtures = {}
    for key, module in (
        ("FORGEYI_E2E_FIXTURES", "tests.optimization.test_full_scope_workflow"),
        ("FORGEYI_E2E_DEMAND", "tests.optimization.test_demand_expansion"),
    ):
        path = output / f"{key}.json"
        with path.open("w") as stream:
            subprocess.run([sys.executable, "-m", module], cwd=root / "backend", stdout=stream, check=True)
        fixtures[key] = str(path)

    with socket.socket() as reserve:
        reserve.bind(("127.0.0.1", 0))
        port = reserve.getsockname()[1]

    api = f"http://127.0.0.1:{port}"
    with subprocess.Popen([
        sys.executable, "-m", "uvicorn", "app.main:app", "--app-dir", str(root / "backend"),
        "--host", "127.0.0.1", "--port", str(port), "--no-access-log",
    ]) as server:
        try:
            for _ in range(100):
                if server.poll() is not None:
                    raise RuntimeError("The simulator test server exited before it became ready.")
                try:
                    with urlopen(f"{api}/api/v1/health", timeout=1):
                        break
                except URLError:
                    time.sleep(.1)
            else:
                raise RuntimeError("The simulator test server did not become ready.")

            subprocess.run(
                ["npm", "test", "--", "FullScopeWorkflow.test.jsx"],
                cwd=root / "frontend", env={**os.environ, **fixtures, "FORGEYI_E2E_API": api},
                check=True,
            )
        finally:
            if server.poll() is None:
                server.terminate()
