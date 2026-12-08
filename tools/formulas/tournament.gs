function calculateTournamentRating(year) {
  year = year || 2026;
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var seasonSheetNames = ['Зима_' + year, 'Весна_' + year, 'Лето_' + year, 'Осень_' + year];

  // Сбор данных по существующим сезонным листам
  var existingSeasons = [];
  var seasonData = {}; // название -> { players: [{name, rating}], count: N, avgRating: число }

  seasonSheetNames.forEach(function(sheetName) {
    var sheet = ss.getSheetByName(sheetName);
    if (!sheet) return;

    var lastRow = sheet.getLastRow();
    if (lastRow < 2) return;

    var data = sheet.getRange(2, 4, lastRow - 1, 2).getValues(); // столбцы D и E
    var players = [];
    var sumRating = 0;
    data.forEach(function(row) {
      var name = row[0];
      var rating = row[1];
      if (name && typeof rating === 'number' && !isNaN(rating)) {
        var cleanName = String(name).trim();
        players.push({ name: cleanName, rating: rating });
        sumRating += rating;
      }
    });
    if (players.length === 0) return;

    var avg = sumRating / players.length;
    seasonData[sheetName] = {
      players: players,
      count: players.length,
      avgRating: avg
    };
    existingSeasons.push(sheetName);
  });

  // Лист для результатов
  var resultSheet = ss.getSheetByName('KinOlega_' + year);
  if (!resultSheet) {
    resultSheet = ss.insertSheet('KinOlega_' + year);
  }

  if (existingSeasons.length === 0) {
    var oldLastRow = resultSheet.getLastRow();
    if (oldLastRow > 0) {
      resultSheet.getRange(1, 1, oldLastRow, 4).clearContent();
    }
    resultSheet.getRange('A1').setValue('Нет сыгранных сезонов');
    return;
  }

  // Сбор статистики по каждому игроку
  var playerMap = {}; // имя -> { weightedSum, weightSum, seasonsPresent: Set }
  existingSeasons.forEach(function(seasonName) {
    var data = seasonData[seasonName];
    var count = data.count;
    data.players.forEach(function(p) {
      var name = p.name;
      if (!playerMap[name]) {
        playerMap[name] = {
          weightedSum: 0,
          weightSum: 0,
          seasonsPresent: new Set()
        };
      }
      playerMap[name].weightedSum += p.rating * count;
      playerMap[name].weightSum += count;
      playerMap[name].seasonsPresent.add(seasonName);
    });
  });

  // Расчёт итоговых очков и штрафов
  var playersArray = [];
  var totalSeasons = existingSeasons.length;

  for (var name in playerMap) {
    var info = playerMap[name];
    var baseRating = info.weightedSum / info.weightSum; // базовый средневзвешенный рейтинг

    // Суммируем фиксированные штрафы за пропущенные сезоны
    var totalPenalty = 0;
    existingSeasons.forEach(function(seasonName) {
      if (!info.seasonsPresent.has(seasonName)) {
        var sData = seasonData[seasonName];
        var penaltyForSeason = 0.0152 * Math.pow(sData.count, 0.585) * sData.avgRating;
        totalPenalty += penaltyForSeason;
      }
    });

    // Итоговый рейтинг не может быть отрицательным
    var finalRating = Math.max(0, Math.round(baseRating - totalPenalty));
    var penaltyPoints = Math.round(totalPenalty);

    playersArray.push({
      name: name,
      finalRating: finalRating,
      penaltyPoints: penaltyPoints,
      baseRating: baseRating,
      missedCount: totalSeasons - info.seasonsPresent.size
    });
  }

  // Сортировка по убыванию итогового рейтинга
  playersArray.sort(function(a, b) {
    if (a.finalRating !== b.finalRating) {
      return b.finalRating - a.finalRating;
    }
    return a.name.localeCompare(b.name);
  });

  // Определение мест
  var rank = 1;
  var prevRating = null;
  var output = [['Место', 'Имя', 'tОчки', 'Штраф']];
  playersArray.forEach(function(player, index) {
    if (prevRating === null || player.finalRating !== prevRating) {
      rank = index + 1;
    }
    output.push([rank, player.name, player.finalRating, player.penaltyPoints]);
    prevRating = player.finalRating;
  });

  // Очищаем только содержимое предыдущей таблицы, формат остаётся
  var currentLastRow = resultSheet.getLastRow();
  if (currentLastRow > 0) {
    resultSheet.getRange(1, 1, currentLastRow, 4).clearContent();
  }

  // Записываем новые данные
  resultSheet.getRange(1, 1, output.length, 4).setValues(output);
  resultSheet.autoResizeColumns(1, 4);
  SpreadsheetApp.flush();
}
