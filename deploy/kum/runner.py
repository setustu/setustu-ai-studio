"""Yalıtılmış betik çalıştırıcı (stdlib). Unix soketinden bir istek alır, çalıştırır, sonucu döndürür.

İstek  (JSON, bağlantı yarı kapanınca biter):
  {"argv": [...], "timeoutMs": 60000, "work": {yol: base64}, "skill": {yol: base64}}   ya da {"ping": true}
Yanıt: {"exitCode", "stdout", "stderr", "changed": {yol: base64}, "deleted": [yol], "skipped": [yol]}

İstekler sırayla işlenir. Betik ayrı bir kullanıcıyla çalışır; dosyaları da o kullanıcı açar ve toplar, yani kök
süreç betiğin ürettiği hiçbir yola dokunmaz. Her çalıştırmadan sonra kullanıcının bütün süreçleri öldürülür,
/work, /tmp ve /dev/shm boşaltılır. Boşaltılamazsa süreç çıkar: konteyner yeniden başlar, tmpfs sıfırlanır.
"""
import base64
import hashlib
import json
import os
import resource
import selectors
import shutil
import signal
import socket
import stat
import subprocess
import sys
import time

SOCKET = "/soket/kum.sock"
UID = GID = 20517
WORK, SKILL = "/work", "/skill"
SCRATCH = (WORK, "/tmp", "/dev/shm")
META = ".studio"
MAX_REQUEST = 64 * 1024 * 1024
MAX_OUT_BYTES = 32 * 1024 * 1024
MAX_OUT_FILES = 500
MAX_STDOUT, MAX_STDERR = 200_000, 50_000
MAX_TIMEOUT = 120.0
ENV = {"PATH": "/usr/local/bin:/usr/bin:/bin", "HOME": "/tmp", "TMPDIR": "/tmp", "LANG": "C.UTF-8",
       "PYTHONDONTWRITEBYTECODE": "1", "PYTHONUNBUFFERED": "1"}


def as_user(fn):
    """fn'i betik kullanıcısıyla ayrı süreçte çalıştırır, JSON sonucunu döndürür."""
    r, w = os.pipe()
    pid = os.fork()
    if pid == 0:
        code = 1
        try:
            os.close(r)
            os.setgroups([])
            os.setresgid(GID, GID, GID)
            os.setresuid(UID, UID, UID)
            data = json.dumps(fn()).encode()
            with os.fdopen(w, "wb") as f:
                f.write(data)
            code = 0
        except BaseException as e:  # noqa: BLE001 - alt süreç her durumda çıkmalı
            print("alt süreç: %r" % e, file=sys.stderr, flush=True)
        finally:
            os._exit(code)
    os.close(w)
    with os.fdopen(r, "rb") as f:
        data = f.read()
    _, status = os.waitpid(pid, 0)
    if status:
        raise RuntimeError("alt süreç başarısız")
    return json.loads(data)


def safe(rel):
    parts = rel.split("/")
    if not rel or rel.startswith("/") or "\0" in rel or any(p in ("", ".", "..") for p in parts) or parts[0] == META:
        raise ValueError("geçersiz yol: %r" % rel)
    return rel


def unpack(root, files, mode):
    for rel, data in files.items():
        full = os.path.join(root, safe(rel))
        os.makedirs(os.path.dirname(full), exist_ok=True)
        fd = os.open(full, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, mode)
        with os.fdopen(fd, "wb") as f:
            f.write(base64.b64decode(data))
    return True


def others():
    """Betik kullanıcısının yaşayan başka süreci var mı? kill(-1) dönüşü bunu söylemez (hep başarılı döner)."""
    me = str(os.getpid())
    for pid in filter(str.isdigit, os.listdir("/proc")):
        if pid == me:
            continue
        try:
            with open("/proc/%s/status" % pid) as f:
                st = dict(line.split(":", 1) for line in f if ":" in line)
        except (FileNotFoundError, ProcessLookupError):
            continue
        # Ölmüş ama henüz toplanmamış süreç (Z) çalışamaz.
        if st["State"].split()[0] not in "ZX" and str(UID) in st["Uid"].split():
            return True
    return False


def kill_all():
    """Yalnız bu kullanıcının süreçleri: kill(-1) başka kullanıcıya ulaşamaz, çağıranı da öldürmez."""
    for _ in range(100):
        try:
            os.kill(-1, signal.SIGKILL)
        except (ProcessLookupError, PermissionError):
            pass
        if not others():
            return True
        time.sleep(0.02)
    return False


def wipe():
    for root in SCRATCH:
        for name in os.listdir(root):
            full = os.path.join(root, name)
            if os.path.isdir(full) and not os.path.islink(full):
                for d, subs, _ in os.walk(full):
                    os.chmod(d, 0o700)
                    for s in subs:
                        p = os.path.join(d, s)
                        if not os.path.islink(p):
                            os.chmod(p, 0o700)
                shutil.rmtree(full)
            else:
                os.unlink(full)
    return all(not os.listdir(r) for r in SCRATCH)


def collect(before):
    changed, skipped, seen, total = {}, [], set(), 0

    def onerror(e):
        raise e

    for d, subs, names in os.walk(WORK, onerror=onerror):
        if d == WORK and META in subs:
            subs.remove(META)
        for s in list(subs):
            p = os.path.join(d, s)
            if os.path.islink(p):
                subs.remove(s)
            else:
                os.chmod(p, 0o700)
        for n in names:
            full = os.path.join(d, n)
            rel = os.path.relpath(full, WORK)
            seen.add(rel)
            st = os.lstat(full)
            if not stat.S_ISREG(st.st_mode):
                skipped.append(rel)
                continue
            try:
                rel.encode("utf-8")
            except UnicodeEncodeError:
                continue
            if len(changed) >= MAX_OUT_FILES or total + st.st_size > MAX_OUT_BYTES:
                skipped.append(rel)
                continue
            os.chmod(full, 0o600)
            with open(full, "rb") as f:
                data = f.read()
            if before.get(rel) == hashlib.sha256(data).hexdigest():
                continue
            total += len(data)
            changed[rel] = base64.b64encode(data).decode()
    return {"changed": changed, "deleted": [p for p in before if p not in seen], "skipped": skipped[:50]}


def limits():
    os.chdir(WORK)  # yetki düştükten sonra: kök, 0700 olan /work'e giremez
    resource.setrlimit(resource.RLIMIT_NPROC, (64, 64))
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    resource.setrlimit(resource.RLIMIT_FSIZE, (64 * 1024 * 1024,) * 2)


def execute(argv, timeout):
    try:
        p = subprocess.Popen(argv, env=ENV, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                             stderr=subprocess.PIPE, user=UID, group=GID, extra_groups=[], start_new_session=True,
                             preexec_fn=limits)
    except OSError as e:
        return 126, b"", ("Başlatılamadı: %s" % e).encode()
    out = {p.stdout: bytearray(), p.stderr: bytearray()}
    cap = {p.stdout: MAX_STDOUT, p.stderr: MAX_STDERR}
    sel = selectors.DefaultSelector()
    for f in out:
        os.set_blocking(f.fileno(), False)
        sel.register(f, selectors.EVENT_READ)

    def pump(wait):
        if not sel.get_map():
            time.sleep(wait)
            return
        for key, _ in sel.select(wait):
            data = os.read(key.fd, 65536)
            if not data:
                sel.unregister(key.fileobj)
                continue
            room = cap[key.fileobj] - len(out[key.fileobj])
            out[key.fileobj] += data[:max(0, room)]

    end = time.monotonic() + timeout
    late = False
    while p.poll() is None:
        if time.monotonic() > end:
            late = True
            break
        pump(0.05)
    # Arkada bırakılan süreçler de ölür; borular böylece kapanır.
    if not as_user(kill_all):
        raise SystemExit("süreçler öldürülemedi")
    p.wait()
    drain = time.monotonic() + 2
    while sel.get_map() and time.monotonic() < drain:
        pump(0.05)
    err = bytes(out[p.stderr])
    if late:
        err += "\n(süre doldu, durduruldu)".encode()
    return 137 if late or p.returncode < 0 else p.returncode, bytes(out[p.stdout]), err


def reset():
    if not (as_user(kill_all) and as_user(wipe)):
        raise SystemExit("çalışma alanı temizlenemedi; konteyner yeniden başlasın")
    for name in os.listdir(SKILL):
        full = os.path.join(SKILL, name)
        shutil.rmtree(full) if os.path.isdir(full) else os.unlink(full)


def handle(req):
    argv = req["argv"]
    if not (isinstance(argv, list) and argv and all(isinstance(a, str) and "\0" not in a for a in argv)):
        raise ValueError("argv geçersiz")
    timeout = min(MAX_TIMEOUT, max(1.0, float(req.get("timeoutMs", 60_000)) / 1000))
    work, skill = req.get("work") or {}, req.get("skill") or {}
    reset()
    try:
        unpack(SKILL, skill, 0o444)
        as_user(lambda: unpack(WORK, work, 0o600))
        before = {k: hashlib.sha256(base64.b64decode(v)).hexdigest() for k, v in work.items()}
        code, out, err = execute(argv, timeout)
        res = as_user(lambda: collect(before))
        return {"exitCode": code, "stdout": out.decode("utf-8", "replace"), "stderr": err.decode("utf-8", "replace"), **res}
    finally:
        reset()


def receive(c):
    buf = bytearray()
    while True:
        part = c.recv(1 << 20)
        if not part:
            return json.loads(buf)
        buf += part
        if len(buf) > MAX_REQUEST:
            raise ValueError("istek çok büyük")


def main():
    # Soket yalnız kök ve studio grubuna açık; betik kullanıcısı ulaşamaz.
    os.chown("/soket", -1, os.getegid())
    os.chmod("/soket", 0o750)
    if os.path.lexists(SOCKET):
        os.unlink(SOCKET)
    os.umask(0o117)
    s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    s.bind(SOCKET)
    os.umask(0o022)
    s.listen(16)
    reset()
    print("kum havuzu hazır", flush=True)
    while True:
        c, _ = s.accept()
        with c:
            c.settimeout(30)
            try:
                req = receive(c)
                res = {"ok": True} if req.get("ping") else handle(req)
            except Exception as e:  # noqa: BLE001 - bozuk istek çalıştırıcıyı düşürmemeli
                res = {"error": "%s: %s" % (type(e).__name__, str(e)[:300])}
            try:
                c.sendall(json.dumps(res).encode())
            except OSError:
                pass


if __name__ == "__main__":
    main()
