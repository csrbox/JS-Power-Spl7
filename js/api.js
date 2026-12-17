/**
 * Google Apps Script Web App API Client + Solo Local Mode Bridge
 */
(function (global) {
  'use strict';

  var STORAGE_URL_KEY = 'spl7_apps_script_url_override';
  var STORAGE_POLL_KEY = 'spl7_poll_interval_override';

  function getApiUrl() {
    try {
      var override = global.localStorage.getItem(STORAGE_URL_KEY);
      if (override !== null && override.trim()) return override.trim();
    } catch (e) {
      // Ignore storage access restrictions
    }
    var cfg = global.SPL_CONFIG || {};
    return (cfg.APPS_SCRIPT_URL || '').trim();
  }

  function setApiUrlOverride(url) {
    try {
      var cleaned = (url || '').trim();
      if (cleaned) global.localStorage.setItem(STORAGE_URL_KEY, cleaned);
      else global.localStorage.removeItem(STORAGE_URL_KEY);
    } catch (e) {
      // Ignore
    }
  }

  function getPollIntervalMs() {
    try {
      var override = global.localStorage.getItem(STORAGE_POLL_KEY);
      if (override) {
        var n = parseInt(override, 10);
        if (!isNaN(n) && n >= 1500 && n <= 60000) return n;
      }
    } catch (e) {
      // Ignore
    }
    var cfg = global.SPL_CONFIG || {};
    var val = parseInt(cfg.POLL_INTERVAL_MS, 10);
    return (!isNaN(val) && val >= 1500) ? val : 2000;
  }

  function setPollIntervalOverride(ms) {
    try {
      if (ms) global.localStorage.setItem(STORAGE_POLL_KEY, String(ms));
      else global.localStorage.removeItem(STORAGE_POLL_KEY);
    } catch (e) {
      // Ignore
    }
  }

  function isSoloMode() {
    return !getApiUrl();
  }

  function fetchWithTimeout(url, options, timeoutMs) {
    var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = null;

    if (controller) {
      options = Object.assign({}, options, { signal: controller.signal });
      timer = setTimeout(function () {
        controller.abort();
      }, timeoutMs || 15000);
    }

    return fetch(url, options)
      .then(function (res) {
        if (!res.ok) {
          throw new Error('HTTP ' + res.status + ' while contacting Google Apps Script.');
        }
        return res.text();
      })
      .then(function (text) {
        try {
          return JSON.parse(text);
        } catch (err) {
          throw new Error('Invalid JSON returned by Apps Script. Check deployment permissions ("Anyone").');
        }
      })
      .finally(function () {
        if (timer) clearTimeout(timer);
      });
  }

  function getAllData(forceRefresh) {
    var url = getApiUrl();
    if (!url) return Promise.reject(new Error('Apps Script Web App URL is not configured.'));
    var sep = url.indexOf('?') === -1 ? '?' : '&';
    var fullUrl = url + sep + 'action=getAll' + (forceRefresh ? '&refresh=1' : '') + '&_ts=' + Date.now();
    return fetchWithTimeout(fullUrl, { method: 'GET', cache: 'no-store' }, 15000).then(function (json) {
      if (!json || json.ok !== true) {
        throw new Error((json && json.error) || 'Failed to fetch auction data.');
      }
      return json;
    });
  }

  function getLiveData() {
    var url = getApiUrl();
    if (!url) return Promise.reject(new Error('Apps Script Web App URL is not configured.'));
    var sep = url.indexOf('?') === -1 ? '?' : '&';
    var fullUrl = url + sep + 'action=getLive&_ts=' + Date.now();
    return fetchWithTimeout(fullUrl, { method: 'GET', cache: 'no-store' }, 10000).then(function (json) {
      if (!json || json.ok !== true) {
        throw new Error((json && json.error) || 'Failed to fetch live delta.');
      }
      return json;
    });
  }

  function checkHealth(customUrl) {
    var url = (customUrl || getApiUrl() || '').trim();
    if (!url) return Promise.reject(new Error('Please enter a Google Apps Script Web App URL.'));
    var sep = url.indexOf('?') === -1 ? '?' : '&';
    return fetchWithTimeout(url + sep + 'action=health&_ts=' + Date.now(), {
      method: 'GET',
      cache: 'no-store'
    }, 12000).then(function (json) {
      if (!json || json.ok !== true) {
        throw new Error((json && json.error) || 'Health check failed.');
      }
      return json;
    });
  }

  function postAction(payload, fallbackErr) {
    var url = getApiUrl();
    if (!url) return Promise.reject(new Error('Apps Script Web App URL is not configured.'));

    return fetchWithTimeout(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload)
    }, 25000).then(function (json) {
      if (!json || json.ok !== true) {
        var err = new Error((json && json.error) || fallbackErr || 'Request failed.');
        err.code = json && json.code ? json.code : 'SAVE_ERROR';
        throw err;
      }
      return json;
    });
  }

  function saveAuctionEntry(payload) {
    return postAction({
      action: 'saveAuctionEntry',
      playerId: payload.playerId,
      soldTo: payload.soldTo,
      soldPrice: payload.soldPrice,
      requestId: payload.requestId
    }, 'Could not save auction entry.');
  }

  function saveTarget(targetObj) {
    return postAction({
      action: 'saveTarget',
      playerId: targetObj.playerId,
      playerName: targetObj.playerName,
      category: targetObj.category,
      village: targetObj.village,
      priority: targetObj.priority,
      maxPriceCR: targetObj.maxPriceCR
    }, 'Could not save target to Google Sheets.');
  }

  function deleteTarget(playerId) {
    return postAction({
      action: 'deleteTarget',
      playerId: playerId
    }, 'Could not delete target from Google Sheets.');
  }

  global.SPL = global.SPL || {};
  global.SPL.Api = {
    getApiUrl: getApiUrl,
    setApiUrlOverride: setApiUrlOverride,
    getPollIntervalMs: getPollIntervalMs,
    setPollIntervalOverride: setPollIntervalOverride,
    isSoloMode: isSoloMode,
    getAllData: getAllData,
    getLiveData: getLiveData,
    checkHealth: checkHealth,
    saveAuctionEntry: saveAuctionEntry,
    saveTarget: saveTarget,
    deleteTarget: deleteTarget
  };
})(window);
