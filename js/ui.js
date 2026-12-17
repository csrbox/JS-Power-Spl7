/**
 * Shared UI Helpers: Escaping, Toasts, Modals, Target Planner Modal, CSV/Backup Tools
 */
(function (global) {
  'use strict';

  function esc(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatTime(isoStr) {
    if (!isoStr) return '—';
    var d = new Date(isoStr);
    if (isNaN(d.getTime())) return String(isoStr);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }

  function formatDateTime(isoStr) {
    if (!isoStr) return '—';
    var d = new Date(isoStr);
    if (isNaN(d.getTime())) return String(isoStr);
    return d.toLocaleString([], {
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
  }

  function toast(message, type, durationMs) {
    var container = document.getElementById('toastContainer');
    if (!container) return;

    var el = document.createElement('div');
    el.className = 'toast toast-' + (type || 'info');

    var icon = 'ℹ';
    if (type === 'success') icon = '✓';
    else if (type === 'error') icon = '!';
    else if (type === 'warning') icon = '⚠';

    el.innerHTML =
      '<span class="toast-icon">' + icon + '</span>' +
      '<div class="toast-msg">' + esc(message) + '</div>' +
      '<button class="toast-close" type="button" aria-label="Dismiss">&times;</button>';

    container.appendChild(el);

    var remove = function () {
      el.classList.add('toast-leaving');
      setTimeout(function () {
        if (el.parentNode) el.parentNode.removeChild(el);
      }, 220);
    };

    el.querySelector('.toast-close').addEventListener('click', remove);
    setTimeout(remove, durationMs || 4500);
  }

  function closeModal() {
    var overlay = document.getElementById('modalOverlay');
    if (overlay) overlay.classList.add('hidden');
  }

  function openModal(opts) {
    var overlay = document.getElementById('modalOverlay');
    var titleEl = document.getElementById('modalTitle');
    var bodyEl = document.getElementById('modalBody');
    var footEl = document.getElementById('modalFoot');
    var closeBtn = document.getElementById('modalCloseBtn');

    if (!overlay) return;

    titleEl.textContent = opts.title || 'Confirm';
    bodyEl.innerHTML = opts.bodyHtml || '';
    footEl.innerHTML = '';

    var actions = opts.actions || [];
    actions.forEach(function (act) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn ' + (act.className || 'btn-ghost');
      btn.textContent = act.label;
      btn.addEventListener('click', function () {
        if (act.onClick) act.onClick(btn);
      });
      footEl.appendChild(btn);
    });

    closeBtn.onclick = closeModal;
    overlay.onclick = function (e) {
      if (e.target === overlay) closeModal();
    };

    overlay.classList.remove('hidden');
  }

  function confirmDialog(opts) {
    return new Promise(function (resolve) {
      openModal({
        title: opts.title || 'Confirm Action',
        bodyHtml: opts.bodyHtml || '<p>Are you sure you want to proceed?</p>',
        actions: [
          {
            label: opts.cancelLabel || 'Cancel',
            className: 'btn-ghost',
            onClick: function () {
              closeModal();
              resolve(false);
            }
          },
          {
            label: opts.confirmLabel || 'Confirm',
            className: opts.confirmClass || 'btn-gold',
            onClick: function () {
              closeModal();
              resolve(true);
            }
          }
        ]
      });
    });
  }




  /**
   * Modal to set/edit "Kitne Tak Lena Hai" (Target Max Bid) for a player
   */
  function openTargetModal(player) {
    if (!player) return;
    var C = global.SPL.Currency;
    var Store = global.SPL.Store;
    var existing = player.target || null;
    var currentUnit = 'CR';
    var initialPrice = existing
      ? C.toPlainInputString(existing.maxPriceCR, 6)
      : C.toPlainInputString(player.basePrice, 6);

    openModal({
      title: 'Plan Target: ' + player.playerId + ' – ' + player.playerName,
      bodyHtml:
        '<div class="form-stack">' +
        '<div class="target-modal-meta">' +
        '<span>' + esc(player.category) + ' &bull; ' + esc(player.village || '—') + '</span>' +
        '<span class="mono-val">Base: ' + esc(C.formatDual(player.basePrice)) + '</span>' +
        '</div>' +
        '<div class="form-group">' +
        '<label class="form-label" for="tmPriority">Priority</label>' +
        '<select id="tmPriority" class="form-control">' +
        '<option value="Must Have"' + (!existing || existing.priority === 'Must Have' ? ' selected' : '') + '>Must Have (Primary Choice)</option>' +
        '<option value="Good Option"' + (existing && existing.priority === 'Good Option' ? ' selected' : '') + '>Good Option</option>' +
        '<option value="Backup"' + (existing && existing.priority === 'Backup' ? ' selected' : '') + '>Backup Choice</option>' +
        '</select>' +
        '</div>' +
        '<div class="form-group">' +
        '<div class="label-row">' +
        '<label class="form-label" for="tmMaxPrice">Max Price Limit </label>' +
        '<div class="unit-toggle">' +
        '<button type="button" class="unit-btn active" id="tmUnitCR">CR</button>' +
        '<button type="button" class="unit-btn" id="tmUnitLakh">Lakh</button>' +
        '</div>' +
        '</div>' +
        '<input id="tmMaxPrice" type="number" step="any" min="0" class="form-control mono-val" value="' + esc(initialPrice) + '" placeholder="e.g. 5.5 or 0.50" />' +
        '<div id="tmEquivHint" class="field-hint mono-val"></div>' +
        '</div>' +
        '</div>',
      actions: (existing ? [{
        label: 'Remove from Plan',
        className: 'btn-ghost',
        onClick: function () {
          closeModal();
          toast('Removed ' + player.playerName + ' from Target Plan.', 'info');
          Store.removeTargetPlayer(player.playerId).catch(function (err) {
            toast('Google Sheets sync note: ' + err.message, 'warning', 6000);
          });
        }
      }] : []).concat([
        {
          label: 'Save to Plan',
          className: 'btn-gold',
          onClick: function () {
            var valStr = document.getElementById('tmMaxPrice').value.trim();
            var num = parseFloat(valStr);
            if (!isFinite(num) || num < 0) {
              toast('Please enter a valid Max Price.', 'error');
              return;
            }
            var maxCR = currentUnit === 'LAKH' ? C.lakhToCR(num) : C.fromMicro(C.toMicro(num));
            closeModal();
            toast('Planned ' + player.playerName + ' (' + C.formatDual(maxCR) + ')!', 'success', 3000);
            Store.setTargetPlayer({
              playerId: player.playerId,
              playerName: player.playerName,
              village: player.village,
              category: player.category,
              maxPriceCR: maxCR,
              priority: document.getElementById('tmPriority').value
            }).catch(function (err) {
              toast('Saved locally, but Google Sheets sync failed: ' + err.message + ' (Re-deploy Code.gs New version)', 'warning', 7000);
            });
          }
        }
      ])
    });

    var priceInput = document.getElementById('tmMaxPrice');
    var equivEl = document.getElementById('tmEquivHint');
    var btnCR = document.getElementById('tmUnitCR');
    var btnLakh = document.getElementById('tmUnitLakh');

    function updateHint() {
      var n = parseFloat(priceInput.value);
      if (!isFinite(n) || n < 0) {
        equivEl.textContent = '1 CR = 100 Lakh • 0.25 Lakh = 0.0025 CR';
        return;
      }
      var cr = currentUnit === 'LAKH' ? C.lakhToCR(n) : C.fromMicro(C.toMicro(n));
      equivEl.textContent = C.formatCR(cr) + ' = ' + C.formatLakh(cr);
    }

    btnCR.addEventListener('click', function () {
      if (currentUnit === 'CR') return;
      var n = parseFloat(priceInput.value);
      currentUnit = 'CR';
      btnCR.classList.add('active');
      btnLakh.classList.remove('active');
      if (isFinite(n) && n >= 0) {
        priceInput.value = C.toPlainInputString(C.lakhToCR(n), 6);
      }
      updateHint();
    });

    btnLakh.addEventListener('click', function () {
      if (currentUnit === 'LAKH') return;
      var n = parseFloat(priceInput.value);
      currentUnit = 'LAKH';
      btnLakh.classList.add('active');
      btnCR.classList.remove('active');
      if (isFinite(n) && n >= 0) {
        priceInput.value = C.toPlainInputString(C.crToLakh(n), 4);
      }
      updateHint();
    });

    priceInput.addEventListener('input', updateHint);
    updateHint();
  }

  /**
   * Modal for quick CSV upload or adding a real player in Solo Local Mode
   */
  function openSoloImportModal() {
    var Store = global.SPL.Store;
    openModal({
      title: 'Load Your Real Players (Solo Mode)',
      bodyHtml:
        '<div class="form-stack">' +
        '<div class="form-group">' +
        '<label class="form-label" for="soloCsvFile">Option A: Import Player_Register CSV</label>' +
        '<input id="soloCsvFile" type="file" accept=".csv,text/csv" class="form-control" />' +
        '<p class="form-help">Export your 170-player sheet as <code>.csv</code> with columns: <code>Player ID, Player Name, Category, Phone, Village, Base Price</code> (in CR).</p>' +
        '</div>' +
        '<hr class="modal-sep" />' +
        '<div class="form-group">' +
        '<label class="form-label">Option B: Quick Add One Player Manually</label>' +
        '<div class="ae-two-col">' +
        '<input id="qpId" type="text" class="form-control mono-val" placeholder="Player ID (e.g. P001)" />' +
        '<input id="qpName" type="text" class="form-control" placeholder="Player Name" />' +
        '</div>' +
        '<div class="ae-two-col" style="margin-top:8px">' +
        '<input id="qpVillage" type="text" class="form-control" placeholder="Village (e.g. Dalwada)" />' +
        '<input id="qpCategory" type="text" class="form-control" placeholder="Category (e.g. All-Rounder)" />' +
        '</div>' +
        '<div class="ae-two-col" style="margin-top:8px">' +
        '<input id="qpBase" type="number" step="any" min="0" class="form-control mono-val" placeholder="Base Price in CR (e.g. 0.0025)" />' +
        '<input id="qpPhone" type="text" class="form-control mono-val" placeholder="Phone (optional)" />' +
        '</div>' +
        '</div>' +
        '</div>',
      actions: [
        {
          label: 'Add Single Player',
          className: 'btn-outline-gold',
          onClick: function () {
            try {
              Store.addLocalPlayer({
                playerId: document.getElementById('qpId').value,
                playerName: document.getElementById('qpName').value,
                village: document.getElementById('qpVillage').value,
                category: document.getElementById('qpCategory').value || 'All-Rounder',
                basePrice: document.getElementById('qpBase').value || '0',
                phone: document.getElementById('qpPhone').value
              });
              toast('Player added to local pool!', 'success');
              document.getElementById('qpId').value = '';
              document.getElementById('qpName').value = '';
            } catch (err) {
              toast(err.message, 'error');
            }
          }
        },
        {
          label: 'Done',
          className: 'btn-gold',
          onClick: closeModal
        }
      ]
    });

    var fileInput = document.getElementById('soloCsvFile');
    fileInput.addEventListener('change', function () {
      var file = fileInput.files && fileInput.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function (ev) {
        try {
          var count = Store.importPlayersCsv(ev.target.result);
          closeModal();
          toast('Imported ' + count + ' real players from CSV!', 'success', 5000);
        } catch (err) {
          toast(err.message, 'error', 6000);
        }
      };
      reader.readAsText(file);
    });
  }

  function renderSkeleton() {
    return '' +
      '<div class="skeleton-page">' +
      '<div class="skeleton-row">' +
      '<div class="skeleton-card"></div>' +
      '<div class="skeleton-card"></div>' +
      '<div class="skeleton-card"></div>' +
      '<div class="skeleton-card"></div>' +
      '</div>' +
      '<div class="skeleton-block"></div>' +
      '<div class="skeleton-block short"></div>' +
      '</div>';
  }

  function updateConnectionUI(state) {
    var pill = document.getElementById('connectionPill');
    var label = document.getElementById('connLabel');
    var sub = document.getElementById('connSub');
    var banner = document.getElementById('globalBanner');
    if (!pill || !label || !sub) return;

    pill.className = 'connection-pill status-' + state.status;

    if (state.pendingWrites > 0) {
      pill.className = 'connection-pill status-syncing';
      label.textContent = 'Saving to Sheets...';
      sub.textContent = state.pendingWrites + ' pending';
    } else if (state.status === 'solo') {
      label.textContent = 'Solo Mode';
      sub.textContent = 'Saved on device';
    } else if (state.status === 'loading') {
      label.textContent = 'Connecting...';
      sub.textContent = 'Loading sheets';
    } else if (state.status === 'syncing') {
      label.textContent = 'Syncing Live';
      sub.textContent = state.lastSyncedAt ? 'Last ' + formatTime(state.lastSyncedAt) : 'Updating...';
    } else if (state.status === 'connected') {
      var pollSec = (global.SPL.Api.getPollIntervalMs() / 1000);
      label.textContent = 'Sheets Live (' + pollSec + 's)';
      sub.textContent = state.lastSyncedAt ? 'Synced ' + formatTime(state.lastSyncedAt) : 'Ready';
    } else if (state.status === 'error') {
      label.textContent = 'Sync Error';
      sub.textContent = state.lastSyncedAt ? 'Last ' + formatTime(state.lastSyncedAt) : 'Retrying';
    }

    if (banner) {
      if (state.status === 'error' && state.errorMessage) {
        banner.className = 'global-banner banner-error';
        banner.innerHTML = '<strong>Connection Issue:</strong> ' + esc(state.errorMessage) +
          ' <button class="banner-link-btn" type="button" data-action="retry-sync">Retry Now</button>';
      } else {
        banner.className = 'global-banner hidden';
        banner.innerHTML = '';
      }
    }

    var focus = state.derived && state.derived.focusTeam;
    var nameEl = document.getElementById('sidebarFocusName');
    var budEl = document.getElementById('sidebarFocusBudget');
    var sqEl = document.getElementById('sidebarFocusSquad');
    if (nameEl && budEl && sqEl) {
      if (focus) {
        nameEl.textContent = focus.teamName;
        budEl.textContent = global.SPL.Currency.formatCR(focus.remainingBudget);
        sqEl.textContent = focus.totalSquad + ' / ' + focus.squadLimit;
      } else {
        nameEl.textContent = (global.SPL_CONFIG && global.SPL_CONFIG.FOCUS_TEAM_NAME) || 'JS Power';
        budEl.textContent = '—';
        sqEl.textContent = '—';
      }
    }
  }

  function openSettingsModal() {
    var Api = global.SPL.Api;
    var Store = global.SPL.Store;
    var currentUrl = Api.getApiUrl();
    var currentPoll = Api.getPollIntervalMs();

    openModal({
      title: 'API & Sync Settings',
      bodyHtml:
        '<div class="form-stack">' +
        '<div class="form-group">' +
        '<label class="form-label" for="settingsApiUrl">Google Apps Script Web App URL (Leave blank for Solo Mode)</label>' +
        '<input id="settingsApiUrl" type="url" class="form-control mono-val" placeholder="https://script.google.com/macros/s/.../exec" value="' + esc(currentUrl) + '" />' +
        '<p class="form-help">Blank = Solo Mode (runs directly on this device with CSV import). Paste <code>/exec</code> URL anytime to sync live with Google Sheets.</p>' +
        '</div>' +
        '<div class="form-group">' +
        '<label class="form-label" for="settingsPollMs">Google Sheets Polling Interval</label>' +
        '<select id="settingsPollMs" class="form-control">' +
        '<option value="2000"' + (currentPoll === 2000 ? ' selected' : '') + '>Every 2 seconds (Fastest - Recommended)</option>' +
        '<option value="3000"' + (currentPoll === 3000 ? ' selected' : '') + '>Every 3 seconds</option>' +
        '<option value="4000"' + (currentPoll === 4000 ? ' selected' : '') + '>Every 4 seconds</option>' +
        '<option value="5000"' + (currentPoll === 5000 ? ' selected' : '') + '>Every 5 seconds</option>' +
        '</select>' +
        '</div>' +
        '<div id="settingsTestResult" class="settings-test-result hidden"></div>' +
        '</div>',
      actions: [
        {
          label: 'Test Sheets URL',
          className: 'btn-outline-gold',
          onClick: function (btn) {
            var urlInput = document.getElementById('settingsApiUrl').value.trim();
            var resBox = document.getElementById('settingsTestResult');
            btn.disabled = true;
            btn.textContent = 'Testing...';
            resBox.className = 'settings-test-result';
            resBox.textContent = 'Checking Apps Script health endpoint...';

            Api.checkHealth(urlInput)
              .then(function (data) {
                resBox.className = 'settings-test-result ok';
                resBox.textContent = 'Connected! Service: ' + (data.service || 'OK') + ' (' + formatTime(data.serverTime) + ')';
              })
              .catch(function (err) {
                resBox.className = 'settings-test-result err';
                resBox.textContent = err.message || 'Connection failed.';
              })
              .finally(function () {
                btn.disabled = false;
                btn.textContent = 'Test Sheets URL';
              });
          }
        },
        {
          label: 'Save Settings',
          className: 'btn-gold',
          onClick: function () {
            var urlInput = document.getElementById('settingsApiUrl').value.trim();
            var pollVal = parseInt(document.getElementById('settingsPollMs').value, 10);
            Api.setApiUrlOverride(urlInput);
            Api.setPollIntervalOverride(pollVal);
            closeModal();
            Store.refresh({ force: true });
            Store.startPolling();
            toast(urlInput ? 'Connected to Google Sheets.' : 'Switched to Solo Local Mode.', 'success');
          }
        }
      ]
    });
  }

  global.SPL = global.SPL || {};
  global.SPL.UI = {
    esc: esc,
    formatTime: formatTime,
    formatDateTime: formatDateTime,
    toast: toast,
    openModal: openModal,
    closeModal: closeModal,
    confirmDialog: confirmDialog,
    openTargetModal: openTargetModal,
    openSoloImportModal: openSoloImportModal,
    renderSkeleton: renderSkeleton,
    updateConnectionUI: updateConnectionUI,
    openSettingsModal: openSettingsModal
  };
})(window);
