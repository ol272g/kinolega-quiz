#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Страница организатора с кнопкой «Опубликовать». Работает только на этом компьютере:
сервер слушает 127.0.0.1 и принимает запросы только от своей же страницы.

Запуск: «Открыть страницу организатора.bat» в папке organizer.
"""
import io, json, os, re, subprocess, sys, threading, webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8766
HOSTS = ("127.0.0.1:%d" % PORT, "localhost:%d" % PORT)
ALLOWED = ("/organizer/", "/assets/", "/tools/scoring.js")
EVENT = re.compile(r"^((Плейофф|Финал)_\d{4}|(Зима|Весна|Лето|Осень)_\d{4}|KinOlega[#_][0-9A-Za-zА-Яа-я#_]{1,20})$")
# название должно подходить к виду игры — опечатка не должна заводить новый «пакет»
KINDS = {"paket": r"^KinOlega#\d{1,3}$", "season": r"^(Зима|Весна|Лето|Осень)_20\d\d$",
         "playoff": r"^Плейофф_20\d\d$", "open": r"^Плейофф_20\d\d$", "final": r"^Финал_20\d\d$"}
LOCK = threading.Lock()


def run(*cmd, stdin=None):
    res = subprocess.run(cmd, cwd=ROOT, input=stdin, capture_output=True)
    out = res.stdout.decode("utf-8", "replace")
    if res.returncode:
        text = (res.stderr.decode("utf-8", "replace") or out).strip()
        raise RuntimeError(text.split("Ошибка: ")[-1])
    return out


def check(record):
    """Грубые ошибки ловим до расчёта."""
    if record.get("type") not in KINDS:
        raise RuntimeError("Не выбрано, что это за игра")
    if not EVENT.match(str(record.get("event", ""))) or not re.match(KINDS[record["type"]], str(record.get("event", ""))):
        raise RuntimeError("Непонятное название пакета: %r" % record.get("event"))
    if not isinstance(record.get("game"), int) or not 1 <= record["game"] <= 999:
        raise RuntimeError("Номер игры должен быть числом")
    if record["type"] == "playoff" and record["game"] > 4:
        raise RuntimeError("Полуфиналов всего четыре")
    if not re.match(r"^20\d\d-\d\d-\d\d$", str(record.get("date", ""))):
        raise RuntimeError("Не указана дата игры")
    players = record.get("players") or []
    names = [str(p.get("name", "")).strip() for p in players]
    if len(players) < 2 or not all(names):
        raise RuntimeError("Нужно хотя бы два игрока, и у каждого должно быть имя")
    if len(set(names)) != len(names):
        raise RuntimeError("Один и тот же игрок указан дважды")
    count = len(record.get("questions") or [])
    if not count or any(len(p.get("values") or []) != count for p in players):
        raise RuntimeError("Очки по вопросам не сходятся с числом вопросов")


def path_of(record):
    return os.path.join(ROOT, "data", "games", "%s_%02d.json" % (record["event"], record["game"]))


def preview(record):
    check(record)
    return json.loads(run("node", "tools/preview.js", stdin=json.dumps(record).encode("utf-8")))


def publish(record):
    check(record)
    run("git", "pull", "--rebase", "--autostash")
    path = path_of(record)
    before = io.open(path, encoding="utf-8").read() if os.path.exists(path) else None
    with io.open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(json.dumps(record, ensure_ascii=False) + "\n")
    try:
        run(sys.executable, "update-data.py")
    except RuntimeError:
        if before is None:
            os.remove(path)
        else:
            with io.open(path, "w", encoding="utf-8", newline="\n") as f:
                f.write(before)
        raise
    run("git", "add", "data", "assets/data.js", "index.html")
    if subprocess.run(["git", "diff", "--cached", "--quiet"], cwd=ROOT).returncode == 0:
        return {"message": "Эта игра уже опубликована в таком виде."}
    run("git", "commit", "-m", "Игра: %s №%d" % (record["event"], record["game"]))
    run("git", "push")
    return {"message": "Опубликовано. Сайт обновится через 1–2 минуты."}


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def log_message(self, *args):
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_GET(self):
        path = self.path.split("?")[0]
        if self.headers.get("Host") not in HOSTS or ".." in path or not path.startswith(ALLOWED):
            return self.send_error(404)
        super().do_GET()

    do_HEAD = do_GET

    def do_POST(self):
        origin = self.headers.get("Origin", "")
        if (self.headers.get("Host") not in HOSTS or origin not in ["http://" + h for h in HOSTS]
                or self.headers.get("Content-Type") != "application/json"):
            return self.send_error(403)
        action = {"/preview": preview, "/publish": publish}.get(self.path)
        if not action:
            return self.send_error(404)
        try:
            record = json.loads(self.rfile.read(int(self.headers["Content-Length"])).decode("utf-8"))
            with LOCK:
                status, body = 200, action(record)
        except Exception as e:
            status, body = 400, {"error": str(e)}
        data = json.dumps(body, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


def main():
    url = "http://127.0.0.1:%d/organizer/index.html" % PORT
    try:
        server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    except OSError:
        webbrowser.open(url)        # уже запущена
        return
    if "--no-browser" not in sys.argv:
        webbrowser.open(url)
    print("Страница организатора открыта: %s" % url)
    print("Это окно не закрывайте, пока работаете со страницей.")
    server.serve_forever()


if __name__ == "__main__":
    main()
