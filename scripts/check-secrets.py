"""Check workspace sources and built browser assets without echoing key material."""
import subprocess
from pathlib import Path

root=Path(__file__).resolve().parents[1]
env=root/".env"
lines=env.read_bytes().splitlines() if env.exists() else []
key=next((v.partition(b"=")[2].strip().strip(b"""'" """) for v in lines if v.startswith(b"PCSS_API_KEY=")),b"")
tracked=subprocess.check_output(["git","ls-files","-co","--exclude-standard","-z"],cwd=root).split(b"\0")
if b".env" in tracked:
    raise SystemExit("Local environment is not ignored.")
files=[root/p.decode() for p in tracked if p]+list((root/"frontend/.next/static").rglob("*"))
for path in files:
    if key and path.is_file() and key in path.read_bytes():
        raise SystemExit("Configured credential found in "+str(path.relative_to(root)))
print("Checked project files and available static assets; .env excluded.")
