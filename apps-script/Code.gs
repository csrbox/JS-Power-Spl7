/**
 * ============================================================================
 * SPL 7 - AHMEDABAD (Sol Gaam Leva Patidar Unity)
 * Cricket Auction Management Portal - Google Apps Script Backend
 * ============================================================================
 *
 * OPTIMIZED FOR FAST MULTI-DEVICE SYNC:
 * - Uses CacheService.getScriptCache() for ~150-250ms reads across devices.
 * - ?action=getAll  : returns full snapshot (players + live teams/entries/targets)
 * - ?action=getLive : fast delta endpoint returning only teams, auctionEntries, targets, version
 * - POST saveAuctionEntry / saveTarget / deleteTarget update Sheets + RAM cache atomically
 * - Enforces JS COMPANY fixed player deductions (Akshay 15 CR + Vishwa 11 CR = 26 CR, 74 CR auction purse)
 * ============================================================================
 */

var SHEET_NAMES = {
  PLAYERS: 'Player_Register',
  AUCTION: 'Auction_Entries',
  TEAMS: 'Teams',
  TARGETS: 'Target_Plan'
};

var CACHE_KEYS = {
  PLAYERS: 'spl7_players_cache_v2',
  LIVE: 'spl7_live_cache_v2'
};

// Fixed player deductions (CR) enforced server-side
var FIXED_COSTS_BY_TEAM = {
  'js power': [15, 11],
  'js mavericks': [15, 11],
  'js company': [15, 11],
  't01': [15, 11],
  '1': [15, 11]
};

var SCALE = 1000000; // 1 CR = 1,000,000 micro-CR (exact up to 6 decimal places)

/**
 * Safely converts numeric or text (e.g. "25LAC", "50LAC", "1CR", "0.25") to micro-CR.
 */
function toMicroCR(val) {
  if (val === null || val === undefined || val === '') return 0;
  if (typeof val === 'number') return Math.round(val * SCALE);
  var str = String(val).replace(/,/g, '').trim().toUpperCase();
  var num = parseFloat(str);
  if (isNaN(num)) return NaN;
  if (str.indexOf('LAC') !== -1 || str.indexOf('LAKH') !== -1) {
    return Math.round((num / 100) * SCALE);
  }
  return Math.round(num * SCALE);
}

function fromMicroCR(micro) {
  return Math.round(micro) / SCALE;
}

function getFixedCostMicro_(teamName, teamId) {
  var nameKey = String(teamName || '').trim().toLowerCase();
  var idKey = String(teamId || '').trim().toLowerCase();
  var arr = FIXED_COSTS_BY_TEAM[nameKey] || FIXED_COSTS_BY_TEAM[idKey];
  if (!arr || !arr.length) return 0;
  var sum = 0;
  for (var i = 0; i < arr.length; i++) {
    sum += toMicroCR(arr[i]);
  }
  return sum;
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * Handles GET requests:
 * - ?action=health
 * - ?action=getLive (fast RAM-cached live state without 170-row Player_Register)
 * - ?action=getAll  (full snapshot; pass &refresh=1 to bypass cache)
 */
function doGet(e) {
  try {
    var params = (e && e.parameter) ? e.parameter : {};
    var action = params.action ? String(params.action) : 'getAll';
    var forceRefresh = params.refresh === '1';

    if (action === 'health') {
      return jsonResponse({
        ok: true,
        service: 'SPL7-Auction-API',
        serverTime: new Date().toISOString()
      });
    }

    if (action === 'getLive') {
      var live = getLiveSnapshot_(forceRefresh);
      return jsonResponse({
        ok: true,
        data: live,
        serverTime: new Date().toISOString()
      });
    }

    if (action === 'getAll') {
      var players = getPlayersSnapshot_(forceRefresh);
      var liveData = getLiveSnapshot_(forceRefresh);
      return jsonResponse({
        ok: true,
        data: {
          players: players,
          teams: liveData.teams,
          auctionEntries: liveData.auctionEntries,
          targets: liveData.targets,
          version: liveData.version
        },
        serverTime: new Date().toISOString()
      });
    }

    return jsonResponse({ ok: false, error: 'Unknown action: ' + action });
  } catch (err) {
    return jsonResponse({
      ok: false,
      error: err && err.message ? err.message : String(err)
    });
  }
}

/**
 * Handles POST requests (text/plain JSON to avoid CORS preflight):
 * - saveAuctionEntry
 * - saveTarget
 * - deleteTarget
 */
function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);
  } catch (lockErr) {
    return jsonResponse({
      ok: false,
      error: 'Server is busy processing another request. Please try again.'
    });
  }

  try {
    var rawBody = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    var payload;
    try {
      payload = JSON.parse(rawBody);
    } catch (parseErr) {
      return jsonResponse({ ok: false, error: 'Invalid JSON request payload.' });
    }

    var action = payload.action || 'saveAuctionEntry';

    if (action === 'saveAuctionEntry') {
      return jsonResponse(saveAuctionEntry_(payload));
    }
    if (action === 'saveTarget') {
      return jsonResponse(saveTarget_(payload));
    }
    if (action === 'deleteTarget') {
      return jsonResponse(deleteTarget_(payload));
    }

    return jsonResponse({ ok: false, error: 'Unsupported POST action: ' + action });
  } catch (err) {
    return jsonResponse({
      ok: false,
      error: err && err.message ? err.message : String(err)
    });
  } finally {
    try {
      lock.releaseLock();
    } catch (releaseErr) {
      // Ignore
    }
  }
}

function getPlayersSnapshot_(forceRefresh) {
  var cache = CacheService.getScriptCache();
  if (!forceRefresh) {
    var cached = cache.get(CACHE_KEYS.PLAYERS);
    if (cached) {
      try {
        return JSON.parse(cached);
      } catch (e) {
        // Fallback to sheet read
      }
    }
  }

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var playerSheet = ss.getSheetByName(SHEET_NAMES.PLAYERS);
  if (!playerSheet) throw new Error('Missing sheet: ' + SHEET_NAMES.PLAYERS);

  var players = readPlayers_(playerSheet);
  try {
    var serialized = JSON.stringify(players);
    if (serialized.length < 95000) {
      cache.put(CACHE_KEYS.PLAYERS, serialized, 300);
    }
  } catch (e) {
    // Ignore cache size limits
  }
  return players;
}

function getLiveSnapshot_(forceRefresh) {
  var cache = CacheService.getScriptCache();
  if (!forceRefresh) {
    var cached = cache.get(CACHE_KEYS.LIVE);
    if (cached) {
      try {
        return JSON.parse(cached);
      } catch (e) {
        // Fallback to sheet read
      }
    }
  }
  return refreshLiveCache_();
}

function refreshLiveCache_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var teamSheet = ss.getSheetByName(SHEET_NAMES.TEAMS);
  var auctionSheet = ss.getSheetByName(SHEET_NAMES.AUCTION);
  if (!teamSheet) throw new Error('Missing sheet: ' + SHEET_NAMES.TEAMS);
  if (!auctionSheet) throw new Error('Missing sheet: ' + SHEET_NAMES.AUCTION);

  var targetSheet = ss.getSheetByName(SHEET_NAMES.TARGETS);
  var live = {
    teams: readTeams_(teamSheet),
    auctionEntries: readAuctionEntries_(auctionSheet),
    targets: targetSheet ? readTargets_(targetSheet) : [],
    version: Date.now()
  };
  writeLiveCache_(live);
  return live;
}

function writeLiveCache_(live) {
  try {
    var serialized = JSON.stringify(live);
    if (serialized.length < 95000) {
      CacheService.getScriptCache().put(CACHE_KEYS.LIVE, serialized, 21600);
    }
  } catch (e) {
    // Ignore cache size errors
  }
}

function buildHeaderMap_(headerRow) {
  var map = {};
  for (var i = 0; i < headerRow.length; i++) {
    var key = String(headerRow[i] || '').trim().toLowerCase();
    if (key) map[key] = i;
  }
  return map;
}

function findColIdx_(headerMap, candidates) {
  for (var i = 0; i < candidates.length; i++) {
    var idx = headerMap[candidates[i].toLowerCase()];
    if (idx !== undefined) return idx;
  }
  return -1;
}

function getCol_(row, headerMap, candidates) {
  var idx = findColIdx_(headerMap, candidates);
  return idx !== -1 ? row[idx] : '';
}

function setCol_(rowArr, headerMap, candidates, value) {
  var idx = findColIdx_(headerMap, candidates);
  if (idx !== -1) rowArr[idx] = value;
}

function readPlayers_(sheet) {
  var values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];

  var headers = buildHeaderMap_(values[0]);
  var list = [];

  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    var playerId = String(getCol_(row, headers, ['Player ID', 'PlayerID']) || '').trim();
    var playerName = String(getCol_(row, headers, ['Player Name', 'Name']) || '').trim();
    if (!playerId && !playerName) continue;

    var basePriceMicro = toMicroCR(getCol_(row, headers, ['Base Price', 'BasePrice']));
    list.push({
      playerId: playerId,
      playerName: playerName,
      category: String(getCol_(row, headers, ['Category']) || '').trim(),
      phone: String(getCol_(row, headers, ['Phone', 'Mobile']) || '').trim(),
      village: String(getCol_(row, headers, ['Village']) || '').trim(),
      basePrice: isNaN(basePriceMicro) ? 0 : fromMicroCR(basePriceMicro)
    });
  }
  return list;
}

function readTeams_(sheet) {
  var values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];

  var headers = buildHeaderMap_(values[0]);
  var list = [];

  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    var teamId = String(getCol_(row, headers, ['Team ID', 'TeamID']) || '').trim();
    var teamName = String(getCol_(row, headers, ['Team Name', 'TeamName']) || '').trim();
    if (!teamId && !teamName) continue;

    var budgetMicro = toMicroCR(getCol_(row, headers, ['Total Budget (100 CR)', 'Total Budget', 'Budget']));
    var totalBudget = (isNaN(budgetMicro) || budgetMicro <= 0) ? 100 : fromMicroCR(budgetMicro);

    var limitRaw = parseInt(getCol_(row, headers, ['Squad Limit (14)', 'Squad Limit (12)', 'Squad Limit', 'SquadLimit']), 10);
    var squadLimit = (isNaN(limitRaw) || limitRaw <= 0) ? 14 : limitRaw;

    list.push({
      teamId: teamId,
      teamName: teamName,
      totalBudget: totalBudget,
      fixedPlayer1: String(getCol_(row, headers, ['Fixed Player 1', 'Fixed1']) || '').trim(),
      fixedPlayer2: String(getCol_(row, headers, ['Fixed Player 2', 'Fixed2']) || '').trim(),
      squadLimit: squadLimit,
      teamStatus: String(getCol_(row, headers, ['Team Status', 'Status']) || 'Active').trim() || 'Active'
    });
  }
  return list;
}

function readAuctionEntries_(sheet) {
  var values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];

  var headers = buildHeaderMap_(values[0]);
  var list = [];

  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    var auctionId = String(getCol_(row, headers, ['Auction ID', 'AuctionID']) || '').trim();
    var playerId = String(getCol_(row, headers, ['Player ID', 'PlayerID']) || '').trim();
    if (!auctionId && !playerId) continue;

    var srRaw = getCol_(row, headers, ['Sr. No.', 'Sr No', 'SrNo']);
    var srNo = parseInt(srRaw, 10);
    if (isNaN(srNo)) srNo = r;

    var soldPriceMicro = toMicroCR(getCol_(row, headers, ['Sold Price', 'SoldPrice']));
    var tsRaw = getCol_(row, headers, ['Timestamp', 'Created At']);
    var timestamp = tsRaw instanceof Date ? tsRaw.toISOString() : (tsRaw ? String(tsRaw).trim() : '');

    list.push({
      auctionId: auctionId,
      srNo: srNo,
      playerId: playerId,
      playerName: String(getCol_(row, headers, ['Player Name', 'Name']) || '').trim(),
      village: String(getCol_(row, headers, ['Village']) || '').trim(),
      category: String(getCol_(row, headers, ['Category']) || '').trim(),
      soldTo: String(getCol_(row, headers, ['Sold To', 'SoldTo', 'Team']) || '').trim(),
      soldPrice: isNaN(soldPriceMicro) ? 0 : fromMicroCR(soldPriceMicro),
      auctionStatus: String(getCol_(row, headers, ['Auction Status', 'Status']) || 'Sold').trim(),
      timestamp: timestamp
    });
  }
  return list;
}

function saveAuctionEntry_(payload) {
  var playerId = String(payload.playerId || '').trim();
  var soldToInput = String(payload.soldTo || '').trim();
  var soldPriceMicro = toMicroCR(payload.soldPrice);
  var clientRequestId = String(payload.requestId || '').trim();

  if (!playerId) return { ok: false, error: 'Player ID is required.' };
  if (!soldToInput) return { ok: false, error: 'Sold To team is required.' };
  if (isNaN(soldPriceMicro) || soldPriceMicro <= 0) {
    return { ok: false, error: 'Sold Price must be a valid positive number.' };
  }

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var auctionSheet = ss.getSheetByName(SHEET_NAMES.AUCTION);
  if (!auctionSheet) return { ok: false, error: 'Missing sheet: ' + SHEET_NAMES.AUCTION };

  // 1. Validate Player from cached Player_Register
  var players = getPlayersSnapshot_(false);
  var player = null;
  for (var i = 0; i < players.length; i++) {
    if (players[i].playerId.toLowerCase() === playerId.toLowerCase()) {
      player = players[i];
      break;
    }
  }
  if (!player) {
    return { ok: false, error: 'Player "' + playerId + '" was not found in Player_Register.' };
  }

  // 2. Validate Sold Price >= Base Price
  var basePriceMicro = toMicroCR(player.basePrice);
  if (soldPriceMicro < basePriceMicro) {
    return {
      ok: false,
      error: 'Sold Price (' + fromMicroCR(soldPriceMicro) + ' CR) cannot be below Base Price (' + fromMicroCR(basePriceMicro) + ' CR).'
    };
  }

  // 3. Authoritative live read from cache/sheet for Teams + Auction_Entries
  var live = getLiveSnapshot_(false);
  var teams = live.teams;
  var team = null;
  for (var t = 0; t < teams.length; t++) {
    if (
      teams[t].teamName.toLowerCase() === soldToInput.toLowerCase() ||
      teams[t].teamId.toLowerCase() === soldToInput.toLowerCase()
    ) {
      team = teams[t];
      break;
    }
  }
  if (!team) return { ok: false, error: 'Team "' + soldToInput + '" was not found in Teams sheet.' };
  if (team.teamStatus.toLowerCase() !== 'active') {
    return { ok: false, error: 'Team "' + team.teamName + '" is not marked Active.' };
  }

  var entries = live.auctionEntries;
  var teamSpentMicro = 0;
  var teamBoughtCount = 0;
  var maxSrNo = 0;

  for (var eIdx = 0; eIdx < entries.length; eIdx++) {
    var entry = entries[eIdx];
    if (entry.srNo > maxSrNo) maxSrNo = entry.srNo;
    if ((entry.auctionStatus || 'Sold').toLowerCase() !== 'sold') continue;

    if (entry.playerId.toLowerCase() === player.playerId.toLowerCase()) {
      return {
        ok: false,
        code: 'DUPLICATE_PLAYER',
        error: player.playerId + ' – ' + player.playerName + ' is already SOLD to ' + entry.soldTo + ' for ' + entry.soldPrice + ' CR.'
      };
    }

    if (entry.soldTo.toLowerCase() === team.teamName.toLowerCase()) {
      teamBoughtCount++;
      teamSpentMicro += toMicroCR(entry.soldPrice);
    }
  }

  if (clientRequestId) {
    var props = PropertiesService.getScriptProperties();
    if (props.getProperty('REQ_' + clientRequestId)) {
      return { ok: false, code: 'DUPLICATE_REQUEST', error: 'This submission was already processed.' };
    }
  }

  // Column F holds auction slots (12 -> 2 fixed, 11 -> 3 fixed; total squad = 14)
  var squadCap = 14;
  var fixedCount = (team.squadLimit > 0 && team.squadLimit < squadCap)
    ? (squadCap - team.squadLimit)
    : ((team.fixedPlayer1 ? 1 : 0) + (team.fixedPlayer2 ? 1 : 0));

  if (fixedCount + teamBoughtCount >= squadCap) {
    return {
      ok: false,
      code: 'SQUAD_FULL',
      error: team.teamName + ' has already reached its squad limit of ' + squadCap + ' players.'
    };
  }

  // If sheet budget < 100 (e.g. 73, 71, 73.75), it is already net of fixed player deductions
  var sheetBudgetMicro = toMicroCR(team.totalBudget);
  var baseBudgetMicro = toMicroCR(100);
  var fixedCostMicro = sheetBudgetMicro < baseBudgetMicro
    ? 0
    : getFixedCostMicro_(team.teamName, team.teamId);
  var remainingBudgetMicro = sheetBudgetMicro - fixedCostMicro - teamSpentMicro;
  if (soldPriceMicro > remainingBudgetMicro) {
    return {
      ok: false,
      code: 'INSUFFICIENT_BUDGET',
      error: team.teamName + ' has only ' + fromMicroCR(remainingBudgetMicro) + ' CR remaining.'
    };
  }

  var nextSrNo = maxSrNo + 1;
  var auctionId = 'AUC-' + ('0000' + nextSrNo).slice(-4);
  var nowIso = new Date().toISOString();
  var canonicalSoldPrice = fromMicroCR(soldPriceMicro);

  var headerValues = auctionSheet.getRange(1, 1, 1, auctionSheet.getLastColumn()).getValues()[0];
  var headerMap = buildHeaderMap_(headerValues);
  var newRow = new Array(headerValues.length);
  for (var col = 0; col < newRow.length; col++) newRow[col] = '';

  setCol_(newRow, headerMap, ['Auction ID', 'AuctionID'], auctionId);
  setCol_(newRow, headerMap, ['Sr. No.', 'Sr No', 'SrNo'], nextSrNo);
  setCol_(newRow, headerMap, ['Player ID', 'PlayerID'], player.playerId);
  setCol_(newRow, headerMap, ['Player Name', 'Name'], player.playerName);
  setCol_(newRow, headerMap, ['Village'], player.village);
  setCol_(newRow, headerMap, ['Category'], player.category);
  setCol_(newRow, headerMap, ['Sold To', 'SoldTo', 'Team'], team.teamName);
  setCol_(newRow, headerMap, ['Sold Price', 'SoldPrice'], canonicalSoldPrice);
  setCol_(newRow, headerMap, ['Auction Status', 'Status'], 'Sold');
  setCol_(newRow, headerMap, ['Timestamp', 'Created At'], nowIso);

  auctionSheet.appendRow(newRow);

  var appendedRowIdx = auctionSheet.getLastRow();
  var priceColIdx = findColIdx_(headerMap, ['Sold Price', 'SoldPrice']);
  if (priceColIdx !== -1) {
    auctionSheet.getRange(appendedRowIdx, priceColIdx + 1).setNumberFormat('0.######');
  }

  if (clientRequestId) {
    PropertiesService.getScriptProperties().setProperty('REQ_' + clientRequestId, nowIso);
  }

  var savedEntry = {
    auctionId: auctionId,
    srNo: nextSrNo,
    playerId: player.playerId,
    playerName: player.playerName,
    village: player.village,
    category: player.category,
    soldTo: team.teamName,
    soldPrice: canonicalSoldPrice,
    auctionStatus: 'Sold',
    timestamp: nowIso
  };

  // Update RAM cache directly without re-reading Player_Register
  live.auctionEntries.push(savedEntry);
  live.version = Date.now();
  writeLiveCache_(live);

  return {
    ok: true,
    message: player.playerId + ' – ' + player.playerName + ' sold to ' + team.teamName + ' for ' + canonicalSoldPrice + ' CR.',
    entry: savedEntry,
    data: live,
    serverTime: nowIso
  };
}

function ensureTargetSheet_(ss) {
  var sheet = ss.getSheetByName(SHEET_NAMES.TARGETS);
  if (!sheet) sheet = ss.insertSheet(SHEET_NAMES.TARGETS);
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(['Player ID', 'Player Name', 'Category', 'Village', 'Priority', 'Max Price (CR)', 'Updated At']);
    sheet.getRange('A1:G1').setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function readTargets_(sheet) {
  var values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];

  var headers = buildHeaderMap_(values[0]);
  var list = [];
  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    var pid = String(getCol_(row, headers, ['Player ID', 'PlayerID']) || '').trim();
    if (!pid) continue;

    var maxMicro = toMicroCR(getCol_(row, headers, ['Max Price (CR)', 'Max Price', 'MaxPrice']));
    list.push({
      playerId: pid,
      playerName: String(getCol_(row, headers, ['Player Name', 'Name']) || '').trim(),
      category: String(getCol_(row, headers, ['Category']) || '').trim(),
      village: String(getCol_(row, headers, ['Village']) || '').trim(),
      priority: String(getCol_(row, headers, ['Priority']) || 'Must Have').trim(),
      maxPriceCR: isNaN(maxMicro) ? 0 : fromMicroCR(maxMicro)
    });
  }
  return list;
}

function saveTarget_(payload) {
  var playerId = String(payload.playerId || '').trim();
  if (!playerId) return { ok: false, error: 'Player ID is required for Target.' };

  var maxMicro = toMicroCR(payload.maxPriceCR);
  if (isNaN(maxMicro) || maxMicro < 0) return { ok: false, error: 'Invalid Max Price.' };

  var maxCR = fromMicroCR(maxMicro);
  var priority = String(payload.priority || 'Must Have').trim();
  var nowIso = new Date().toISOString();

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var targetSheet = ensureTargetSheet_(ss);

  var playerName = String(payload.playerName || '').trim();
  var category = String(payload.category || '').trim();
  var village = String(payload.village || '').trim();

  var players = getPlayersSnapshot_(false);
  for (var i = 0; i < players.length; i++) {
    if (players[i].playerId.toLowerCase() === playerId.toLowerCase()) {
      playerId = players[i].playerId;
      playerName = players[i].playerName;
      category = players[i].category;
      village = players[i].village;
      break;
    }
  }

  var values = targetSheet.getDataRange().getValues();
  var headers = buildHeaderMap_(values[0]);
  var pidColIdx = findColIdx_(headers, ['Player ID', 'PlayerID']);
  var existingRowNum = -1;

  if (pidColIdx !== -1) {
    for (var r = 1; r < values.length; r++) {
      if (String(values[r][pidColIdx] || '').trim().toLowerCase() === playerId.toLowerCase()) {
        existingRowNum = r + 1;
        break;
      }
    }
  }

  var rowArr = [playerId, playerName, category, village, priority, maxCR, nowIso];
  if (existingRowNum !== -1) {
    targetSheet.getRange(existingRowNum, 1, 1, 7).setValues([rowArr]);
    targetSheet.getRange(existingRowNum, 6).setNumberFormat('0.######');
  } else {
    targetSheet.appendRow(rowArr);
    targetSheet.getRange(targetSheet.getLastRow(), 6).setNumberFormat('0.######');
  }

  // Update RAM cache directly
  var live = getLiveSnapshot_(false);
  var updatedTargets = [];
  var replaced = false;
  for (var t = 0; t < live.targets.length; t++) {
    if (String(live.targets[t].playerId || '').toLowerCase() === playerId.toLowerCase()) {
      updatedTargets.push({
        playerId: playerId,
        playerName: playerName,
        category: category,
        village: village,
        priority: priority,
        maxPriceCR: maxCR
      });
      replaced = true;
    } else {
      updatedTargets.push(live.targets[t]);
    }
  }
  if (!replaced) {
    updatedTargets.push({
      playerId: playerId,
      playerName: playerName,
      category: category,
      village: village,
      priority: priority,
      maxPriceCR: maxCR
    });
  }
  live.targets = updatedTargets;
  live.version = Date.now();
  writeLiveCache_(live);

  return {
    ok: true,
    message: 'Target saved to Google Sheets.',
    data: live,
    serverTime: nowIso
  };
}

function deleteTarget_(payload) {
  var playerId = String(payload.playerId || '').trim();
  if (!playerId) return { ok: false, error: 'Player ID is required.' };

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var targetSheet = ss.getSheetByName(SHEET_NAMES.TARGETS);
  if (targetSheet && targetSheet.getLastRow() > 1) {
    var values = targetSheet.getDataRange().getValues();
    var headers = buildHeaderMap_(values[0]);
    var pidColIdx = findColIdx_(headers, ['Player ID', 'PlayerID']);
    if (pidColIdx !== -1) {
      for (var r = values.length - 1; r >= 1; r--) {
        if (String(values[r][pidColIdx] || '').trim().toLowerCase() === playerId.toLowerCase()) {
          targetSheet.deleteRow(r + 1);
        }
      }
    }
  }

  var live = getLiveSnapshot_(false);
  live.targets = live.targets.filter(function (t) {
    return String(t.playerId || '').toLowerCase() !== playerId.toLowerCase();
  });
  live.version = Date.now();
  writeLiveCache_(live);

  return {
    ok: true,
    message: 'Target removed from Google Sheets.',
    data: live,
    serverTime: new Date().toISOString()
  };
}

/**
 * ONE-TIME SAFE INITIALIZER (Run manually if tabs don't exist yet).
 */
function setupSheets() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();

  var playerSheet = ss.getSheetByName(SHEET_NAMES.PLAYERS) || ss.insertSheet(SHEET_NAMES.PLAYERS);
  if (playerSheet.getLastRow() === 0) {
    playerSheet.appendRow(['Player ID', 'Player Name', 'Category', 'Phone', 'Village', 'Base Price']);
    playerSheet.getRange('A1:F1').setFontWeight('bold');
    playerSheet.setFrozenRows(1);
  }

  var auctionSheet = ss.getSheetByName(SHEET_NAMES.AUCTION) || ss.insertSheet(SHEET_NAMES.AUCTION);
  if (auctionSheet.getLastRow() === 0) {
    auctionSheet.appendRow(['Auction ID', 'Sr. No.', 'Player ID', 'Player Name', 'Village', 'Category', 'Sold To', 'Sold Price', 'Auction Status', 'Timestamp']);
    auctionSheet.getRange('A1:J1').setFontWeight('bold');
    auctionSheet.setFrozenRows(1);
  }

  var teamSheet = ss.getSheetByName(SHEET_NAMES.TEAMS) || ss.insertSheet(SHEET_NAMES.TEAMS);
  if (teamSheet.getLastRow() === 0) {
    teamSheet.appendRow(['Team ID', 'Team Name', 'Total Budget (100 CR)', 'Fixed Player 1', 'Fixed Player 2', 'Squad Limit (14)', 'Team Status']);
    teamSheet.getRange('A1:G1').setFontWeight('bold');
    teamSheet.setFrozenRows(1);

    var defaultTeams = [
      ['1', 'JS Power', 100, 'Akshay (Captain)', 'Vishwa (Vice Captain)', 12, 'Active'],
      ['T02', 'Team 02', 100, 'Fixed Player 1', 'Fixed Player 2', 14, 'Active'],
      ['T03', 'Team 03', 100, 'Fixed Player 1', 'Fixed Player 2', 14, 'Active'],
      ['T04', 'Team 04', 100, 'Fixed Player 1', 'Fixed Player 2', 14, 'Active'],
      ['T05', 'Team 05', 100, 'Fixed Player 1', 'Fixed Player 2', 14, 'Active'],
      ['T06', 'Team 06', 100, 'Fixed Player 1', 'Fixed Player 2', 14, 'Active'],
      ['T07', 'Team 07', 100, 'Fixed Player 1', 'Fixed Player 2', 14, 'Active'],
      ['T08', 'Team 08', 100, 'Fixed Player 1', 'Fixed Player 2', 14, 'Active'],
      ['T09', 'Team 09', 100, 'Fixed Player 1', 'Fixed Player 2', 14, 'Active'],
      ['T10', 'Team 10', 100, 'Fixed Player 1', 'Fixed Player 2', 14, 'Active'],
      ['T11', 'Team 11', 100, 'Fixed Player 1', 'Fixed Player 2', 14, 'Active'],
      ['T12', 'Team 12', 100, 'Fixed Player 1', 'Fixed Player 2', 14, 'Active']
    ];
    teamSheet.getRange(2, 1, defaultTeams.length, 7).setValues(defaultTeams);
  }

  ensureTargetSheet_(ss);
}
