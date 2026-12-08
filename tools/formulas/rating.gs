/**
 * KinOlega Quiz — этап 2: заполнение листа Rating
 *
 * Запускать ПОСЛЕ «Обновить рейтинги» (файл Glicko2.gs): берёт готовые рейтинги из листа KinOlega_игрыG
 * и турнирные сезоны из листа «Рейтинг_турниры».
 *
 * Отличия от прежней версии:
 *   • MISSED — пропуски среди последних MISSED_WINDOW событий (пакеты и турнирные сезоны, по времени),
 *     штраф при 3 и более пропусках. Одно окно для всех игроков: старые пропуски со временем уходят;
 *   • RATING — по самой поздней игре игрока (по дате), плюс турнирный сезон, если он был после неё;
 *   • колонки сезонов (Зима_2026, Весна_2026 …) — общий рейтинг игрока после сезона; стоят между пакетами
 *     по времени, чтобы было видно, как менялся рейтинг. Сайт берёт только колонки KinOlega#.
 */

// Сколько последних событий (пакетов и сезонов) смотреть при подсчёте пропусков; 0 — все события
const MISSED_WINDOW = 10;

// На какую долю снижается рейтинг за пропуски. До 5 пропусков — прежняя формула (3 → 1%, 5 → 2%),
// с 6-го — ещё по 2% за каждый, не больше 12% (решение автора 8 декабря 2026)
function missShare(missed) {
  if (missed <= 2) return 0;
  const old = x => 1 - 1 / (0.0001 * x * x + 0.0052 * x + 0.9934);
  return missed <= 5 ? old(missed) : old(5) + 0.02 * (Math.min(missed, 10) - 5);
}

function updatePlayerRatings() {
  let spreadsheet = SpreadsheetApp.getActiveSpreadsheet();

  // Получаем листы
  let gamesSheet = spreadsheet.getSheetByName("KinOlega_игрыG");
  let ratingSheet = spreadsheet.getSheetByName("Rating");

  if (!gamesSheet || !ratingSheet) {
    Logger.log("Листы 'KinOlega_игрыG' или 'Rating' не найдены!");
    return;
  }

  let lastRow = gamesSheet.getLastRow();
  if (lastRow < 2) {
    Logger.log("На листе KinOlega_игрыG недостаточно данных!");
    return;
  }
  let dataRange = gamesSheet.getRange(2, 1, lastRow - 1, 18); // Столбцы A-R (R — дата игры)
  let data = dataRange.getValues();

  // 1. Собираем уникальных игроков (столбец A)
  let playersSet = new Set();
  data.forEach(row => {
    let player = row[0];
    if (player && typeof player === 'string') {
      playersSet.add(player.trim());
    }
  });
  let uniquePlayers = Array.from(playersSet);
  if (uniquePlayers.length === 0) {
    Logger.log("Не найдено ни одного игрока в листе KinOlega_игрыG!");
    return;
  }

  // Последний рейтинг игрока — по самой поздней игре (дата; при равной дате — строка ниже)
  let playerLastRating = {};
  data.forEach((row, index) => {
    let player = row[0];
    if (player && typeof player === 'string') {
      player = player.trim();
      let rating = parseFloat(row[5]); // Столбец F — nRating
      if (!isNaN(rating)) {
        let time = new Date(row[17]).getTime();
        if (isNaN(time)) time = 0;
        let prev = playerLastRating[player];
        if (!prev || time > prev.time || (time === prev.time && index + 2 > prev.rowIndex)) {
          playerLastRating[player] = { rowIndex: index + 2, time: time, rating: rating };
        }
      }
    }
  });

  // Турнирный сезон, сыгранный ПОСЛЕ последней игры игрока, — из листа турнирного лога.
  // Сезон шёл после игры, если «Общий до» в логе равен рейтингу из этой игры.
  // Заодно собираем колонки сезонов: сезон → { name, close, ratings: игрок → общий рейтинг после сезона }
  let seasonAfter = {};
  let seasonPlayers = {}; // сезон → Set игроков, которые в нём играли (для MISSED)
  let seasonClose = {};   // сезон → время последней игры сезона
  let tourOnly = {};      // игроки, которые пока играли только турнир: игрок → общий рейтинг после последнего сезона
  let logSheet = spreadsheet.getSheetByName("Рейтинг_турниры"); // лист, который пишет «Обновить рейтинги»
  if (logSheet && logSheet.getLastRow() > 1) {
    let log = logSheet.getDataRange().getValues();
    let head = log[0].map(h => String(h).trim());
    let iEvent = head.indexOf('Событие'), iClose = head.indexOf('Дата закрытия');
    let iPlayer = head.indexOf('Игрок'), iBefore = head.indexOf('Общий до'), iAfter = head.indexOf('Общий после');
    if (iEvent >= 0 && iPlayer >= 0 && iBefore >= 0 && iAfter >= 0) {
      log.slice(1).forEach(r => {
        let player = String(r[iPlayer] || '').trim();
        let season = String(r[iEvent] || '').trim();
        let before = parseFloat(r[iBefore]), after = parseFloat(r[iAfter]);
        if (season && player) {
          if (!seasonPlayers[season]) {
            seasonPlayers[season] = new Set();
            let close = iClose >= 0 ? new Date(r[iClose]).getTime() : NaN;
            seasonClose[season] = isNaN(close) ? Infinity : close;
          }
          seasonPlayers[season].add(player);
        }
        if (season && player && !isNaN(after)) {
          if (!seasonAfter[season]) {
            let close = iClose >= 0 ? new Date(r[iClose]).getTime() : NaN;
            seasonAfter[season] = { name: season, close: isNaN(close) ? Infinity : close, ratings: {} };
          }
          seasonAfter[season].ratings[player] = after;
        }
        if (player && !playersSet.has(player) && !isNaN(after)) tourOnly[player] = after;   // лог идёт по порядку — останется последний сезон
        if (!playerLastRating[player] || isNaN(before) || isNaN(after)) return;
        if (Math.abs(before - playerLastRating[player].rating) < 1e-6) {
          playerLastRating[player].rating = after;
        }
      });
    }
  }

  // Игроки, начавшие с турнира (в листе игр их нет): тоже попадают в Rating — с рейтингом после последнего сезона
  Object.keys(tourOnly).forEach(player => {
    uniquePlayers.push(player);
    playerLastRating[player] = { rowIndex: 0, time: 0, rating: tourOnly[player] };
  });

  // 2. Собираем уникальные пакеты (столбец P) и сортируем по номеру
  let packagesSet = new Set();
  let packageFirstGame = {}; // пакет → время первой игры (чтобы поставить сезоны между пакетами)
  data.forEach(row => {
    let pkg = row[15];
    if (pkg) {
      pkg = pkg.toString().trim();
      packagesSet.add(pkg);
      let time = new Date(row[17]).getTime();
      if (!isNaN(time) && !(packageFirstGame[pkg] <= time)) packageFirstGame[pkg] = time;
    }
  });

  // Вспомогательная функция: извлекает первое число из строки
  function extractNumber(str) {
    let match = str.toString().match(/\d+/);
    return match ? parseInt(match[0], 10) : 0;
  }

  let uniquePackages = Array.from(packagesSet).sort((a, b) => extractNumber(a) - extractNumber(b));
  Logger.log("Отсортированные пакеты: " + uniquePackages.join(", "));

  // 3. Текущие заголовки листа Rating
  let ratingLastColumn = ratingSheet.getLastColumn();
  let ratingLastRow = ratingSheet.getLastRow();
  let currentHeaders = ratingLastColumn > 0
    ? ratingSheet.getRange(1, 1, 1, ratingLastColumn).getValues()[0]
    : [];

  const fixedHeaders = ['RANK', 'PLAYER', 'RATING', 'WINS', 'GAMES', 'avg_P', 'avg_P_opp', 'MISSED'];

  let existingPackages = currentHeaders.slice(fixedHeaders.length).filter(header =>
    header !== '' && !fixedHeaders.includes(header) && header !== 'avg_P_opp' && header !== 'avg_P' &&
    !seasonAfter[String(header).trim()] && !/^(Зима|Весна|Лето|Осень)_\d{4}$/.test(String(header).trim()) // колонки сезонов — не пакеты
  );

  let allPackagesSet = new Set([...existingPackages, ...uniquePackages]);
  let allPackages = Array.from(allPackagesSet).sort((a, b) => extractNumber(a) - extractNumber(b));

  // 4. Данные игроков
  let playerData = {};
  uniquePlayers.forEach(player => {
    playerData[player] = {
      lastRating: null,
      wins: 0,
      games: 0,
      packageRatings: {},
      points: [],
      opponentPoints: [],
      participatedPackages: new Set()
    };
    allPackages.forEach(pkg => {
      playerData[player].packageRatings[pkg] = null;
    });
  });

  // 5. Сортируем по пакету и номеру игры
  data.sort((a, b) => {
    let pkgA = a[15], pkgB = b[15];
    if (pkgA !== pkgB) {
      return extractNumber(pkgA) - extractNumber(pkgB);
    }
    return (a[16] || 0) - (b[16] || 0);
  });

  let currentPackage = data[0][15];
  let packageData = [];
  let allPackagesData = [];

  for (let row of data) {
    if (!row[15]) continue;
    if (row[15] !== currentPackage) {
      allPackagesData.push(packageData);
      packageData = [];
      currentPackage = row[15];
    }
    packageData.push(row);
  }
  if (packageData.length > 0) {
    allPackagesData.push(packageData);
  }

  allPackagesData.forEach(pkg => {
    if (pkg.length === 0) return;
    let pkgName = pkg[0][15];

    let currentGame = pkg[0][16];
    let gameData = [];
    let allGames = [];

    for (let row of pkg) {
      if (!row[16]) continue;
      if (row[16] !== currentGame) {
        allGames.push(gameData);
        gameData = [];
        currentGame = row[16];
      }
      gameData.push(row);
    }
    if (gameData.length > 0) {
      allGames.push(gameData);
    }

    allGames.forEach(game => {
      game.forEach(row => {
        let player = row[0];
        if (player) {
          player = player.toString().trim();
          playerData[player].games += 1;
          playerData[player].participatedPackages.add(pkgName.toString().trim());
          let points = parseFloat(row[1]);
          if (!isNaN(points)) {
            playerData[player].points.push(points);
          } else {
            Logger.log(`Некорректные очки для ${player}: ${row[1]}`);
          }
        }
      });

      game.forEach(row => {
        let player = row[0];
        if (!player) return;
        player = player.toString().trim();
        let points = parseFloat(row[1]);
        if (isNaN(points)) return;

        let opponentPoints = game
          .filter(r => r[0] && r[0].toString().trim() !== player)
          .map(r => parseFloat(r[1]))
          .filter(p => !isNaN(p));

        if (opponentPoints.length > 0) {
          playerData[player].opponentPoints.push(...opponentPoints);
        } else {
          Logger.log(`Нет оппонентов для ${player} в игре ${row[16]} пакета ${row[15]}`);
        }
      });

      let gamePlayers = game
        .map(r => ({ player: r[0], points: parseFloat(r[1]) }))
        .filter(item => item.player && !isNaN(item.points));

      if (gamePlayers.length >= 2) {
        gamePlayers.sort((a, b) => b.points - a.points);
        let maxPoints = gamePlayers[0].points;
        let winners = gamePlayers.filter(p => p.points === maxPoints);
        winners.forEach(winner => {
          let p = winner.player.toString().trim();
          if (playerData[p]) {
            playerData[p].wins += 1;
          }
        });
      }
    });

    pkg.forEach(row => {
      let player = row[0];
      if (!player) return;
      player = player.toString().trim();
      let rating = parseFloat(row[5]);
      if (!isNaN(rating)) {
        playerData[player].packageRatings[pkgName] = rating;
      }
    });
  });

  // Игры турнирных сезонов идут в WINS и GAMES (avg_P и avg_P_opp — только по пакетам):
  // одна игра сезона = одна игра; победа — первое место по fОчки
  let seasonNum = v => typeof v === 'number' ? v : parseFloat(String(v === null || v === undefined ? '' : v).replace(/[\s  ]/g, '').replace(',', '.'));
  Object.keys(seasonPlayers).forEach(season => {
    let sh = spreadsheet.getSheetByName(season);
    if (!sh) return;
    let values = sh.getDataRange().getValues();
    if (values.length < 2) return;
    let head = values[0].map(h => String(h).trim());
    let iName = head.indexOf('Имя игрока'), iGame = head.indexOf('Игра'), iPts = head.indexOf('Очки'), iF = head.indexOf('fОчки');
    if (iName < 0 || iGame < 0) return;
    let byGame = {};
    values.slice(1).forEach(r => {
      let player = String(r[iName] || '').trim();
      if (!player || !playerData[player]) return;
      let game = String(r[iGame] || '').trim() || '—';
      (byGame[game] = byGame[game] || []).push({ player: player, points: iPts >= 0 ? seasonNum(r[iPts]) : NaN, f: iF >= 0 ? seasonNum(r[iF]) : NaN });
    });
    Object.keys(byGame).forEach(game => {
      let items = byGame[game];
      items.forEach(it => { playerData[it.player].games += 1; });
      let scored = items.filter(it => !isNaN(it.f));
      if (scored.length >= 2) {
        let best = Math.max(...scored.map(it => it.f));
        scored.filter(it => it.f === best).forEach(it => { playerData[it.player].wins += 1; });
      }
    });
  });

  uniquePlayers.forEach(player => {
    if (playerLastRating[player]) {
      playerData[player].lastRating = playerLastRating[player].rating;
    }
  });

  // DECAY: снижение рейтинга за пропуски среди последних MISSED_WINDOW событий (пакеты + сезоны, по времени).
  // Самый новый пакет (OPEN_EVENTS): кто сыграл — участие засчитано сразу, кто не сыграл — пропуск только когда появится следующий.
  // Пакет полуфинала стоит в ряду по дате появления: его могут доигрывать и намного позже.
  // Что вышло до первой игры человека (APPEARED раньше JOINED), в пропуски не идёт — пока человек играет:
  // хотя бы одна игра с тех пор, как вышло третье с конца событие. Давно не играл — считается всё, как у остальных.
  let events = uniquePackages.map(pkg => ({ name: pkg, season: false, time: packageFirstGame[pkg] !== undefined ? packageFirstGame[pkg] : 0 }))
    .concat(Object.keys(seasonPlayers).map(season => ({ name: season, season: true,
      time: /^(Плейофф|Финал)_/.test(season) ? APPEARED[season] : seasonClose[season] })))
    .sort((a, b) => a.time - b.time);
  const took = (player, e) => e.season ? seasonPlayers[e.name].has(player) : playerData[player].participatedPackages.has(e.name);

  const activeSince = events.map(e => APPEARED[e.name]).sort((a, b) => a - b).slice(-3)[0];

  uniquePlayers.forEach(player => {
    let active = LATEST[player] >= activeSince;
    let mine = events.filter(e => !OPEN_EVENTS.includes(e.name) || took(player, e));
    let recentEvents = MISSED_WINDOW > 0 ? mine.slice(-MISSED_WINDOW) : mine;
    let missed = recentEvents.filter(e => !took(player, e) && !(active && APPEARED[e.name] < JOINED[player])).length;
    playerData[player].missedPackages = missed;

    playerData[player].decayedRating = (playerData[player].lastRating || 0) * (1 - missShare(missed));
  });

  // 6. Данные для вывода
  // Колонки истории: пакеты по номеру; сезон — после последнего пакета, начатого до конца сезона
  let historyColumns = allPackages.slice();
  Object.values(seasonAfter).sort((a, b) => a.close - b.close).forEach(season => {
    let insertAt = 0;
    historyColumns.forEach((col, i) => {
      let time = seasonAfter[col] ? seasonAfter[col].close : packageFirstGame[col];
      if (time !== undefined && time <= season.close) insertAt = i + 1;
    });
    historyColumns.splice(insertAt, 0, season.name);
  });

  let headers = [...fixedHeaders, ...historyColumns];
  let outputData = [headers];

  let existingPlayers = [];
  if (ratingLastRow > 1) {
    let existingData = ratingSheet.getRange(2, 2, ratingLastRow - 1, 1).getValues();
    existingPlayers = existingData.map(row => row[0])
      .filter(p => p && typeof p === 'string')
      .map(p => p.trim());
  }

  let allPlayersSet = new Set([...existingPlayers, ...uniquePlayers]);
  let allPlayers = Array.from(allPlayersSet);

  allPlayers.sort((a, b) => {
    let ratingA = playerData[a]?.decayedRating || 0;
    let ratingB = playerData[b]?.decayedRating || 0;
    return ratingB - ratingA;
  });

  allPlayers.forEach((player, index) => {
    let avgPoints = playerData[player]?.points.length > 0
      ? playerData[player].points.reduce((sum, p) => sum + p, 0) / playerData[player].points.length
      : 0;

    let avgOpponentPoints = playerData[player]?.opponentPoints.length > 0
      ? playerData[player].opponentPoints.reduce((sum, p) => sum + p, 0) / playerData[player].opponentPoints.length
      : 0;

    let row = [
      index + 1,
      player,
      playerData[player]?.decayedRating || '',
      playerData[player]?.wins || 0,
      playerData[player]?.games || 0,
      avgPoints,
      avgOpponentPoints,
      playerData[player]?.missedPackages || 0
    ];

    historyColumns.forEach(col => {
      if (seasonAfter[col]) {
        row.push(seasonAfter[col].ratings[player] !== undefined ? seasonAfter[col].ratings[player] : '');
      } else {
        row.push(playerData[player]?.packageRatings[col] || '');
      }
    });

    outputData.push(row);
  });

  // 7. Обновляем лист Rating
  if (ratingLastRow > 0 && ratingLastColumn > 0) {
    ratingSheet.getRange(1, 1, ratingLastRow, ratingLastColumn).clearContent();
  }
  ratingSheet.getRange(1, 1, outputData.length, outputData[0].length).setValues(outputData);

  Logger.log("Рейтинги игроков обновлены на листе Rating (с учётом decay)!");
}
