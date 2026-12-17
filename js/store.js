/**
 * Central State Store, Optimistic UI Queue & Fast Delta Sync
 * - 14-player squad rule (2 Fixed + 12 Auction Bought = 14 Total, 100 CR Budget)
 * - Fixed player deductions from config (JS COMPANY: Akshay 15 CR + Vishwa 11 CR = 26 CR => 74 CR Purse)
 * - 0ms Optimistic UI updates for Bids & Targets with background Google Sheets sync
 */
(function (global) {
  'use strict';

  var LOCAL_DATA_KEY = 'spl7_solo_data_v1';
  var TARGET_PLAN_KEY = 'spl7_target_plan_v1';

  var listeners = [];
  var pollTimer = null;
  var activeFetch = false;
  var lastRawSignature = '';
  var sheetHadTargets = false;
  var liveEndpointSupported = true;

  // In-flight optimistic queues so background polls never overwrite pending saves
  var pendingEntries = {}; // { [playerIdLower]: entryObj }
  var pendingTargets = {}; // { [playerIdLower]: { type: 'save'|'delete', entry } }

  var state = {
    mode: 'solo', // 'solo' | 'sheets'
    status: 'idle', // 'solo' | 'loading' | 'connected' | 'syncing' | 'error'
    errorMessage: '',
    lastSyncedAt: null,
    hasLoadedOnce: false,
    needsRender: true,
    pendingWrites: 0,
    targets: loadTargetPlan(),
    raw: {
      players: [],
      teams: [],
      auctionEntries: []
    },
    derived: {
      players: [],
      teams: [],
      teamsById: {},
      teamsByName: {},
      focusTeam: null,
      strategy: null,
      recentEntries: [],
      categories: [],
      villages: [],
      stats: {
        totalPlayers: 0,
        soldCount: 0,
        unsoldCount: 0,
        targetCount: 0,
        totalLeagueSpent: 0,
        totalLeagueBudget: 0,
        activeTeamCount: 0,
        totalSlots: 0,
        filledSlots: 0
      }
    }
  };

  function defaultLocalTeams() {
    var cfg = global.SPL_CONFIG || {};
    var limit = cfg.DEFAULT_SQUAD_LIMIT || 14;
    var budget = cfg.DEFAULT_BUDGET_CR || 100;
    var focusName = cfg.FOCUS_TEAM_NAME || 'JS Power';

    var teams = [{
      teamId: 'T01',
      teamName: focusName,
      totalBudget: budget,
      fixedPlayer1: 'Akshay (Captain)',
      fixedPlayer2: 'Vishwa (Vice Captain)',
      squadLimit: limit,
      teamStatus: 'Active'
    }];

    for (var i = 2; i <= 12; i++) {
      var code = i < 10 ? 'T0' + i : 'T' + i;
      teams.push({
        teamId: code,
        teamName: 'Team ' + (i < 10 ? '0' + i : i),
        totalBudget: budget,
        fixedPlayer1: 'Fixed Player 1',
        fixedPlayer2: 'Fixed Player 2',
        squadLimit: limit,
        teamStatus: 'Active'
      });
    }
    return teams;
  }

  function loadLocalRawData() {
    var targetLimit = (global.SPL_CONFIG && global.SPL_CONFIG.DEFAULT_SQUAD_LIMIT) || 14;
    try {
      var raw = global.localStorage.getItem(LOCAL_DATA_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        var teams = Array.isArray(parsed.teams) && parsed.teams.length > 0 ? parsed.teams : defaultLocalTeams();
        var upgraded = false;
        teams = teams.map(function (t) {
          if (!t.squadLimit || Number(t.squadLimit) === 12) {
            upgraded = true;
            return Object.assign({}, t, { squadLimit: targetLimit });
          }
          return t;
        });
        var result = {
          players: Array.isArray(parsed.players) ? parsed.players : [],
          teams: teams,
          auctionEntries: Array.isArray(parsed.auctionEntries) ? parsed.auctionEntries : []
        };
        if (upgraded) {
          global.localStorage.setItem(LOCAL_DATA_KEY, JSON.stringify(result));
        }
        return result;
      }
    } catch (e) {
      // Ignore
    }
    return {
      players: [],
      teams: defaultLocalTeams(),
      auctionEntries: []
    };
  }

  function persistLocalRawData() {
    try {
      global.localStorage.setItem(LOCAL_DATA_KEY, JSON.stringify(state.raw));
    } catch (e) {
      console.error('Failed to persist local data:', e);
    }
  }

  function loadTargetPlan() {
    try {
      var raw = global.localStorage.getItem(TARGET_PLAN_KEY);
      if (raw) {
        var obj = JSON.parse(raw);
        return (obj && typeof obj === 'object') ? obj : {};
      }
    } catch (e) {
      // Ignore
    }
    return {};
  }

  function persistTargetPlan() {
    try {
      global.localStorage.setItem(TARGET_PLAN_KEY, JSON.stringify(state.targets));
    } catch (e) {
      console.error('Failed to persist target plan:', e);
    }
  }

  function subscribe(fn) {
    listeners.push(fn);
    return function unsubscribe() {
      listeners = listeners.filter(function (l) { return l !== fn; });
    };
  }

  function notify() {
    for (var i = 0; i < listeners.length; i++) {
      try {
        listeners[i](state);
      } catch (err) {
        console.error('Store subscriber error:', err);
      }
    }
  }

  function getFixedCostsConfig(teamName, teamId) {
    var cfg = global.SPL_CONFIG || {};
    var map = cfg.FIXED_COSTS_BY_TEAM || {};
    var nameKey = String(teamName || '').trim().toLowerCase();
    var idKey = String(teamId || '').trim().toLowerCase();
    var keys = Object.keys(map);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i].trim().toLowerCase();
      if (k === nameKey || (idKey && k === idKey)) {
        return Array.isArray(map[keys[i]]) ? map[keys[i]] : [];
      }
    }
    return [];
  }

  function getEffectiveTargets() {
    var merged = Object.assign({}, state.targets);
    var keys = Object.keys(pendingTargets);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      var op = pendingTargets[k];
      if (op.type === 'delete') {
        delete merged[k];
      } else if (op.type === 'save' && op.entry) {
        merged[k] = op.entry;
      }
    }
    return merged;
  }

  function getEffectiveEntries(rawEntries) {
    var list = (rawEntries || []).slice();
    var existingByPid = {};
    for (var i = 0; i < list.length; i++) {
      var pid = String(list[i].playerId || '').trim().toLowerCase();
      if (pid) existingByPid[pid] = true;
    }
    var pKeys = Object.keys(pendingEntries);
    for (var j = 0; j < pKeys.length; j++) {
      var pk = pKeys[j];
      if (!existingByPid[pk]) {
        list.push(pendingEntries[pk]);
      }
    }
    return list;
  }

  function computeDerived(raw) {
    var C = global.SPL.Currency;
    var cfg = global.SPL_CONFIG || {};
    var playersRaw = Array.isArray(raw.players) ? raw.players : [];
    var teamsRaw = Array.isArray(raw.teams) ? raw.teams : [];
    var entriesRaw = getEffectiveEntries(raw.auctionEntries);
    var effectiveTargets = getEffectiveTargets();

    var soldEntries = entriesRaw.filter(function (e) {
      return String(e.auctionStatus || 'Sold').trim().toLowerCase() === 'sold';
    });

    var soldByPlayerId = {};
    for (var i = 0; i < soldEntries.length; i++) {
      var entry = soldEntries[i];
      var pidKey = String(entry.playerId || '').trim().toLowerCase();
      if (pidKey && !soldByPlayerId[pidKey]) {
        soldByPlayerId[pidKey] = entry;
      }
    }

    var categorySet = {};
    var villageSet = {};
    var enrichedPlayers = playersRaw.map(function (p) {
      var pidKey = String(p.playerId || '').trim().toLowerCase();
      var sale = soldByPlayerId[pidKey] || null;
      var category = (p.category || 'Uncategorized').trim();
      var village = (p.village || '—').trim();
      var target = effectiveTargets[pidKey] || null;

      if (category) categorySet[category] = true;
      if (village && village !== '—') villageSet[village] = true;

      return {
        playerId: p.playerId,
        playerName: p.playerName,
        category: category,
        phone: p.phone || '',
        village: village,
        basePrice: Number(p.basePrice) || 0,
        isSold: Boolean(sale),
        auctionStatus: sale ? 'Sold' : 'Available',
        soldTo: sale ? sale.soldTo : '',
        soldPrice: sale ? (Number(sale.soldPrice) || 0) : null,
        auctionId: sale ? sale.auctionId : '',
        timestamp: sale ? sale.timestamp : '',
        target: target
      };
    });

    var entriesByTeam = {};
    for (var j = 0; j < soldEntries.length; j++) {
      var se = soldEntries[j];
      var tKey = String(se.soldTo || '').trim().toLowerCase();
      if (!entriesByTeam[tKey]) entriesByTeam[tKey] = [];
      entriesByTeam[tKey].push(se);
    }

    var teamsById = {};
    var teamsByName = {};
    var totalLeagueSpentMicro = 0;
    var totalLeagueBudgetMicro = 0;
    var activeTeamCount = 0;
    var totalSlots = 0;
    var filledSlots = 0;

    var playerLookup = {};
    for (var pIdx = 0; pIdx < enrichedPlayers.length; pIdx++) {
      var ep = enrichedPlayers[pIdx];
      playerLookup[String(ep.playerId).toLowerCase()] = ep;
    }

    var enrichedTeams = teamsRaw.map(function (t) {
      var tName = (t.teamName || '').trim();
      var tKey = tName.toLowerCase();
      var baseBudget = cfg.DEFAULT_BUDGET_CR || 100;
      var sheetBudget = Number(t.totalBudget) > 0 ? Number(t.totalBudget) : baseBudget;
      var squadLimit = cfg.DEFAULT_SQUAD_LIMIT || 14;
      var parsedLimit = parseInt(t.squadLimit, 10);
      var isActive = String(t.teamStatus || 'Active').trim().toLowerCase() === 'active';

      var fixedCosts = getFixedCostsConfig(tName, t.teamId);
      var fixedPlayers = [];
      if (t.fixedPlayer1 && String(t.fixedPlayer1).trim()) {
        fixedPlayers.push({
          name: String(t.fixedPlayer1).trim(),
          slot: 'Fixed Player 1',
          costCR: Number(fixedCosts[0]) || 0
        });
      }
      if (t.fixedPlayer2 && String(t.fixedPlayer2).trim()) {
        fixedPlayers.push({
          name: String(t.fixedPlayer2).trim(),
          slot: 'Fixed Player 2',
          costCR: Number(fixedCosts[1]) || 0
        });
      }

      // Column F in sheet holds remaining auction slots to buy (12 -> 2 fixed, 11 -> 3 fixed; total squad = 14)
      var auctionSlotsTotal;
      var fixedCount;
      if (parsedLimit > 0 && parsedLimit < squadLimit) {
        auctionSlotsTotal = parsedLimit;
        fixedCount = squadLimit - parsedLimit;
      } else {
        fixedCount = fixedPlayers.length;
        auctionSlotsTotal = Math.max(0, squadLimit - fixedCount);
      }

      // If sheet budget < 100 (e.g. 73, 71, 73.75), it represents post-fixed auction purse out of 100 CR
      var totalBudget = (sheetBudget < baseBudget) ? baseBudget : sheetBudget;
      var totalBudgetMicro = C.toMicro(totalBudget);
      var sheetBudgetMicro = C.toMicro(sheetBudget);
      var fixedCostMicro = 0;
      var budgetHistory = [];

      if (sheetBudgetMicro < totalBudgetMicro) {
        fixedCostMicro = totalBudgetMicro - sheetBudgetMicro;
        budgetHistory.push({
          stepLabel: 'Fixed',
          isFixed: true,
          playerId: 'FIXED',
          playerName: fixedCount + ' Fixed Players',
          category: 'Fixed Squad',
          price: C.fromMicro(fixedCostMicro),
          spentAfter: C.fromMicro(fixedCostMicro),
          remainingAfter: C.fromMicro(totalBudgetMicro - fixedCostMicro)
        });
      } else {
        for (var fIdx = 0; fIdx < fixedPlayers.length; fIdx++) {
          var fp = fixedPlayers[fIdx];
          var fpMicro = C.toMicro(fp.costCR);
          if (fpMicro > 0) {
            fixedCostMicro += fpMicro;
            budgetHistory.push({
              stepLabel: 'Fix ' + (fIdx + 1),
              isFixed: true,
              playerId: 'FIXED',
              playerName: fp.name,
              category: 'Fixed Player',
              price: C.fromMicro(fpMicro),
              spentAfter: C.fromMicro(fixedCostMicro),
              remainingAfter: C.fromMicro(totalBudgetMicro - fixedCostMicro)
            });
          }
        }
      }

      var teamSales = (entriesByTeam[tKey] || []).slice().sort(function (a, b) {
        return (a.srNo || 0) - (b.srNo || 0);
      });

      var auctionSpentMicro = 0;
      var categoryCounts = {};

      var boughtPlayers = teamSales.map(function (s, idx) {
        var priceMicro = C.toMicro(s.soldPrice);
        auctionSpentMicro += priceMicro;
        var cat = (s.category || 'Uncategorized').trim();
        categoryCounts[cat] = (categoryCounts[cat] || 0) + 1;

        var regPlayer = playerLookup[String(s.playerId || '').toLowerCase()];
        var basePrice = regPlayer ? regPlayer.basePrice : 0;

        var cumulativeSpentMicro = fixedCostMicro + auctionSpentMicro;
        var remMicro = totalBudgetMicro - cumulativeSpentMicro;
        budgetHistory.push({
          stepLabel: String(idx + 1),
          isFixed: false,
          srNo: s.srNo,
          auctionId: s.auctionId,
          playerId: s.playerId,
          playerName: s.playerName,
          village: s.village,
          category: cat,
          price: C.fromMicro(priceMicro),
          spentAfter: C.fromMicro(cumulativeSpentMicro),
          remainingAfter: C.fromMicro(remMicro),
          timestamp: s.timestamp
        });

        return {
          auctionId: s.auctionId,
          srNo: s.srNo,
          playerId: s.playerId,
          playerName: s.playerName,
          village: s.village,
          category: cat,
          basePrice: basePrice,
          soldPrice: C.fromMicro(priceMicro),
          timestamp: s.timestamp
        };
      });

      var totalSpentMicro = fixedCostMicro + auctionSpentMicro;
      var boughtCount = boughtPlayers.length;
      var totalSquad = fixedCount + boughtCount;
      var remainingSlots = Math.max(0, squadLimit - totalSquad);
      var remBudgetMicro = totalBudgetMicro - totalSpentMicro;
      var spent = C.fromMicro(totalSpentMicro);
      var remainingBudget = C.fromMicro(remBudgetMicro);
      var avgPerSlotCR = remainingSlots > 0
        ? C.fromMicro(Math.floor(Math.max(0, remBudgetMicro) / remainingSlots))
        : 0;
      var budgetPercentUsed = totalBudgetMicro > 0
        ? Math.min(100, Math.round((totalSpentMicro / totalBudgetMicro) * 10000) / 100)
        : 0;

      if (isActive) {
        activeTeamCount++;
        totalLeagueSpentMicro += totalSpentMicro;
        totalLeagueBudgetMicro += totalBudgetMicro;
        totalSlots += squadLimit;
        filledSlots += totalSquad;
      }

      var teamObj = {
        teamId: t.teamId,
        teamName: tName,
        teamStatus: t.teamStatus || 'Active',
        isActive: isActive,
        totalBudget: totalBudget,
        fixedPlayers: fixedPlayers,
        fixedCount: fixedCount,
        fixedCostCR: C.fromMicro(fixedCostMicro),
        auctionSpentCR: C.fromMicro(auctionSpentMicro),
        boughtPlayers: boughtPlayers,
        boughtCount: boughtCount,
        totalSquad: totalSquad,
        squadLimit: squadLimit,
        auctionSlotsTotal: auctionSlotsTotal,
        remainingSlots: remainingSlots,
        spent: spent,
        remainingBudget: remainingBudget,
        avgPerSlotCR: avgPerSlotCR,
        budgetPercentUsed: budgetPercentUsed,
        categoryCounts: categoryCounts,
        budgetHistory: budgetHistory
      };

      teamsById[t.teamId] = teamObj;
      teamsByName[tKey] = teamObj;
      return teamObj;
    });

    var focusKey = String(cfg.FOCUS_TEAM_NAME || 'JS Power').trim().toLowerCase();
    var focusTeam = teamsByName[focusKey] || enrichedTeams[0] || null;

    var strategy = { avgPerSlotCR: 0 };
    if (focusTeam && focusTeam.remainingSlots > 0) {
      var remMicro = C.toMicro(focusTeam.remainingBudget);
      strategy.avgPerSlotCR = C.fromMicro(Math.floor(remMicro / focusTeam.remainingSlots));
    }

    var recentEntries = soldEntries.slice().sort(function (a, b) {
      if ((b.srNo || 0) !== (a.srNo || 0)) return (b.srNo || 0) - (a.srNo || 0);
      return String(b.timestamp || '').localeCompare(String(a.timestamp || ''));
    });

    var soldCount = enrichedPlayers.filter(function (p) { return p.isSold; }).length;
    var unsoldCount = enrichedPlayers.length - soldCount;

    return {
      players: enrichedPlayers,
      teams: enrichedTeams,
      teamsById: teamsById,
      teamsByName: teamsByName,
      focusTeam: focusTeam,
      strategy: strategy,
      recentEntries: recentEntries,
      categories: Object.keys(categorySet).sort(),
      villages: Object.keys(villageSet).sort(),
      stats: {
        totalPlayers: enrichedPlayers.length,
        soldCount: soldCount,
        unsoldCount: unsoldCount,
        targetCount: Object.keys(effectiveTargets).length,
        totalLeagueSpent: C.fromMicro(totalLeagueSpentMicro),
        totalLeagueBudget: C.fromMicro(totalLeagueBudgetMicro),
        activeTeamCount: activeTeamCount,
        totalSlots: totalSlots,
        filledSlots: filledSlots
      }
    };
  }

  function recomputeAndNotify(needsRender) {
    state.derived = computeDerived(state.raw);
    state.needsRender = needsRender !== false;
    notify();
  }

  function syncTargetsFromServer(serverTargets) {
    if (!Array.isArray(serverTargets)) return;
    if (serverTargets.length > 0) {
      sheetHadTargets = true;
      var synced = {};
      for (var i = 0; i < serverTargets.length; i++) {
        var t = serverTargets[i];
        var pid = String(t.playerId || '').trim();
        if (!pid) continue;
        synced[pid.toLowerCase()] = {
          playerId: pid,
          playerName: t.playerName || pid,
          village: t.village || '—',
          category: t.category || '—',
          maxPriceCR: Number(t.maxPriceCR) || 0,
          priority: t.priority || 'Must Have'
        };
      }
      state.targets = synced;
      persistTargetPlan();
    } else if (sheetHadTargets) {
      sheetHadTargets = false;
      state.targets = {};
      persistTargetPlan();
    }
  }

  function applySnapshot(rawData, serverTime) {
    var playersList = Array.isArray(rawData.players) ? rawData.players : state.raw.players;
    var normalized = {
      players: playersList,
      teams: rawData.teams || [],
      auctionEntries: rawData.auctionEntries || [],
      targets: Array.isArray(rawData.targets) ? rawData.targets : null
    };
    var sig = JSON.stringify({
      playersLen: normalized.players.length,
      teams: normalized.teams,
      auctionEntries: normalized.auctionEntries,
      targets: normalized.targets
    });
    var changed = !state.hasLoadedOnce || sig !== lastRawSignature;

    state.mode = 'sheets';
    state.hasLoadedOnce = true;
    state.status = 'connected';
    state.errorMessage = '';
    state.lastSyncedAt = serverTime || new Date().toISOString();

    if (changed) {
      lastRawSignature = sig;
      state.raw = {
        players: normalized.players,
        teams: normalized.teams,
        auctionEntries: normalized.auctionEntries
      };
      syncTargetsFromServer(normalized.targets);
      state.derived = computeDerived(state.raw);
      state.needsRender = true;
    } else {
      state.needsRender = false;
    }
    notify();
  }

  function refresh(opts) {
    opts = opts || {};
    var Api = global.SPL.Api;

    if (Api.isSoloMode()) {
      state.mode = 'solo';
      state.raw = loadLocalRawData();
      state.derived = computeDerived(state.raw);
      state.hasLoadedOnce = true;
      state.needsRender = true;
      state.status = 'solo';
      state.errorMessage = '';
      state.lastSyncedAt = new Date().toISOString();
      notify();
      return Promise.resolve(state);
    }

    if (activeFetch && !opts.force) {
      return Promise.resolve(null);
    }

    state.mode = 'sheets';
    activeFetch = true;
    if (!opts.silent) {
      state.status = state.hasLoadedOnce ? 'syncing' : 'loading';
      state.needsRender = !state.hasLoadedOnce;
      notify();
    }

    var useLiveDelta = opts.silent && state.hasLoadedOnce && liveEndpointSupported;
    var reqPromise = useLiveDelta
      ? Api.getLiveData().catch(function (err) {
          if (err && String(err.message || '').indexOf('Unknown action') !== -1) {
            liveEndpointSupported = false;
            return Api.getAllData(false);
          }
          throw err;
        })
      : Api.getAllData(Boolean(opts.force));

    return reqPromise
      .then(function (res) {
        applySnapshot(res.data, res.serverTime);
        return state;
      })
      .catch(function (err) {
        state.status = 'error';
        state.errorMessage = err && err.message ? err.message : 'Connection failed.';
        state.needsRender = !state.hasLoadedOnce;
        notify();
        if (opts.rethrow) throw err;
        return null;
      })
      .finally(function () {
        activeFetch = false;
      });
  }

  /**
   * Optimistic 0ms Auction Save + Non-Blocking Background Google Sheets Sync
   */
  function submitAuctionEntry(payload, callbacks) {
    callbacks = callbacks || {};
    var C = global.SPL.Currency;
    var Api = global.SPL.Api;

    if (Api.isSoloMode()) {
      try {
        var localRes = saveLocalAuctionEntry(payload);
        if (callbacks.onOptimistic) callbacks.onOptimistic(localRes);
        if (callbacks.onSynced) callbacks.onSynced(localRes);
        return Promise.resolve(localRes);
      } catch (err) {
        if (callbacks.onRollback) callbacks.onRollback(err);
        return Promise.reject(err);
      }
    }

    var pid = String(payload.playerId || '').trim();
    var pidKey = pid.toLowerCase();
    var regPlayer = state.derived.players.filter(function (p) {
      return p.playerId.toLowerCase() === pidKey;
    })[0];
    if (!regPlayer) {
      var notFoundErr = new Error('Player "' + pid + '" not found.');
      if (callbacks.onRollback) callbacks.onRollback(notFoundErr);
      return Promise.reject(notFoundErr);
    }

    var maxSr = 0;
    var allEntries = getEffectiveEntries(state.raw.auctionEntries);
    for (var i = 0; i < allEntries.length; i++) {
      if ((allEntries[i].srNo || 0) > maxSr) maxSr = allEntries[i].srNo;
    }

    var optimisticEntry = {
      auctionId: 'SYNCING',
      srNo: maxSr + 1,
      playerId: regPlayer.playerId,
      playerName: regPlayer.playerName,
      village: regPlayer.village,
      category: regPlayer.category,
      soldTo: payload.soldTo,
      soldPrice: C.fromMicro(C.toMicro(payload.soldPrice)),
      auctionStatus: 'Sold',
      timestamp: new Date().toISOString()
    };

    // 1. Instant 0ms Optimistic UI Update
    pendingEntries[pidKey] = optimisticEntry;
    state.pendingWrites++;
    recomputeAndNotify(true);

    if (callbacks.onOptimistic) {
      callbacks.onOptimistic({
        ok: true,
        message: regPlayer.playerId + ' – ' + regPlayer.playerName + ' saved to ' + payload.soldTo + '!'
      });
    }

    // 2. Background Google Sheets Write
    return Api.saveAuctionEntry(payload)
      .then(function (res) {
        delete pendingEntries[pidKey];
        state.pendingWrites = Math.max(0, state.pendingWrites - 1);
        if (res && res.data) {
          applySnapshot(res.data, res.serverTime);
        } else {
          recomputeAndNotify(true);
        }
        if (callbacks.onSynced) callbacks.onSynced(res);
        return res;
      })
      .catch(function (err) {
        delete pendingEntries[pidKey];
        state.pendingWrites = Math.max(0, state.pendingWrites - 1);
        recomputeAndNotify(true);
        refresh({ silent: true });
        if (callbacks.onRollback) callbacks.onRollback(err);
        return null;
      });
  }

  /**
   * Optimistic 0ms Target Save + Non-Blocking Background Google Sheets Sync
   */
  function setTargetPlayer(targetObj) {
    var C = global.SPL.Currency;
    var Api = global.SPL.Api;
    var pid = String(targetObj.playerId || '').trim();
    if (!pid) return Promise.resolve();
    var key = pid.toLowerCase();
    var maxCR = C.fromMicro(C.toMicro(targetObj.maxPriceCR));
    if (isNaN(maxCR) || maxCR < 0) maxCR = 0;

    var entry = {
      playerId: pid,
      playerName: targetObj.playerName || pid,
      village: targetObj.village || '—',
      category: targetObj.category || '—',
      maxPriceCR: maxCR,
      priority: targetObj.priority || 'Must Have'
    };

    state.targets[key] = entry;
    persistTargetPlan();

    if (Api.isSoloMode()) {
      recomputeAndNotify(true);
      return Promise.resolve({ ok: true, localOnly: true });
    }

    pendingTargets[key] = { type: 'save', entry: entry };
    state.pendingWrites++;
    recomputeAndNotify(true);

    return Api.saveTarget(entry)
      .then(function (res) {
        delete pendingTargets[key];
        state.pendingWrites = Math.max(0, state.pendingWrites - 1);
        if (res && res.data) applySnapshot(res.data, res.serverTime);
        else recomputeAndNotify(false);
        return res;
      })
      .catch(function (err) {
        delete pendingTargets[key];
        state.pendingWrites = Math.max(0, state.pendingWrites - 1);
        recomputeAndNotify(false);
        throw err;
      });
  }

  function removeTargetPlayer(playerId) {
    var Api = global.SPL.Api;
    var key = String(playerId || '').trim().toLowerCase();
    if (state.targets[key]) {
      delete state.targets[key];
      persistTargetPlan();
    }

    if (Api.isSoloMode()) {
      recomputeAndNotify(true);
      return Promise.resolve({ ok: true, localOnly: true });
    }

    pendingTargets[key] = { type: 'delete', entry: null };
    state.pendingWrites++;
    recomputeAndNotify(true);

    return Api.deleteTarget(playerId)
      .then(function (res) {
        delete pendingTargets[key];
        state.pendingWrites = Math.max(0, state.pendingWrites - 1);
        if (res && res.data) applySnapshot(res.data, res.serverTime);
        else recomputeAndNotify(false);
        return res;
      })
      .catch(function (err) {
        delete pendingTargets[key];
        state.pendingWrites = Math.max(0, state.pendingWrites - 1);
        recomputeAndNotify(false);
        throw err;
      });
  }

  function parseCsvRows(csvText) {
    var rows = [];
    var row = [];
    var field = '';
    var inQuotes = false;
    var text = String(csvText || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');

    for (var i = 0; i < text.length; i++) {
      var ch = text.charAt(i);
      if (inQuotes) {
        if (ch === '"') {
          if (text.charAt(i + 1) === '"') {
            field += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          field += ch;
        }
      } else {
        if (ch === '"') inQuotes = true;
        else if (ch === ',') { row.push(field.trim()); field = ''; }
        else if (ch === '\n') {
          row.push(field.trim());
          if (row.some(function (c) { return c !== ''; })) rows.push(row);
          row = [];
          field = '';
        } else {
          field += ch;
        }
      }
    }
    row.push(field.trim());
    if (row.some(function (c) { return c !== ''; })) rows.push(row);
    return rows;
  }

  function importPlayersCsv(csvText) {
    var C = global.SPL.Currency;
    var rows = parseCsvRows(csvText);
    if (rows.length < 2) throw new Error('CSV file must have a header row and at least one player row.');

    var headers = rows[0].map(function (h) { return h.trim().toLowerCase(); });
    function findIdx(candidates) {
      for (var i = 0; i < candidates.length; i++) {
        var idx = headers.indexOf(candidates[i].toLowerCase());
        if (idx !== -1) return idx;
      }
      return -1;
    }

    var idxId = findIdx(['Player ID', 'PlayerID', 'ID']);
    var idxName = findIdx(['Player Name', 'Name']);
    var idxCat = findIdx(['Category', 'Role']);
    var idxPhone = findIdx(['Phone', 'Mobile']);
    var idxVil = findIdx(['Village', 'Gaam']);
    var idxBase = findIdx(['Base Price', 'BasePrice', 'Base']);

    if (idxId === -1 || idxName === -1) {
      throw new Error('CSV must include "Player ID" and "Player Name" columns.');
    }

    var imported = [];
    for (var r = 1; r < rows.length; r++) {
      var cols = rows[r];
      var pid = String(cols[idxId] || '').trim();
      var pname = String(cols[idxName] || '').trim();
      if (!pid && !pname) continue;
      if (!pid) pid = 'P' + ('000' + r).slice(-3);

      var rawBase = idxBase !== -1 ? cols[idxBase] : '0';
      var baseMicro = C.toMicro(rawBase);
      imported.push({
        playerId: pid,
        playerName: pname,
        category: idxCat !== -1 ? (cols[idxCat] || 'All-Rounder') : 'All-Rounder',
        phone: idxPhone !== -1 ? (cols[idxPhone] || '') : '',
        village: idxVil !== -1 ? (cols[idxVil] || '') : '',
        basePrice: isNaN(baseMicro) ? 0 : C.fromMicro(baseMicro)
      });
    }

    if (imported.length === 0) throw new Error('No valid player rows found in CSV.');
    state.raw.players = imported;
    persistLocalRawData();
    recomputeAndNotify(true);
    return imported.length;
  }

  function addLocalPlayer(playerObj) {
    var C = global.SPL.Currency;
    var pid = String(playerObj.playerId || '').trim();
    var pname = String(playerObj.playerName || '').trim();
    if (!pid || !pname) throw new Error('Player ID and Player Name are required.');

    var exists = state.raw.players.some(function (p) {
      return p.playerId.toLowerCase() === pid.toLowerCase();
    });
    if (exists) throw new Error('Player ID "' + pid + '" already exists.');

    var baseMicro = C.toMicro(playerObj.basePrice);
    state.raw.players.push({
      playerId: pid,
      playerName: pname,
      category: String(playerObj.category || 'All-Rounder').trim(),
      phone: String(playerObj.phone || '').trim(),
      village: String(playerObj.village || '').trim(),
      basePrice: isNaN(baseMicro) ? 0 : C.fromMicro(baseMicro)
    });
    persistLocalRawData();
    recomputeAndNotify(true);
  }

  function saveLocalAuctionEntry(payload) {
    var C = global.SPL.Currency;
    var playerId = String(payload.playerId || '').trim();
    var soldToInput = String(payload.soldTo || '').trim();
    var soldPriceMicro = C.toMicro(payload.soldPrice);

    var player = state.derived.players.filter(function (p) {
      return p.playerId.toLowerCase() === playerId.toLowerCase();
    })[0];
    if (!player) throw new Error('Player not found.');
    if (player.isSold) throw new Error(player.playerId + ' is already sold to ' + player.soldTo + '.');

    var team = state.derived.teamsByName[soldToInput.toLowerCase()];
    if (!team) throw new Error('Team "' + soldToInput + '" not found.');
    if (team.remainingSlots <= 0) throw new Error(team.teamName + ' has already reached ' + team.squadLimit + ' players.');
    if (isNaN(soldPriceMicro) || soldPriceMicro <= 0) throw new Error('Enter a valid Sold Price.');
    if (soldPriceMicro < C.toMicro(player.basePrice)) {
      throw new Error('Sold Price cannot be below Base Price (' + C.formatCR(player.basePrice) + ').');
    }
    if (soldPriceMicro > C.toMicro(team.remainingBudget)) {
      throw new Error(team.teamName + ' only has ' + C.formatCR(team.remainingBudget) + ' remaining.');
    }

    var maxSr = 0;
    state.raw.auctionEntries.forEach(function (e) {
      if ((e.srNo || 0) > maxSr) maxSr = e.srNo;
    });
    var nextSr = maxSr + 1;
    var newEntry = {
      auctionId: 'AUC-' + ('0000' + nextSr).slice(-4),
      srNo: nextSr,
      playerId: player.playerId,
      playerName: player.playerName,
      village: player.village,
      category: player.category,
      soldTo: team.teamName,
      soldPrice: C.fromMicro(soldPriceMicro),
      auctionStatus: 'Sold',
      timestamp: new Date().toISOString()
    };

    state.raw.auctionEntries.push(newEntry);
    persistLocalRawData();
    recomputeAndNotify(true);
    return {
      ok: true,
      message: player.playerId + ' – ' + player.playerName + ' saved to ' + team.teamName + ' for ' + C.formatDual(newEntry.soldPrice),
      entry: newEntry
    };
  }

  function removeLocalAuctionEntry(auctionId) {
    if (state.mode !== 'solo') return;
    state.raw.auctionEntries = state.raw.auctionEntries.filter(function (e) {
      return e.auctionId !== auctionId;
    });
    persistLocalRawData();
    recomputeAndNotify(true);
  }

  function startPolling() {
    stopPolling();
    if (global.SPL.Api.isSoloMode()) return;
    var interval = global.SPL.Api.getPollIntervalMs();
    pollTimer = setInterval(function () {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (global.SPL.Api.isSoloMode()) return;
      refresh({ silent: true });
    }, interval);
  }

  function stopPolling() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && !global.SPL.Api.isSoloMode()) {
        refresh({ silent: true });
      }
    });
  }

  global.SPL = global.SPL || {};
  global.SPL.Store = {
    getState: function () { return state; },
    subscribe: subscribe,
    refresh: refresh,
    startPolling: startPolling,
    stopPolling: stopPolling,
    submitAuctionEntry: submitAuctionEntry,
    setTargetPlayer: setTargetPlayer,
    removeTargetPlayer: removeTargetPlayer,
    importPlayersCsv: importPlayersCsv,
    addLocalPlayer: addLocalPlayer,
    removeLocalAuctionEntry: removeLocalAuctionEntry
  };
})(window);
