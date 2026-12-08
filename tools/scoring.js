/* Зачёт турнирной игры (сезоны и плей-офф): все отвечают на все вопросы.
   В зачёт идут только верные ответы по чистым номиналам — без стартовых очков и без минусов.
   Сложность вопроса — доля участников события, которые его не взяли; половина и удвоение меняют её
   так же, как очки; финал стоит втрое. fОчки = (Очки + 3000 × wОчки) / 4.
   Один и тот же файл читают страница организатора и engine.js, поэтому расчёт всегда один.
   games: [{ label, date, questions: [{ price, final }], players: [{ name, values: [] }] }] */
(function (root) {
  'use strict';

  // игры одного события обязаны идти одним пакетом с одними номиналами
  const samePack = (a, b) => JSON.stringify(a.questions) === JSON.stringify(b.questions);

  function tournament(games) {
    const other = games.find(g => !samePack(g, games[0]));
    if (other) throw new Error(`Игра «${other.label}»: вопросы или номиналы не такие, как в игре «${games[0].label}»`);
    const all = games.flatMap(g => g.players.map(p => ({ ...p, label: g.label, date: g.date })));
    const questions = games[0]?.questions || [];
    const share = questions.map((q, i) => 1 - all.filter(p => p.values[i] > 0).length / all.length);
    const rows = all.map(p => {
      const cells = questions.map((q, i) => {
        const v = Math.max(0, p.values[i] || 0);
        if (!v) return { points: 0, weight: 0 };
        const mult = v < q.price * 0.75 ? 0.5 : v > q.price * 1.5 ? 2 : 1;
        return { points: v, weight: share[i] * mult * (q.final ? 3 : 1) };
      });
      const points = cells.reduce((s, c) => s + c.points, 0);
      const w = cells.reduce((s, c) => s + c.weight, 0);   // округляется только при показе
      return { name: p.name, label: p.label, date: p.date, cells, points, w,
        answers: cells.filter(c => c.points).length, f: (points + 3000 * w) / 4 };
    });
    return rows.sort((a, b) => b.f - a.f || b.points - a.points);
  }

  // лист события в том же виде, что листы сезонов: из него считаются рейтинги и страницы сайта
  function sheetRows(rows) {
    const sup = s => s.replace(/\d/g, d => '⁰¹²³⁴⁵⁶⁷⁸⁹'[d]).replace(',', '⋅');
    const dec = v => v.toFixed(2).replace('.', ',');
    const head = ['Дата игры', 'Игра', 'Место', 'Имя игрока', 'fОчки', 'Очки', 'Ответы', 'wОчки',
      ...(rows[0]?.cells || []).map((c, i) => 'Q' + (i + 1))];
    return [head, ...rows.map((r, i) => [r.date, r.label, String(i + 1), r.name, String(r.f), String(r.points),
      String(r.answers), dec(r.w), ...r.cells.map(c => `${c.points} ${sup(dec(c.weight))}`)])];
  }

  const api = { tournament, sheetRows, samePack };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.KinoScore = api;
})(this);
