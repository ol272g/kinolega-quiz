/**
 * KinOlega Quiz — рейтинг Glicko-2
 *
 * Что изменено по сравнению с прежней версией (всё остальное считается как раньше):
 *
 *  1. ТУРНИРНЫЕ ФОРМАТЫ — пакет KinOlega#13 и сезоны «Зима / Весна / Лето / Осень»
 *     (все отвечают на все вопросы, у всех одни и те же вопросы):
 *       • игровой и пакетный рейтинги считаются по игровому рейтингу турнира (fОчки) — все участники сравниваются со всеми;
 *       • без множителя K;
 *       • изменение обоих рейтингов умножается на TOURNAMENT_WEIGHT (проверено на истории: вес 2 лучше 0.5 и 1);
 *       • сезон учитывается после своей последней игры, когда взвешенные очки уже окончательные.
 *
 *  2. «Предыдущий рейтинг» игрока берётся из текущего хода расчёта, а не поиском по номерам строк:
 *     порядок строк в листе больше не важен (раньше номера строк запоминались ДО сортировки),
 *     и расчёт работает быстрее. Пустые строки уходят в конец листа.
 *
 *  3. Турнирные события записываются в лист TOURNAMENT_LOG_SHEET: кто сколько получил.
 *
 *  4. Расхождения между листом игр и листом турнира показываются после запуска.
 *     Имена сравниваются без пробелов по краям; сами ячейки не меняются.
 *     Если у игрока турнирного пакета не сохранились ответы, его fОчки оцениваются по очкам.
 *
 *  5. Лист Rating заполняет отдельный файл «Rating.gs» (пункт меню «Обновить таблицу игроков»).
 *     Меню Glicko2 создаётся там же.
 */

const INITIAL_RATING = 1500;
const INITIAL_RD = 300;
const INITIAL_VOLATILITY = 0.06;

// Пакеты турнирного формата: пакет → лист со взвешенными результатами (Имя игрока, Очки, wОтветы или fОчки)
const TOURNAMENT_PACKAGES = { "KinOlega#13": "KinOlega#13" };
// Турнирные сезоны: листы с колонками «Дата игры», «Имя игрока», «fОчки». «Осень_2026» — дописать, когда сезон закончится
const TOURNAMENT_SEASONS = TOURNAMENT_EVENTS;   // все сезоны и плей-офф, какие есть в данных (engine.js)
const TOURNAMENT_WEIGHT = 2;
const TOURNAMENT_LOG_SHEET = "Рейтинг_турниры";

const COL = { PLAYER: 0, POINTS: 1, PACKAGE: 15, GAME: 16, DATE: 17 };

function glicko2Update(playerRating, playerRd, playerVolatility, opponentRating, opponentRd, score) {
  if (isNaN(playerRating) || isNaN(playerRd) || isNaN(playerVolatility) || isNaN(opponentRating) || isNaN(opponentRd) || isNaN(score)) {
    return [playerRating || INITIAL_RATING, playerRd || INITIAL_RD, playerVolatility || INITIAL_VOLATILITY, 0.5];
  }
  let mu = (playerRating - 1500) / 173.7178;
  let phi = playerRd / 173.7178;
  let sigma = playerVolatility;
  let oppMu = (opponentRating - 1500) / 173.7178;
  let oppPhi = opponentRd / 173.7178;

  function g(rd) {
    return 1 / Math.sqrt(1 + 3 * Math.pow(rd / 173.7178, 2) / (Math.PI * Math.PI));
  }

  function E(mu, mu_j, phi_j) {
    let g_j = g(phi_j * 173.7178);
    return 1 / (1 + Math.exp(-g_j * (mu - mu_j)));
  }

  let g_j = g(opponentRd);
  let expected = E(mu, oppMu, oppPhi);
  let v_inv = g_j * g_j * expected * (1 - expected);
  let delta = g_j * (score - expected);

  if (v_inv === 0 || isNaN(v_inv)) {
    return [playerRating, playerRd, playerVolatility, expected];
  }

  let v = 1 / v_inv;
  let delta2 = delta * delta * v;
  let a = Math.log(sigma * sigma);
  const TAU = 0.5;

  function f(x) {
    let ex = Math.exp(x);
    return (ex * (delta2 - ex) / (2 * (phi * phi + ex)) - (x - a) / (TAU * TAU));
  }

  let A = a;
  let B;
  let delta2MinusPhi2MinusV = delta2 - phi * phi - v;

  if (delta2MinusPhi2MinusV > 0) {
    B = Math.log(delta2MinusPhi2MinusV);
  } else {
    let k = 1;
    while (f(a - k * TAU) < 0 && k < 100) {
      k++;
    }
    B = a - k * TAU;
  }

  let fA = f(A);
  let fB = f(B);
  let iterationCount = 0;

  while (Math.abs(B - A) > 0.0001 && iterationCount < 100) {
    let C = A + (A - B) * fA / (fB - fA);
    let fC = f(C);
    if (isNaN(fC)) break;
    if (fC * fB < 0) {
      A = B;
      fA = fB;
    } else {
      fA = fA / 2;
    }
    B = C;
    fB = fC;
    iterationCount++;
  }

  let newSigma = Math.exp(A / 2);
  if (isNaN(newSigma)) newSigma = sigma;
  let phiStar = Math.sqrt(phi * phi + newSigma * newSigma);
  if (isNaN(phiStar)) phiStar = phi;
  let newPhi = 1 / Math.sqrt(1 / (phiStar * phiStar) + 1 / v);
  if (isNaN(newPhi)) newPhi = phi;
  let newMu = mu + newPhi * newPhi * delta;
  if (isNaN(newMu)) newMu = mu;

  let newRating = 173.7178 * newMu + 1500;
  let newRd = 173.7178 * newPhi;

  if (isNaN(newRating) || isNaN(newRd) || isNaN(newSigma)) {
    return [playerRating, playerRd, playerVolatility, expected];
  }

  return [newRating, newRd, newSigma, expected];
}

function calculateK(points) {
  let x = Math.abs(points);
  return 1 + 0.5 * Math.tanh(x / 10000);
}

function calculateWeights(players, ratings, currentPlayer) {
  let weights = {};
  let totalRating = 0;
  for (let player in ratings) {
    if (player !== currentPlayer) {
      totalRating += ratings[player];
    }
  }
  if (totalRating === 0) {
    for (let player in ratings) {
      if (player !== currentPlayer) {
        weights[player] = 1 / (Object.keys(ratings).length - 1);
      }
    }
  } else {
    for (let player in ratings) {
      if (player !== currentPlayer) {
        weights[player] = ratings[player] / totalRating;
      }
    }
  }
  return weights;
}

function getAllPairs(players) {
  let pairs = [];
  for (let i = 0; i < players.length; i++) {
    for (let j = i + 1; j < players.length; j++) {
      pairs.push([players[i], players[j]]);
    }
  }
  return pairs;
}

function getCoefficient(opponentAvgPoints) {
  const points = [
    -64000, -32000, -16000, -8000, -4000, -2000, 0, 2000, 4000, 8000, 16000, 32000, 64000
  ];
  const coefficients = [
    0.932718055, 0.942045235, 0.951465688, 0.960980344, 0.970590148, 0.980296049,
    0.99009901, 1, 1.01, 1.0201, 1.030301, 1.04060401, 1.05101005
  ];

  if (opponentAvgPoints <= points[0]) return coefficients[0];
  if (opponentAvgPoints >= points[points.length - 1]) return coefficients[coefficients.length - 1];

  for (let i = 0; i < points.length - 1; i++) {
    if (opponentAvgPoints >= points[i] && opponentAvgPoints <= points[i + 1]) {
      let x1 = points[i], x2 = points[i + 1];
      let k1 = coefficients[i], k2 = coefficients[i + 1];
      return k1 + (opponentAvgPoints - x1) * (k2 - k1) / (x2 - x1);
    }
  }

  return 1;
}

/**
 * Рейтинги уровня (пакет, игра или турнирное событие).
 * ratingOf(player) — рейтинг до события; opts.useK — множитель K (по умолчанию да);
 * opts.weight — множитель изменения рейтинга; opts.pointsOf(row) — чем мерить результат (по умолчанию Points).
 */
function calculateRatings(levelData, statsType, tempStats, ratingOf, opts) {
  opts = opts || {};
  const useK = opts.useK !== false;
  const weight = opts.weight === undefined ? 1 : opts.weight;
  const pointsOf = opts.pointsOf || (row => parseFloat(row[COL.POINTS]));
  const stats = tempStats[statsType];

  const pointsMap = {};
  for (let row of levelData) {
    const player = row[COL.PLAYER];
    const points = pointsOf(row);
    if (player && !isNaN(points)) {
      pointsMap[player] = (pointsMap[player] || 0) + points;
    }
  }

  // opts.earlier — кто сыграл этот пакет раньше: { игрок: { points, rating, rd, volatility } на момент той игры }.
  // С ними сравниваются нынешние участники, а их собственные рейтинги задним числом не меняются.
  const earlier = opts.earlier || {};
  const current = new Set(Object.keys(pointsMap));
  const isEarlier = p => !current.has(p);
  if (current.size) {
    for (let name in earlier) if (isEarlier(name)) pointsMap[name] = earlier[name].points;
  }

  const players = Object.keys(pointsMap);
  if (players.length < 2) return {};

  const ratings = {};
  const stat = {};
  for (let player of players) {
    ratings[player] = isEarlier(player) ? earlier[player].rating : ratingOf(player);
    stat[player] = isEarlier(player) ? earlier[player] : stats[player];
  }

  const pairs = getAllPairs(players).filter(pair => current.has(pair[0]) || current.has(pair[1]));
  const results = {};

  for (let pair of pairs) {
    const [p1, p2] = pair;
    const pts1 = pointsMap[p1], pts2 = pointsMap[p2];
    const alpha = 0.0001;
    const s1 = 1 / (1 + Math.exp(-alpha * (pts1 - pts2)));
    const s2 = 1 / (1 + Math.exp(-alpha * (pts2 - pts1)));

    const [r1, rd1, v1, e1] = glicko2Update(ratings[p1], stat[p1].rd, stat[p1].volatility, ratings[p2], stat[p2].rd, s1);
    const [r2, rd2, v2, e2] = glicko2Update(ratings[p2], stat[p2].rd, stat[p2].volatility, ratings[p1], stat[p1].rd, s2);

    if (!results[p1]) results[p1] = { ratings: {}, rds: [], volatilities: [], points: pts1, expectedScores: {}, scores: {} };
    if (!results[p2]) results[p2] = { ratings: {}, rds: [], volatilities: [], points: pts2, expectedScores: {}, scores: {} };

    results[p1].ratings[p2] = r1;
    results[p1].rds.push(rd1);
    results[p1].volatilities.push(v1);
    results[p1].expectedScores[p2] = e1;
    results[p1].scores[p2] = s1;

    results[p2].ratings[p1] = r2;
    results[p2].rds.push(rd2);
    results[p2].volatilities.push(v2);
    results[p2].expectedScores[p1] = e2;
    results[p2].scores[p1] = s2;
  }

  const averagedResults = {};
  for (let player in results) {
    if (!current.has(player)) continue;
    const res = results[player];
    const weights = calculateWeights(players, ratings, player);
    let avgRating = 0, avgExpected = 0, avgScore = 0;
    for (let opp in res.ratings) {
      avgRating += weights[opp] * res.ratings[opp];
      avgExpected += weights[opp] * res.expectedScores[opp];
      avgScore += weights[opp] * res.scores[opp];
    }
    const avgRd = res.rds.reduce((sum, r) => sum + r, 0) / res.rds.length;
    const avgVol = res.volatilities.reduce((sum, v) => sum + v, 0) / res.volatilities.length;

    const oldRating = ratings[player];
    let delta = avgRating - oldRating;
    const k = calculateK(res.points);
    const signedK = delta < 0 ? -k : k;

    if (useK) {
      if (res.points > 0 && delta > 0) avgRating = delta * k + oldRating;
      else if (res.points < 0 && delta < 0) avgRating = delta * k + oldRating;
      else if (res.points > 0 && delta < 0) avgRating = delta / k + oldRating;
      else if (res.points < 0 && delta > 0) avgRating = delta / k + oldRating;
    }
    if (weight !== 1) avgRating = oldRating + weight * (avgRating - oldRating);

    averagedResults[player] = {
      rating: avgRating,
      rd: avgRd,
      volatility: avgVol,
      expectedScore: avgExpected,
      score: avgScore,
      k: useK ? signedK : 1
    };
  }

  return averagedResults;
}

function toNumber(v) {
  if (typeof v === 'number') return v;
  const s = String(v === null || v === undefined ? '' : v).replace(/[\s  ]/g, '').replace(',', '.');
  return s === '' ? NaN : Number(s);
}

function toDate(v) {
  if (v instanceof Date) return isNaN(v.getTime()) ? null : v;
  if (!v) return null;
  const m = String(v).match(/^(\d{2})\.(\d{2})\.(\d{4})/);
  const d = m ? new Date(+m[3], +m[2] - 1, +m[1]) : new Date(v);
  return isNaN(d.getTime()) ? null : d;
}

/** Прямая f = a + b·x по парам [x, f]; null, если пар мало или связь слабая */
function fitLine(pairs) {
  const n = pairs.length;
  if (n < 5) return null;
  let sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0;
  pairs.forEach(([x, y]) => { sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y; });
  const vx = sxx - sx * sx / n, vy = syy - sy * sy / n, cxy = sxy - sx * sy / n;
  if (vx <= 0 || vy <= 0) return null;
  const r = cxy / Math.sqrt(vx * vy);
  if (r < 0.8) return null;
  const b = cxy / vx;
  return { a: (sy - b * sx) / n, b: b, r: r };
}

/** Лист турнирного формата → { name, close, entries: Map(игрок → { f, points }) } */
function readTournamentSheet(spreadsheet, name) {
  const sh = spreadsheet.getSheetByName(name);
  if (!sh) return null;
  const values = sh.getDataRange().getValues();
  if (values.length < 2) return null;
  const head = values[0].map(h => String(h).trim());
  const iName = head.indexOf('Имя игрока');
  const iDate = head.indexOf('Дата игры');
  const iF = head.indexOf('fОчки');
  const iPts = head.indexOf('Очки');
  const iW = head.indexOf('wОчки') >= 0 ? head.indexOf('wОчки') : head.indexOf('wОтветы');
  if (iName < 0) return null;

  const entries = new Map();
  let close = null;
  for (let r = 1; r < values.length; r++) {
    const player = String(values[r][iName] || '').trim();
    if (!player) continue;
    let f = iF >= 0 ? toNumber(values[r][iF]) : NaN;
    if (isNaN(f) && iPts >= 0 && iW >= 0) {
      const pts = toNumber(values[r][iPts]), w = toNumber(values[r][iW]);
      if (!isNaN(pts) && !isNaN(w)) f = (pts + 3 * w * 1000) / 4;   // игровой рейтинг турнира
    }
    if (isNaN(f)) continue;
    entries.set(player, { f: f, points: iPts >= 0 ? toNumber(values[r][iPts]) : NaN });
    const d = iDate >= 0 ? toDate(values[r][iDate]) : null;
    if (d && (!close || d > close)) close = d;
  }
  return { name: name, close: close, entries: entries };
}

function updateGlickoRatings() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = spreadsheet.getSheetByName("KinOlega_игрыG");
  if (!sheet) {
    SpreadsheetApp.getUi().alert("Лист 'KinOlega_игрыG' не найден!");
    return;
  }

  const lastRow = sheet.getLastRow();
  if (lastRow < 2) {
    SpreadsheetApp.getUi().alert("На листе недостаточно данных!");
    return;
  }

  const dataRange = sheet.getRange(2, 1, lastRow - 1, 32);
  let data = dataRange.getValues();

  // Строки с игроком и датой — по дате, пакету, номеру игры; пустые — в конец
  const isValidRow = row => row[COL.PLAYER] && !isNaN(new Date(row[COL.DATE]).getTime());
  data.sort((a, b) => {
    const va = isValidRow(a), vb = isValidRow(b);
    if (va !== vb) return va ? -1 : 1;
    if (!va) return 0;
    const dateA = new Date(a[COL.DATE]);
    const dateB = new Date(b[COL.DATE]);
    if (dateA.getTime() !== dateB.getTime()) return dateA - dateB;
    if (a[COL.PACKAGE] !== b[COL.PACKAGE]) return a[COL.PACKAGE] < b[COL.PACKAGE] ? -1 : 1;
    return a[COL.GAME] - b[COL.GAME];
  });
  const rows = data.filter(isValidRow);
  // Имена сравниваются без пробелов по краям (в листах турниров их нет); в лист вернём как было
  const originalNames = rows.map(row => row[COL.PLAYER]);
  rows.forEach(row => { row[COL.PLAYER] = String(row[COL.PLAYER]).trim(); });

  const playerTotalPoints = {};
  const playerGameCount = {};
  const playerOpponentTotalPoints = {};
  const playerOpponentCount = {};

  let currentPackage = rows[0] && rows[0][COL.PACKAGE];
  let packageData = [];
  const allPackages = [];
  for (let row of rows) {
    if (row[COL.PACKAGE] !== currentPackage) {
      allPackages.push(packageData);
      packageData = [];
      currentPackage = row[COL.PACKAGE];
    }
    packageData.push(row);
  }
  if (packageData.length > 0) allPackages.push(packageData);

  const tempPlayerStats = { package: {}, game: {}, overall: {} };
  const ensureStats = player => {
    ['package', 'game', 'overall'].forEach(type => {
      if (!tempPlayerStats[type][player]) {
        tempPlayerStats[type][player] = { rating: INITIAL_RATING, rd: INITIAL_RD, volatility: INITIAL_VOLATILITY };
      }
    });
  };

  // Последние значения рейтингов по ходу расчёта (вместо поиска по номерам строк)
  const last = { overall: {}, game: {}, pkg: {} };
  const has = (map, p) => Object.prototype.hasOwnProperty.call(map, p);
  const lastOf = (map, p) => (has(map, p) ? map[p] : INITIAL_RATING);
  const lastAvgOpp = {};

  // Турнирные данные
  const warnings = [];
  const tournamentPkgData = {};
  for (const pkgName in TOURNAMENT_PACKAGES) {
    const t = readTournamentSheet(spreadsheet, TOURNAMENT_PACKAGES[pkgName]);
    if (t) tournamentPkgData[pkgName] = t;
    else warnings.push(`Нет листа «${TOURNAMENT_PACKAGES[pkgName]}»: пакет ${pkgName} не попадёт в пакетный рейтинг`);
  }
  const seasons = [];
  for (const name of TOURNAMENT_SEASONS) {
    const t = readTournamentSheet(spreadsheet, name);
    if (!t) { warnings.push(`Нет листа сезона «${name}» — пропущен`); continue; }
    if (!t.close || t.entries.size < 2) { warnings.push(`Сезон «${name}»: нет дат или меньше двух игроков — пропущен`); continue; }
    seasons.push(t);
  }
  seasons.sort((a, b) => a.close - b.close);

  const log = [["Событие", "Дата закрытия", "Игрок", "fОчки", "Пакетный до", "Пакетный после", "Общий до", "Общий после"]];

  // Турнирный формат идёт и в игровой рейтинг: те же результаты и тот же вес, что у пакетного
  function applyToGameRating(levelData, pointsOf) {
    const res = calculateRatings(levelData, 'game', tempPlayerStats, p => lastOf(last.game, p),
      { useK: false, weight: TOURNAMENT_WEIGHT, pointsOf: pointsOf });
    for (const player in res) {
      last.game[player] = res[player].rating;
      tempPlayerStats.game[player] = { rating: res[player].rating, rd: res[player].rd, volatility: res[player].volatility };
    }
  }

  function applyTournamentSeason(season) {
    const levelData = [];
    season.entries.forEach((e, player) => { ensureStats(player); levelData.push([player, e.f]); });
    const res = calculateRatings(levelData, 'package', tempPlayerStats, p => lastOf(last.pkg, p),
      { useK: false, weight: TOURNAMENT_WEIGHT, pointsOf: row => row[1] });
    applyToGameRating(levelData, row => row[1]);
    for (const player in res) {
      const pkgBefore = lastOf(last.pkg, player);
      last.pkg[player] = res[player].rating;
      tempPlayerStats.package[player] = { rating: res[player].rating, rd: res[player].rd, volatility: res[player].volatility };

      const ovBefore = has(last.overall, player) ? last.overall[player] : '';
      // Общий рейтинг после сезона. Если игрок начал с турнира и общего рейтинга ещё нет — он появляется:
      // игровой и пакетный — по турниру, без поправки на соперников (как в первом пакете)
      let ovAfter = (lastOf(last.game, player) + 1.5 * last.pkg[player]) / 2.5;
      if (ovBefore !== '' && has(lastAvgOpp, player) && !isNaN(lastAvgOpp[player])) ovAfter *= getCoefficient(lastAvgOpp[player]);
      last.overall[player] = ovAfter;
      log.push([season.name, season.close, player, season.entries.get(player).f, pkgBefore, last.pkg[player], ovBefore, ovAfter]);
    }
  }

  let nextSeason = 0;
  // Пакет → результаты всех, кто его уже сыграл: опоздавшие сравниваются и с ними, а не только между собой
  const playedBefore = {};

  for (let pkg of allPackages) {
    const packageName = pkg[0][COL.PACKAGE];
    const chunkDate = new Date(pkg[0][COL.DATE]);
    while (nextSeason < seasons.length && seasons[nextSeason].close < chunkDate) {
      applyTournamentSeason(seasons[nextSeason++]);
    }

    const isTournamentPkg = has(TOURNAMENT_PACKAGES, packageName);
    const tour = tournamentPkgData[packageName];

    for (let row of pkg) {
      if (row[COL.PLAYER]) ensureStats(row[COL.PLAYER]);
    }

    // Пакетный рейтинг: турнирный формат — по fОчки, без K, с весом
    let pkgOpts = {};
    if (isTournamentPkg && !tour) pkgOpts = { pointsOf: () => NaN };
    if (isTournamentPkg && tour) {
      // Игроки без ответов (их нет в листе турнира): fОчки оцениваются по обычным очкам —
      // прямая по остальным участникам пакета (fОчки и очки связаны очень тесно, r ≈ 0.98)
      const missing = [], pairs = [];
      for (let row of pkg) {
        const e = tour.entries.get(row[COL.PLAYER]);
        const pts = parseFloat(row[COL.POINTS]);
        if (!e) { if (!isNaN(pts)) missing.push(row[COL.PLAYER]); continue; }
        if (!isNaN(pts)) pairs.push([pts, e.f]);
        if (!isNaN(e.points) && Math.abs(e.points - pts) >= 1) {
          warnings.push(`${packageName}: у «${row[COL.PLAYER]}» очки ${row[COL.POINTS]} в листе игр и ${e.points} в листе «${tour.name}»`);
        }
      }
      const line = missing.length ? fitLine(pairs) : null;
      if (missing.length) {
        warnings.push(line
          ? `${packageName}: нет ответов у ${missing.join(', ')} — fОчки оценены по очкам (по ${pairs.length} игрокам, r = ${line.r.toFixed(2)})`
          : `${packageName}: нет результатов у ${missing.join(', ')} в листе «${tour.name}» — в пакетном рейтинге за этот пакет не участвуют`);
      }
      pkgOpts = {
        useK: false, weight: TOURNAMENT_WEIGHT, pointsOf: row => {
          const e = tour.entries.get(row[COL.PLAYER]);
          if (e) return e.f;
          const pts = parseFloat(row[COL.POINTS]);
          return line && !isNaN(pts) ? line.a + line.b * pts : NaN;
        }
      };
    }
    const seenInPack = playedBefore[packageName] || (playedBefore[packageName] = {});
    pkgOpts.earlier = seenInPack;
    const packageResults = calculateRatings(pkg, 'package', tempPlayerStats, p => lastOf(last.pkg, p), pkgOpts);

    // запоминаем результат и состояние игрока ДО этого пакета — до того, как оно обновится ниже
    const pointsOfRow = pkgOpts.pointsOf || (row => parseFloat(row[COL.POINTS]));
    const mine = {};
    for (let row of pkg) {
      const player = row[COL.PLAYER], points = pointsOfRow(row);
      if (!player || isNaN(points)) continue;
      mine[player] = { points: (mine[player] ? mine[player].points : 0) + points, rating: lastOf(last.pkg, player),
        rd: tempPlayerStats.package[player].rd, volatility: tempPlayerStats.package[player].volatility };
    }
    Object.assign(seenInPack, mine);

    for (let row of pkg) {
      const player = row[COL.PLAYER];
      if (!player) continue;

      const initialPackageRating = lastOf(last.pkg, player);
      row[20] = initialPackageRating;

      if (packageResults[player]) {
        row[21] = packageResults[player].rating;
        tempPlayerStats.package[player] = {
          rating: packageResults[player].rating,
          rd: packageResults[player].rd,
          volatility: packageResults[player].volatility
        };
        row[26] = tempPlayerStats.package[player].rd;
        row[27] = tempPlayerStats.package[player].volatility;
        row[29] = packageResults[player].expectedScore;
        row[30] = packageResults[player].score;
      } else {
        row[21] = initialPackageRating;
        row[26] = tempPlayerStats.package[player].rd;
        row[27] = tempPlayerStats.package[player].volatility;
        row[29] = 0;
        row[30] = 0;
      }
      last.pkg[player] = row[21];
    }

    if (isTournamentPkg) {
      // Турнирный формат: игровой рейтинг считается по тем же fОчки, статистика соперников не копится
      const gameBefore = {};
      for (let row of pkg) gameBefore[row[COL.PLAYER]] = lastOf(last.game, row[COL.PLAYER]);
      if (tour) applyToGameRating(pkg, pkgOpts.pointsOf);
      for (let row of pkg) {
        const player = row[COL.PLAYER];
        const points = parseFloat(row[COL.POINTS]);
        if (!player || isNaN(points)) continue;

        playerTotalPoints[player] = (playerTotalPoints[player] || 0) + points;
        playerGameCount[player] = (playerGameCount[player] || 0) + 1;

        const avgPlayerPoints = playerGameCount[player] > 0 ? playerTotalPoints[player] / playerGameCount[player] : 0;
        const avgOpponentPoints = playerOpponentCount[player] > 0 ? playerOpponentTotalPoints[player] / playerOpponentCount[player] : 0;
        const gameRating = lastOf(last.game, player);

        row[18] = gameBefore[player];
        row[19] = gameRating;
        row[8] = tempPlayerStats.game[player].volatility;
        row[25] = tempPlayerStats.game[player].rd;
        row[22] = avgPlayerPoints;
        row[23] = avgOpponentPoints;
        row[27] = 0;
        row[28] = 0;
        row[31] = 0;
      }

      for (let row of pkg) {
        const player = row[COL.PLAYER];
        const points = parseFloat(row[COL.POINTS]);
        if (!player || isNaN(points)) continue;

        const prevOverall = lastOf(last.overall, player);
        row[2] = prevOverall;

        const packageRating = row[21];
        const gameRating = row[19];
        const packageRd = tempPlayerStats.package[player].rd;
        const gameRd = tempPlayerStats.game[player].rd;
        const packageVol = tempPlayerStats.package[player].volatility;
        const gameVol = tempPlayerStats.game[player].volatility;

        let overallRating = (gameRating + 1.5 * packageRating) / 2.5;
        let overallRd = (gameRd + 1.5 * packageRd) / 2.5;
        let overallVol = (gameVol + 1.5 * packageVol) / 2.5;

        const opponentAvgPoints = row[23];
        const isFirstPackage = prevOverall === INITIAL_RATING;
        if (!isFirstPackage && !isNaN(opponentAvgPoints)) {
          overallRating *= getCoefficient(opponentAvgPoints);
        }

        row[3] = overallRd;
        row[4] = overallVol;
        row[5] = overallRating;
        row[6] = overallRating - row[2];
        row[7] = overallRd;

        tempPlayerStats.overall[player] = { rating: overallRating, rd: overallRd, volatility: overallVol };
        last.overall[player] = overallRating;
        lastAvgOpp[player] = opponentAvgPoints;
      }
    } else {
      let currentGame = pkg[0][COL.GAME];
      let gameData = [];
      const allGames = [];
      for (let row of pkg) {
        if (row[COL.GAME] !== currentGame) {
          allGames.push(gameData);
          gameData = [];
          currentGame = row[COL.GAME];
        }
        gameData.push(row);
      }
      if (gameData.length > 0) allGames.push(gameData);

      for (let game of allGames) {
        const playersInGame = game
          .map(row => ({ player: row[COL.PLAYER], points: parseFloat(row[COL.POINTS]), row }))
          .filter(item => item.player && !isNaN(item.points));

        if (playersInGame.length < 2) {
          for (let item of playersInGame) {
            const { player, points, row } = item;
            playerTotalPoints[player] = (playerTotalPoints[player] || 0) + points;
            playerGameCount[player] = (playerGameCount[player] || 0) + 1;

            const avgPlayerPoints = playerTotalPoints[player] / playerGameCount[player];
            const avgOpponentPoints = playerOpponentCount[player] > 0 ? playerOpponentTotalPoints[player] / playerOpponentCount[player] : 0;
            const gameRating = lastOf(last.game, player);

            row[8] = tempPlayerStats.game[player].volatility;
            row[18] = gameRating;
            row[19] = gameRating;
            row[22] = avgPlayerPoints;
            row[23] = avgOpponentPoints;
            row[25] = tempPlayerStats.game[player].rd;
            row[26] = tempPlayerStats.package[player].rd;
            row[27] = 0;
            row[28] = 0;
            row[29] = 0;
            row[30] = 0;
            row[31] = 0;
          }
          continue;
        }

        for (let item of playersInGame) {
          const player = item.player;
          playerTotalPoints[player] = (playerTotalPoints[player] || 0) + item.points;
          playerGameCount[player] = (playerGameCount[player] || 0) + 1;

          let opponentPointsSum = 0;
          for (let other of playersInGame) {
            if (other.player !== player) opponentPointsSum += other.points;
          }
          playerOpponentTotalPoints[player] = (playerOpponentTotalPoints[player] || 0) + opponentPointsSum;
          playerOpponentCount[player] = (playerOpponentCount[player] || 0) + playersInGame.length - 1;
        }

        const gameResults = calculateRatings(game, 'game', tempPlayerStats, p => lastOf(last.game, p));

        for (let item of playersInGame) {
          const { player, row } = item;

          const avgPlayerPoints = playerTotalPoints[player] / playerGameCount[player];
          const avgOpponentPoints = playerOpponentCount[player] > 0 ? playerOpponentTotalPoints[player] / playerOpponentCount[player] : 0;
          const initialGameRating = lastOf(last.game, player);

          row[22] = avgPlayerPoints;
          row[23] = avgOpponentPoints;
          row[26] = tempPlayerStats.package[player].rd;
          row[29] = (packageResults[player] && packageResults[player].expectedScore) || 0;
          row[30] = (packageResults[player] && packageResults[player].score) || 0;

          if (gameResults[player]) {
            const delta = gameResults[player].rating - initialGameRating;
            const k = calculateK(parseFloat(row[COL.POINTS]));
            const signedK = delta < 0 ? -k : k;

            row[18] = initialGameRating;
            tempPlayerStats.game[player] = {
              rating: gameResults[player].rating,
              rd: gameResults[player].rd,
              volatility: gameResults[player].volatility
            };
            row[19] = gameResults[player].rating;
            row[8] = gameResults[player].volatility;
            row[25] = gameResults[player].rd;
            row[27] = gameResults[player].expectedScore;
            row[28] = gameResults[player].score;
            row[31] = signedK;
          } else {
            row[18] = initialGameRating;
            row[19] = initialGameRating;
            row[8] = tempPlayerStats.game[player].volatility;
            row[25] = tempPlayerStats.game[player].rd;
            row[27] = 0;
            row[28] = 0;
            row[31] = 0;
          }
          last.game[player] = row[19];
        }
      }

      for (let row of pkg) {
        const player = row[COL.PLAYER];
        const points = parseFloat(row[COL.POINTS]);
        if (!player || isNaN(points)) continue;

        const prevOverall = lastOf(last.overall, player);
        row[2] = prevOverall;

        const packageRating = row[21];
        const gameRating = row[19];
        const packageRd = tempPlayerStats.package[player].rd;
        const gameRd = tempPlayerStats.game[player].rd;
        const packageVol = tempPlayerStats.package[player].volatility;
        const gameVol = tempPlayerStats.game[player].volatility;

        let overallRating = (gameRating + 1.5 * packageRating) / 2.5;
        let overallRd = (gameRd + 1.5 * packageRd) / 2.5;
        let overallVol = (gameVol + 1.5 * packageVol) / 2.5;

        const opponentAvgPoints = row[23];
        if (!isNaN(opponentAvgPoints)) {
          overallRating *= getCoefficient(opponentAvgPoints);
        }

        row[3] = overallRd;
        row[4] = overallVol;
        row[5] = overallRating;
        row[6] = overallRating - row[2];
        row[7] = overallRd;

        tempPlayerStats.overall[player] = { rating: overallRating, rd: overallRd, volatility: overallVol };
        last.overall[player] = overallRating;
        lastAvgOpp[player] = opponentAvgPoints;
      }
    }
  }
  while (nextSeason < seasons.length) applyTournamentSeason(seasons[nextSeason++]);

  rows.forEach((row, i) => { row[COL.PLAYER] = originalNames[i]; });
  dataRange.setValues(data);

  const logSheet = spreadsheet.getSheetByName(TOURNAMENT_LOG_SHEET) || spreadsheet.insertSheet(TOURNAMENT_LOG_SHEET);
  logSheet.clear();
  if (log.length > 1) logSheet.getRange(1, 1, log.length, log[0].length).setValues(log);

  SpreadsheetApp.flush();
  const extra = warnings.length
    ? `\n\nОбратите внимание (${warnings.length}):\n• ` + warnings.slice(0, 15).join('\n• ') + (warnings.length > 15 ? `\n… и ещё ${warnings.length - 15}` : '')
    : '';
  SpreadsheetApp.getUi().alert(`Рейтинги обновлены! Турнирных событий в листе «${TOURNAMENT_LOG_SHEET}»: ${seasons.length}.` + extra);
}
