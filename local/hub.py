#!/usr/bin/env python3
"""Cocoa's Switch 2 Hub, run on your own computer, with the mod manager.

  python3 local/hub.py [--port 8080]          then open http://127.0.0.1:8080/

Serves the same pages as the website (public/) and the same /api/servers and /api/droplet answers, from a
background poller instead of Vercel functions. On top, the mod manager (/api/manage/...) drives mkwmods.py
from your mod library (MKW_MODS, default ~/MKW-Mods) and your console over FTP, and lets you tick the
Cocoa Check points of each mod (saved to public/data/catalog.json). The manager answers only requests from
this computer.
"""
import argparse, ipaddress, json, os, socket, subprocess, sys, threading, time, urllib.request
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from urllib.parse import urlparse, unquote

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
STATIC = os.path.join(ROOT, "public")
DATA = os.path.join(ROOT, "data")
CATALOG = os.path.join(STATIC, "data", "catalog.json")
LIB = os.path.expanduser(os.environ.get("MKW_MODS", "~/MKW-Mods"))
UA = "CocoaHub/1.0 (+status mirror)"
POLL = 15
HISTORY_KEEP = 24 * 3600

sys.path.insert(0, LIB)
try:
    import mkwmods  # noqa: E402  (your mod library's manager; without it the hub still serves the site)
except ImportError:
    mkwmods = None


def load(name, default):
    try:
        with open(name if os.path.isabs(name) else os.path.join(DATA, name)) as f:
            return json.load(f)
    except FileNotFoundError:
        return default


def fetch_json(url, timeout=8):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        if "json" not in r.headers.get("Content-Type", ""):
            raise ValueError("not JSON")
        return json.load(r)


# ---------------------------------------------------------------- servers (Reservoir instances)
class Servers:
    def __init__(self):
        self.lock = threading.Lock()
        self.state = {}
        hist = load(os.path.join(HERE, "history.json"), {})
        self.history = {k: [tuple(p) for p in v] for k, v in hist.items()}
        self.saved = time.time()

    def poll_once(self):
        for s in load("servers.json", []):
            sid = s["id"]
            entry = {"config": s, "checked": time.time()}
            try:
                d = fetch_json(s["stats_url"])
                entry.update(ok=True, stats=slim(d))
            except Exception as e:  # keep the last numbers, mark unreachable
                with self.lock:
                    old = self.state.get(sid, {})
                entry.update(ok=False, error=str(e)[:200], stats=old.get("stats"), last_ok=old.get("last_ok"))
            if entry["ok"]:
                entry["last_ok"] = entry["checked"]
                c = entry["stats"]["counts"]
                h = self.history.setdefault(sid, [])
                h.append((int(entry["checked"]), c.get("online", 0), c.get("searching", 0), c.get("sessions", 0)))
                cut = time.time() - HISTORY_KEEP
                self.history[sid] = [p for p in h if p[0] >= cut]
            with self.lock:
                self.state[sid] = entry
        if time.time() - self.saved > 300:
            self.save()

    def save(self):
        tmp = os.path.join(HERE, "history.json.tmp")
        with open(tmp, "w") as f:
            json.dump(self.history, f)
        os.replace(tmp, os.path.join(HERE, "history.json"))
        self.saved = time.time()

    def run(self):
        while True:
            try:
                self.poll_once()
            except Exception as e:
                print("poll failed:", e, file=sys.stderr)
            time.sleep(POLL)

    def snapshot(self):
        with self.lock:
            out = []
            for sid, e in self.state.items():
                h = self.history.get(sid, [])
                step = max(1, len(h) // 288)  # at most ~288 points (5 min buckets over a day)
                out.append({**{k: v for k, v in e["config"].items() if k != "stats_url"}, **{k: v for k, v in e.items() if k != "config"},
                            "history": h[::step]})
            return out


def slim(d):
    """only what the site shows: no telemetry, no call counters"""
    players = [{k: p.get(k) for k in ("name", "game", "version", "build", "mods", "level", "online", "searching",
                                       "presence_short", "since")} for p in d.get("players", [])]
    tickets = [{k: t.get(k) for k in ("player", "game", "config", "state", "age")} for t in d.get("tickets", [])]
    games = [{k: g.get(k) for k in ("name", "online", "searching", "rooms", "sessions", "enabled", "room_size")}
             for g in d.get("games", [])]
    ann = []
    for a in d.get("announcements", []) or []:
        parts = [p for p in a.get("parts", []) if isinstance(p.get("text"), str) or
                 (isinstance(p.get("link"), str) and p["link"].lower().startswith(("http://", "https://")))]
        ann.append({"style": a.get("style"), "parts": parts})
    return {"uptime": d.get("uptime"), "counts": d.get("counts", {}), "players": players, "tickets": tickets,
            "games": games, "announcements": ann, "game_port": d.get("game_port"),
            "spout_port": d.get("spout_port"), "ca_sha256": d.get("ca_sha256"), "ca": d.get("ca")}


# ---------------------------------------------------------------- Droplet project info (GitLab)
class Projects:
    def __init__(self):
        self.lock = threading.Lock()
        self.data = []

    def run(self):
        while True:
            out = []
            for p in load("projects.json", []):
                e = dict(p)
                try:
                    pid = urllib.request.quote(p["gitlab"], safe="")
                    info = fetch_json(f"https://gitlab.com/api/v4/projects/{pid}")
                    commits = fetch_json(f"https://gitlab.com/api/v4/projects/{pid}/repository/commits"
                                         f"?ref_name={urllib.request.quote(p['branch'])}&per_page=5")
                    e.update(description=info.get("description"), stars=info.get("star_count"),
                             last_activity=info.get("last_activity_at"),
                             commits=[{"date": c["committed_date"], "title": c["title"], "url": c["web_url"]}
                                      for c in commits])
                except Exception as ex:
                    e["error"] = str(ex)[:200]
                out.append(e)
            with self.lock:
                self.data = out
            time.sleep(1800)


# ---------------------------------------------------------------- the mod manager (local only)
CONSOLE = (mkwmods.HOST, mkwmods.PORT) if mkwmods else None
job = {"running": False, "log": "", "ok": None, "started": None}
job_lock = threading.Lock()


def console_up():
    try:
        with socket.create_connection(CONSOLE, timeout=1.0):
            return True
    except OSError:
        return False


def manage_state():
    active = mkwmods.read_active()
    mods = []
    for m in mkwmods.all_mods():
        d = os.path.join(mkwmods.MODS, m)
        slots = []
        st = os.path.join(d, "slots.tsv")
        if os.path.exists(st):
            for line in open(st, encoding="utf-8"):
                if line.strip() and not line.startswith("#"):
                    f = line.rstrip("\n").split("\t")
                    slots.append({"donor": f[0], "actor": f[1], "label": f[2] if len(f) > 2 else ""})
        names = sorted({f"{r[2]} = {r[3]}" for r in mkwmods.mod_text(m) if r[0] in ("USen",)})
        mods.append({"name": m, "on": m in active, "files": len(mkwmods.mod_files(m)), "slots": slots,
                     "text": names})
    with job_lock:
        j = dict(job)
    return {"mods": mods, "active": active, "console": {"host": CONSOLE[0], "port": CONSOLE[1], "up": console_up()},
            "job": j}


def start_sync(mods):
    with job_lock:
        if job["running"]:
            return False
        job.update(running=True, log="", ok=None, started=time.time())

    def work():
        p = subprocess.Popen([sys.executable, "-E", "-s", os.path.join(LIB, "mkwmods.py"), "set", *mods],
                             cwd=LIB, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        for line in p.stdout:
            with job_lock:
                job["log"] = (job["log"] + line)[-20000:]
        rc = p.wait()
        with job_lock:
            job.update(running=False, ok=rc == 0)
    threading.Thread(target=work, daemon=True).start()
    return True


# ---------------------------------------------------------------- HTTP
TYPES = {".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".svg": "image/svg+xml",
         ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".wasm": "application/wasm",
         ".txt": "text/plain; charset=utf-8"}
CSP = ("default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; img-src 'self' https://images.gamebanana.com "
       "data: blob:; style-src 'self'; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")


class Handler(BaseHTTPRequestHandler):
    server_version = "CocoaHub/1.0"

    def log_message(self, fmt, *a):
        pass

    def send(self, code, body, ctype="application/json"):
        if isinstance(body, (dict, list)):
            body = json.dumps(body).encode()
        elif isinstance(body, str):
            body = body.encode()
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy", CSP)
        self.end_headers()
        self.wfile.write(body)

    def local(self):
        try:
            return ipaddress.ip_address(self.client_address[0]).is_loopback
        except ValueError:
            return False

    def do_GET(self):
        path = unquote(urlparse(self.path).path)
        if path == "/api/servers":
            return self.send(200, self.server.servers.snapshot())
        if path == "/api/droplet":
            with self.server.projects.lock:
                return self.send(200, self.server.projects.data)
        if path.startswith("/api/manage/"):
            if not mkwmods:
                return self.send(404, {"error": "no mod library: set MKW_MODS to the folder with mkwmods.py"})
            if not self.local():
                return self.send(403, {"error": "the mod manager only answers on this computer"})
            if path == "/api/manage/state":
                return self.send(200, manage_state())
            if path == "/api/manage/catalog":
                return self.send(200, load(CATALOG, {}))
            return self.send(404, {"error": "unknown"})
        if path.endswith("/"):
            path += "index.html"
        f = os.path.normpath(os.path.join(STATIC, path.lstrip("/")))
        if not os.path.splitext(f)[1] and os.path.isfile(f + ".html"):
            f += ".html"
        if f.startswith(STATIC + os.sep) and os.path.isfile(f):
            return self.send(200, open(f, "rb").read(), TYPES.get(os.path.splitext(f)[1], "application/octet-stream"))
        return self.send(404, "not found", "text/plain")

    def do_POST(self):
        path = urlparse(self.path).path
        if not path.startswith("/api/manage/") or not self.local() or not mkwmods:
            return self.send(403, {"error": "the mod manager only answers on this computer"})
        if self.headers.get("Origin") not in (None, f"http://{self.headers.get('Host')}"):
            return self.send(403, {"error": "cross-site request refused"})
        n = int(self.headers.get("Content-Length") or 0)
        body = json.loads(self.rfile.read(n) or b"{}")
        if path == "/api/manage/apply":
            mods = [m for m in body.get("mods", []) if m in mkwmods.all_mods()]
            if not start_sync(mods):
                return self.send(409, {"error": "a sync is already running"})
            return self.send(200, {"started": True, "mods": mods})
        if path == "/api/manage/check":  # one Cocoa Check point: {"id", "key", "value": true|false|null}
            cat = load(CATALOG, {})
            crit = {c["key"] for c in cat.get("criteria", [])}
            mod = next((m for m in cat.get("mods", []) if m["id"] == body.get("id")), None)
            if not mod or body.get("key") not in crit or body.get("value") not in (True, False, None):
                return self.send(400, {"error": "bad check"})
            mod.setdefault("checks", {})[body["key"]] = body["value"]
            mod["checked_on"] = time.strftime("%Y-%m-%d")
            tmp = CATALOG + ".tmp"
            with open(tmp, "w") as f:
                json.dump(cat, f, indent=1, ensure_ascii=False)
            os.replace(tmp, CATALOG)
            return self.send(200, {"ok": True, "checks": mod["checks"]})
        return self.send(404, {"error": "unknown action"})


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8080)
    a = ap.parse_args()
    srv = ThreadingHTTPServer(("127.0.0.1", a.port), Handler)   # this computer only
    srv.servers, srv.projects = Servers(), Projects()
    threading.Thread(target=srv.servers.run, daemon=True).start()
    threading.Thread(target=srv.projects.run, daemon=True).start()
    print(f"Cocoa's hub on http://127.0.0.1:{a.port}/  (mod library: {LIB})")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        srv.servers.save()


if __name__ == "__main__":
    main()
