/* Что изменит новая игра, ещё до публикации. На вход (stdin) — запись игры, на выходе — рейтинги участников. */
'use strict';
const fs = require('fs'), path = require('path');
const { compute, loadGames } = require('./engine.js');

// сверка с жеребьёвкой: перепутанный номер полуфинала или игра пакетом раньше своего полуфинала
function playoffWarnings(rec, all) {
  const file = path.join(__dirname, '..', 'data', 'playoff.json');
  const names = rec.players.map(p => p.name);
  if (rec.type === 'final' && +rec.game === 1) {
    const year = rec.event.split('_')[1], back = { 'Павел Баглюк': 'Пол Багдадлян' };
    const winners = all.filter(g => g.type === 'playoff' && g.event === 'Плейофф_' + year).map(g => {
      const top = g.players.map(p => [back[p.name] || p.name, (p.start || 0) + p.values.reduce((a, b) => a + b, 0)]).sort((a, b) => b[1] - a[1]);
      return top[0][0];
    });
    if (winners.length < 4) return [`Опубликованы не все полуфиналы: ${winners.length} из 4.`];
    const strangers = names.filter(n => !winners.includes(n));
    return strangers.length ? [`Не выигрывали полуфинал: ${strangers.join(', ')}. Проверьте, тот ли это лог.`] : [];
  }
  const semis = fs.existsSync(file) && JSON.parse(fs.readFileSync(file, 'utf8'))[rec.event];
  if (!semis) return [];
  if (rec.type === 'playoff') {
    const strangers = names.filter(n => !semis[rec.game - 1]?.includes(n));
    return strangers.length ? [`По жеребьёвке в полуфинале ${rec.game} нет: ${strangers.join(', ')}. Проверьте номер полуфинала и имена.`] : [];
  }
  const done = new Set(all.filter(g => g.type === 'playoff' && g.event === rec.event).map(g => g.game - 1));
  const early = names.filter(n => semis.some((s, i) => !done.has(i) && s.includes(n)));
  return early.length ? [`Ещё не играли свой полуфинал: ${early.join(', ')}. После этой игры в полуфинале им этот пакет не засчитать.`] : [];
}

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
  process.stdout.write(JSON.stringify({ players, others, replaces: all.some(same), warnings: playoffWarnings(rec, all) }));
} catch (e) {
  process.stderr.write(e.message);
  process.exit(1);
}
