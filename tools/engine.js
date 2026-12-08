/* Расчёт всех рейтингов KinOlega из файлов проекта — вместо Google Таблицы.
   Данные:   data/table/*.csv   — история, перенесённая из таблицы 8 декабря 2026;
             data/games/*.json  — игры, опубликованные со страницы организатора.
   Формулы:  tools/formulas/*.gs — скрипты автора без изменений в расчётах. Здесь только «листы» в памяти.
   Запуск:   node tools/engine.js  → JSON с листами в stdout (его читает update-data.py). */
'use strict';
const fs = require('fs'), path = require('path');
const { tournament, sheetRows } = require('./scoring.js');

const ROOT = path.join(__dirname, '..');
const SEASON = /^(Зима|Весна|Лето|Осень)_\d{4}$/;
const CUP = /^(Плейофф|Финал)_\d{4}$/;   // пакеты плей-оффа: в общий рейтинг идут, в турнирный зачёт — нет
const ALIAS_BACK = { 'Пол Багдадлян': 'Павел Баглюк' };   // в данных имя хранится как раньше, сайт меняет при показе

function parseCsv(t) {
  const rows = []; let row = [], cell = '', q = false;
  t = t.replace(/^﻿/, '');
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

// строка из CSV → то, что вернула бы ячейка таблицы
function value(s) {
  const d = s.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
  if (d) return new Date(+d[3], +d[2] - 1, +d[1]);
  const n = s.replace(/\s/g, '').replace(',', '.');   // \s ловит и неразрывные пробелы таблицы
  return /^-?\d+(\.\d+)?$/.test(n) ? Number(n) : s;
}
const pad = n => String(n).padStart(2, '0');
const text = v => v instanceof Date ? `${pad(v.getDate())}.${pad(v.getMonth() + 1)}.${v.getFullYear()}` : v === undefined || v === null ? '' : String(v);

function sheet(data) {
  const api = {
    data,
    getLastRow() { let n = data.length; while (n && (data[n - 1] || []).every(v => v === '' || v === undefined)) n--; return n; },
    getLastColumn() { return Math.max(0, ...data.map(r => r.length)); },
    getDataRange() { return api.getRange(1, 1, api.getLastRow(), api.getLastColumn()); },
    getRange(r, c, nr = 1, nc = 1) {
      if (typeof r === 'string') { r = 1; c = 1; }
      return {
        getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => data[r - 1 + i]?.[c - 1 + j] ?? '')),
        setValues(v) { v.forEach((line, i) => line.forEach((x, j) => { (data[r - 1 + i] ||= [])[c - 1 + j] = x; })); return this; },
        setValue(x) { (data[r - 1] ||= [])[c - 1] = x; return this; },
        clearContent() { for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) if (data[r - 1 + i]) data[r - 1 + i][c - 1 + j] = ''; return this; },
      };
    },
    clear() { data.length = 0; return api; },
    autoResizeColumns() {},
  };
  return api;
}

function loadGames(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort().map(f => {
    const g = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    for (const p of g.players) p.name = ALIAS_BACK[p.name] || p.name;
    return g;
  });
}

function compute({ root = ROOT, games = loadGames(path.join(root, 'data', 'games')) } = {}) {
  const table = n => parseCsv(fs.readFileSync(path.join(root, 'data', 'table', n + '.csv'), 'utf8'));
  const raw = {};   // имя листа → строки как в CSV
  raw['KinOlega_игрыG'] = table('games');
  raw['Rating'] = table('rating');
  raw['KinOlega#13'] = table('KinOlega#13');
  raw['KinOlega_2026'] = table('year');
  for (const f of fs.readdirSync(path.join(root, 'data', 'table'))) {
    const n = f.replace(/\.csv$/, '');
    if (SEASON.test(n)) raw[n] = table(n);
  }

  // обычные игры дописываются в лист игр
  for (const g of games.filter(g => g.type === 'paket')) {
    if (raw['KinOlega_игрыG'].some(r => r[15] === g.event && +r[16] === +g.game))
      throw new Error(`${g.event}, игра №${g.game}: такая игра уже есть`);
    const date = g.date.split('-').reverse().join('.');
    for (const p of g.players) {
      const row = Array(24).fill('');
      row[0] = p.name; row[1] = String((p.start || 0) + p.values.reduce((a, b) => a + b, 0));
      row[15] = g.event; row[16] = String(g.game); row[17] = date;
      raw['KinOlega_игрыG'].push(row);
    }
  }

  // сезоны и плей-офф: все игры события считаются вместе (сложность — по всем участникам)
  const events = new Map();
  for (const g of games.filter(g => g.type !== 'paket')) (events.get(g.event) || events.set(g.event, []).get(g.event)).push(g);
  for (const [name, list] of events) {
    if (raw[name]) throw new Error(`«${name}» перенесён из таблицы целиком — новые игры в него не добавляются`);
    list.sort((a, b) => a.game - b.game);
    const seen = new Set();
    for (const g of list) for (const p of g.players) {
      if (seen.has(p.name)) throw new Error(`${p.name} уже играл(а) этим пакетом («${name}»)`);
      seen.add(p.name);
    }
    raw[name] = sheetRows(tournament(list.map(g => ({
      label: g.type === 'playoff' ? 'ПФ' + g.game : g.type === 'final' && +g.game === 1 ? 'Финал' : `${g.event}_${pad(g.game)}`,
      date: g.date.split('-').reverse().join('.'), questions: g.questions, players: g.players,
    }))));
  }

  const sheets = {};
  for (const [n, rows] of Object.entries(raw)) sheets[n] = sheet(rows.map((r, i) => i ? r.map(value) : r.slice()));
  const alerts = [];
  const SpreadsheetApp = {
    getActiveSpreadsheet: () => ({ getSheetByName: n => sheets[n] || null, insertSheet: n => (sheets[n] = sheet([])) }),
    getUi: () => ({ alert: m => alerts.push(m) }),
    flush() {},
  };
  const Logger = { log() {} };
  const names = Object.keys(raw).filter(n => SEASON.test(n) || CUP.test(n));
  // когда появился каждый пакет (первая игра). Самый новый участникам идёт в рейтинг сразу,
  // а пропуском остальным станет, когда появится следующий
  const appeared = {};
  const joined = {};   // когда игрок сыграл впервые
  const latest = {};   // и когда в последний раз
  const saw = (name, date, player) => {
    const [d, m, y] = String(date).split('.').map(Number);
    const t = new Date(y, m - 1, d).getTime();
    if (isNaN(t)) return;
    if (name && !(appeared[name] <= t)) appeared[name] = t;
    const p = String(player || '').trim();
    if (p && !(joined[p] <= t)) joined[p] = t;
    if (p && !(latest[p] >= t)) latest[p] = t;
  };
  for (const r of raw['KinOlega_игрыG'].slice(1)) saw(r[15], r[17], r[0]);
  for (const n of names) for (const r of raw[n].slice(1)) saw(n, r[0], r[3]);
  const newest = Math.max(...Object.values(appeared));
  const open = Object.keys(appeared).filter(n => appeared[n] === newest);
  const formula = (file, fn) => new Function('SpreadsheetApp', 'Logger', 'TOURNAMENT_EVENTS', 'OPEN_EVENTS', 'APPEARED', 'JOINED', 'LATEST',
    fs.readFileSync(path.join(__dirname, 'formulas', file), 'utf8') + `\nreturn ${fn};`)(SpreadsheetApp, Logger, names, open, appeared, joined, latest);
  formula('glicko.gs', 'updateGlickoRatings')();
  formula('rating.gs', 'updatePlayerRatings')();
  const years = [...new Set(['2026', ...names.filter(n => SEASON.test(n)).map(n => n.split('_')[1])])].sort();
  for (const y of years) formula('tournament.gs', 'calculateTournamentRating')(+y);

  const out = {};
  const give = n => (sheets[n]?.data || []).map(r => Array.from(r || [], text));
  for (const n of ['KinOlega_игрыG', 'Rating', 'Рейтинг_турниры', ...years.map(y => 'KinOlega_' + y)]) out[n] = give(n);
  for (const n of names) out[n] = raw[n];   // листы сезонов — как есть

  // сетка плей-оффа: кто с каким счётом вышел из полуфинала
  const playoff = { dates: ['', '', '', ''], winners: [null, null, null, null], scores: [null, null, null, null] };
  for (const g of games.filter(g => g.type === 'playoff')) {
    const i = g.game - 1;
    const total = g.players.map(p => [p.name, (p.start || 0) + p.values.reduce((a, b) => a + b, 0)]).sort((a, b) => b[1] - a[1]);
    playoff.dates[i] = g.date;
    playoff.winners[i] = total[0][0];
    playoff.scores[i] = Object.fromEntries(total);
  }
  for (const g of games.filter(g => g.type === 'final' && +g.game === 1)) {
    const total = g.players.map(p => [p.name, (p.start || 0) + p.values.reduce((a, b) => a + b, 0)]).sort((a, b) => b[1] - a[1]);
    playoff.finalDate = g.date;
    playoff.champion = total[0][0];
    playoff.finalScores = Object.fromEntries(total);
  }
  return { sheets: out, playoff, years, open, alerts };
}

module.exports = { compute, parseCsv, loadGames };
if (require.main === module) {
  try { process.stdout.write(JSON.stringify(compute())); }
  catch (e) { process.stderr.write(e.message); process.exit(1); }
}
