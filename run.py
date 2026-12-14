from pathlib import Path
import os
import shutil
import subprocess
import sys
import threading
import time
from urllib.request import urlopen
import webbrowser

ROOT = Path(__file__).resolve().parent
FRONTEND = ROOT / "frontend"
URL = "http://127.0.0.1:8000"
DEV = "--dev" in sys.argv


def run(command, cwd=ROOT):
    subprocess.run(command, cwd=cwd, check=True)


def open_when_ready():
    for _ in range(100):
        try:
            with urlopen(f"{URL}/api/health", timeout=1) as response:
                if response.status == 200:
                    webbrowser.open(URL)
                    return
        except OSError:
            time.sleep(.25)


def main():
    if sys.version_info < (3, 11):
        raise SystemExit("SkipCast requires Python 3.11 or newer.")
    venv = ROOT / ".venv"
    python = venv / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
    if not python.is_file():
        run([sys.executable, "-m", "venv", str(venv)])
    requirements = ROOT / "requirements.txt"
    stamp = venv / "skipcast-requirements.txt"
    if not stamp.exists() or stamp.read_bytes() != requirements.read_bytes():
        run([str(python), "-m", "pip", "install", "-r", str(requirements)])
        stamp.write_bytes(requirements.read_bytes())

    if DEV or not (FRONTEND / "dist/index.html").exists():
        npm = shutil.which("npm.cmd" if os.name == "nt" else "npm")
        if not npm:
            raise SystemExit("Install Node.js 20 or newer to build SkipCast.")
        if not (FRONTEND / "node_modules/vite").exists():
            run([npm, "ci" if (FRONTEND / "package-lock.json").exists() else "install"], FRONTEND)
        if not DEV:
            run([npm, "run", "build"], FRONTEND)

    command = [str(python), "-m", "uvicorn", "backend.main:app", "--host", "127.0.0.1", "--port", "8000", "--no-access-log"]
    if DEV:
        backend = subprocess.Popen([*command, "--reload"], cwd=ROOT)
        try:
            run([npm, "run", "dev"], FRONTEND)
        finally:
            backend.terminate()
            backend.wait()
    else:
        if "--no-browser" not in sys.argv:
            threading.Thread(target=open_when_ready, daemon=True).start()
        run(command)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        pass
    except subprocess.CalledProcessError as exc:
        raise SystemExit(exc.returncode)

