#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Собирает assets/data.js — все данные сайта — из файлов проекта.

Google Таблица больше не используется:
  data/table/*.csv   — история, перенесённая из таблицы 8 декабря 2026;
  data/games/*.json  — игры, опубликованные со страницы организатора;
  data/schedule.json — расписание.
Рейтинги считает tools/engine.js по формулам из tools/formulas/.

Запуск:  python update-data.py   (нужны Python 3 и Node.js)
"""

import datetime, io, json, re, subprocess, sys

HTML     = "index.html"
DATA_JS  = "assets/data.js"
SEASON_NAMES = ["Зима", "Весна", "Лето", "Осень"]
SEASON_RE = re.compile(r"^(Зима|Весна|Лето|Осень)_(\d{4})$")
EVENT_COL = re.compile(r"^(Зима|Весна|Лето|Осень|Плейофф|Финал)_\d{4}$")   # колонки событий в рейтинге
SHEETS = {}


def run_engine():
    res = subprocess.run(["node", "tools/engine.js"], capture_output=True)
    if res.returncode:
        raise RuntimeError(res.stderr.decode("utf-8", "replace"))
    return json.loads(res.stdout.decode("utf-8"))


def fetch(sheet):
    rows = [r for r in SHEETS.get(sheet, []) if any(c.strip() for c in r)]
    if len(rows) < 2:
        raise RuntimeError("«%s»: нет данных" % sheet)
    return [c.strip() for c in rows[0]], rows[1:]


def num(v):
    if v is None:
        return None
    s = re.sub(r"[\s  ]", "", str(v)).replace(",", ".")
    if s in ("", "-"):
        return None
    try:
        return round(float(s), 2)
    except ValueError:
        return None


SUP = str.maketrans("⁰¹²³⁴⁵⁶⁷⁸⁹", "0123456789")


def qcell(v):
    """Ячейка вопроса «300 ⁰⋅⁴⁵»: [очки / 50, вес × 100] — как на сайте."""
    m = re.match(r"^([\d\s\u00a0\u202f]+?)\s*([⁰¹²³⁴⁵⁶⁷⁸⁹]+)⋅([⁰¹²³⁴⁵⁶⁷⁸⁹]+)$", str(v or "").strip())
    if not m:
        return [0, 0]
    points = int(re.sub(r"\D", "", m.group(1)) or 0)
    weight = float(m.group(2).translate(SUP) + "." + m.group(3).translate(SUP))
    return [points // 50, int(round(weight * 100))]


def iso(v):
    s = str(v or "").strip()
    m = re.match(r"^(\d{2})\.(\d{2})\.(\d{4})$", s)
    if m:
        return "%s-%s-%s" % (m.group(3), m.group(2), m.group(1))
    m = re.match(r"^(\d{4})-(\d{2})-(\d{2})", s)
    return m.group(0) if m else None


def col(head, name):
    try:
        return head.index(name)
    except ValueError:
        raise RuntimeError("нет колонки «%s» (есть: %s)" % (name, ", ".join(head)))


def event_block(name, title):
    """Лист сезона или пакета плей-оффа → то, что показывает сайт."""
    head, rows = fetch(name)
    c = lambda n: col(head, n)
    qcols = [i for i, h in enumerate(head) if re.match(r"^Q\d+$", h)]
    cell = lambda r, i: r[i] if i < len(r) else ""
    return {"name": title, "key": name,
            "items": [{"date": iso(r[c("Дата игры")]), "game": r[c("Игра")],
                       "pos": num(r[c("Место")]), "p": r[c("Имя игрока")].strip(),
                       "f": num(r[c("fОчки")]), "pts": num(r[c("Очки")]),
                       "ans": num(r[c("Ответы")]), "w": num(r[c("wОчки")]),
                       "qn": [qcell(cell(r, i))[0] for i in qcols],
                       "qw": [qcell(cell(r, i))[1] for i in qcols]}
                      for r in rows if r[c("Имя игрока")].strip()]}


def build():
    engine = run_engine()
    SHEETS.update(engine["sheets"])

    # --- игры ---
    head, rows = fetch("KinOlega_игрыG")
    c = lambda n: col(head, n)
    bucket = {}
    for r in rows:
        player = r[c("Player")].strip()
        if not player:
            continue
        paket, ngame = r[c("Paket")].strip(), num(r[c("#Game")])
        key = (paket, ngame)
        bucket.setdefault(key, {"paket": paket, "n": ngame, "date": iso(r[c("Date")]), "players": []})
        bucket[key]["players"].append({
            "p": player, "pts": num(r[c("Points")]),
            "r": num(r[c("Rating")]), "nr": num(r[c("nRating")]),
        })
    games = list(bucket.values())
    for g in games:
        g["players"].sort(key=lambda p: (p["pts"] is None, -(p["pts"] or 0)))
        for i, p in enumerate(g["players"]):
            p["pos"] = i + 1
    games.sort(key=lambda g: (g["date"] or "", g["paket"], g["n"] or 0))

    # --- рейтинг ---
    head, rows = fetch("Rating")
    c = lambda n: col(head, n)
    # история: пакеты и турнирные сезоны — в порядке колонок листа (он хронологический)
    paket_cols = [(i, h) for i, h in enumerate(head) if h.startswith("KinOlega#") or EVENT_COL.match(h)]
    hist_cols = [h for _, h in paket_cols]
    rating = []
    for r in rows:
        if not r[c("PLAYER")].strip():
            continue
        rating.append({
            "rank": num(r[c("RANK")]), "p": r[c("PLAYER")].strip(), "r": num(r[c("RATING")]),
            "w": num(r[c("WINS")]), "g": num(r[c("GAMES")]), "avgP": num(r[c("avg_P")]),
            "avgO": num(r[c("avg_P_opp")]), "miss": num(r[c("MISSED")]),
            "hist": [{"paket": h, "r": num(r[i])} for i, h in paket_cols if num(r[i]) is not None],
        })

    # --- годовые зачёты ---
    years = {}
    for y in engine["years"]:
        try:
            head, rows = fetch("KinOlega_" + y)
            c = lambda n: col(head, n)
            years[y] = [{"pos": num(r[c("Место")]), "p": r[c("Имя")].strip(),
                         "pts": num(r[c("tОчки")]), "pen": num(r[c("Штраф")])}
                        for r in rows if r[c("Имя")].strip()]
        except RuntimeError:
            years[y] = []
    year = years["2026"]   # по нему собран плей-офф 2026

    # --- сезоны и пакет плей-оффа ---
    order = lambda n: (int(SEASON_RE.match(n).group(2)), SEASON_NAMES.index(SEASON_RE.match(n).group(1)))
    seasons = [event_block(n, n.replace("_", " ")) for n in sorted(filter(SEASON_RE.match, SHEETS), key=order)]
    cup_title = lambda n: ("Пакет полуфинала " if n.startswith("Плейофф_") else "Пакет финала ") + n.split("_")[1]
    cups = [n for n in SHEETS if re.match(r"^(Плейофф|Финал)_\d{4}$", n)]   # по годам, полуфиналы раньше финала
    cup = [event_block(n, cup_title(n)) for n in sorted(cups, key=lambda n: (n.split("_")[1], n.startswith("Финал")))]

    # --- общий рейтинг до/после турнирного сезона (лист пишет Apps Script) ---
    season_rating = {}
    try:
        head, rows = fetch("Рейтинг_турниры")
        c = lambda n: col(head, n)
        for r in rows:
            before, after = num(r[c("Общий до")]), num(r[c("Общий после")])
            if before is None or after is None:
                continue
            season_rating.setdefault(r[c("Событие")].strip(), {})[r[c("Игрок")].strip()] = [before, after]
    except RuntimeError as e:
        print("Изменения рейтинга по сезонам не загружены:", e)

    # --- расписание: data/schedule.json — список {date, time, title, place, note, url} ---
    with io.open("data/schedule.json", encoding="utf-8") as f:
        schedule = json.load(f)

    return {"updated": datetime.date.today().isoformat(), "open": engine["open"], "games": games,
            "rating": rating, "histCols": hist_cols, "year": year, "years": years, "seasons": seasons,
            "seasonRating": season_rating, "schedule": schedule,
            "cup": cup, "playoff": engine["playoff"]}


def main():
    print("Считаю рейтинги…")
    data = build()
    payload = json.dumps(data, ensure_ascii=False, separators=(",", ":"))

    # данные не изменились — ничего не перезаписываем (иначе автообновление делало бы пустые коммиты)
    try:
        with io.open(DATA_JS, encoding="utf-8") as f:
            m = re.search(r"window\.KINOLEGA_SNAPSHOT = (.*);\s*$", f.read(), re.S)
        old = json.loads(m.group(1)) if m else None
    except (OSError, ValueError):
        old = None
    without_date = lambda d: {k: v for k, v in d.items() if k != "updated"}
    if old is not None and without_date(old) == without_date(data):
        print("Данные не изменились — файлы не трогаю.")
        return 0

    with io.open(DATA_JS, "w", encoding="utf-8") as f:
        f.write("/* Данные KinOlega Quiz — файл перезаписывает update-data.py */\n"
                "window.KINOLEGA_SNAPSHOT = " + payload + ";\n")

    # новая метка версии в index.html — браузеры не покажут устаревшую копию из кэша
    stamp = datetime.datetime.now().strftime("%Y%m%d%H%M")
    with io.open(HTML, encoding="utf-8") as f:
        html = f.read()
    new, count = re.subn(r'assets/data\.js\?v=[^"]*"', 'assets/data.js?v=%s"' % stamp, html, count=1)
    if count != 1:
        print("Не нашёл подключение assets/data.js в %s" % HTML)
        return 1
    with io.open(HTML, "w", encoding="utf-8") as f:
        f.write(new)

    print("Готово. Игр: %d · игроков в рейтинге: %d · сезонов: %d"
          % (len(data["games"]), len(data["rating"]), len(data["seasons"])))
    print("Обновлено: %s" % data["updated"])
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as e:
        print("Ошибка: %s" % e)
        sys.exit(1)
