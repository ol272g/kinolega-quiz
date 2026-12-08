/* Что изменит новая игра, ещё до публикации. На вход (stdin) — запись игры, на выходе — рейтинги участников. */
'use strict';
const fs = require('fs'), path = require('path');
const { compute, loadGames } = require('./engine.js');

try {
  const rec = JSON.parse(fs.readFileSync(0, 'utf8'));
  const all = loadGames(path.join(__dirname, '..', 'data', 'games'));
  const same = g => g.event === rec.event && g.game === rec.game;
  const was = compute({ games: all }).sheets['Rating'];
  const names = rec.players.map(p => p.name);   // до подмены имён в compute
  const back = { 'Пол Багдадлян': 'Павел Баглюк' };
  const record = { ...rec, players: rec.players.map(p => ({ ...p, name: back[p.name] || p.name })) };
  const now = compute({ games: [...all.filter(g => !same(g)), record] }).sheets['Rating'];
  const map = s => new Map(s.slice(1).filter(r => r[1]).map(r => [r[1], { rating: Math.round(+r[2]), rank: +r[0] }]));
  const a = map(was), b = map(now);
  const players = names.map(n => ({ name: n, before: a.get(back[n] || n) || null, after: b.get(back[n] || n) || null }));
  const others = [...b].filter(([n, v]) => !names.map(x => back[x] || x).includes(n) && a.get(n) && a.get(n).rating !== v.rating).length;
  process.stdout.write(JSON.stringify({ players, others, replaces: all.some(same) }));
} catch (e) {
  process.stderr.write(e.message);
  process.exit(1);
}
