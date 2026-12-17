/**
 * Page 2: Record Bid (Live Auction Entry for JS COMPANY & League Tracking)
 * - 1-click "JS COMPANY Won" shortcut vs "Other Team Won"
 * - Shows planned Target Max Price ("Kitne tak lena hai") & Max Safe Bid live
 * - Works in both Google Sheets Mode and Solo Local Mode
 */
(function (global) {
  'use strict';

  var formState = {
    selectedPlayerId: '',
    searchText: '',
    hideSold: true,
    dropdownOpen: false,
    teamPickMode: 'all', // 'all' | 'us' | 'other'
    soldTo: '',
    priceUnit: 'CR',
    priceInput: '',
    isSubmitting: false,
    lastStatusMsg: null
  };

  var mountedRoot = null;
  var docListenerAttached = false;

  function generateRequestId() {
    return 'REQ-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8).toUpperCase();
  }

  function getEnteredPriceCR() {
    var C = global.SPL.Currency;
    var raw = String(formState.priceInput || '').trim();
    if (!raw) return NaN;
    var num = parseFloat(raw);
    if (!isFinite(num)) return NaN;
    if (formState.priceUnit === 'LAKH') {
      return C.lakhToCR(num);
    }
    return C.fromMicro(C.toMicro(num));
  }

  function validateEntry(state) {
    var C = global.SPL.Currency;
    var d = state.derived;
    var errors = [];
    var missing = false;

    var player = null;
    if (formState.selectedPlayerId) {
      for (var i = 0; i < d.players.length; i++) {
        if (d.players[i].playerId === formState.selectedPlayerId) {
          player = d.players[i];
          break;
        }
      }
    }

    var team = null;
    if (formState.soldTo) {
      team = d.teamsByName[formState.soldTo.toLowerCase()] || null;
    }

    var priceCR = getEnteredPriceCR();

    if (!player) {
      missing = true;
    } else if (player.isSold) {
      errors.push(player.playerId + ' – ' + player.playerName + ' is already SOLD to ' + player.soldTo + '.');
    }

    if (!team) {
      missing = true;
    } else {
      if (!team.isActive) {
        errors.push(team.teamName + ' is currently inactive.');
      }
      if (team.remainingSlots <= 0) {
        errors.push(team.teamName + ' has already filled all ' + team.squadLimit + ' squad slots.');
      }
    }

    if (isNaN(priceCR) || priceCR <= 0) {
      missing = true;
    } else {
      if (player && C.cmpCR(priceCR, player.basePrice) < 0) {
        errors.push('Sold Price (' + C.formatCR(priceCR) + ') cannot be below Base Price (' + C.formatCR(player.basePrice) + ').');
      }
      if (team && C.cmpCR(priceCR, team.remainingBudget) > 0) {
        errors.push(team.teamName + ' only has ' + C.formatCR(team.remainingBudget) + ' remaining budget.');
      }
    }

    return {
      isValid: !missing && errors.length === 0,
      errors: errors,
      player: player,
      team: team,
      priceCR: priceCR
    };
  }

  function render(container, state, routeParam) {
    var UI = global.SPL.UI;

    if (!state.hasLoadedOnce && (state.status === 'loading' || state.status === 'idle')) {
      mountedRoot = null;
      container.innerHTML = UI.renderSkeleton();
      return;
    }

    if (routeParam && routeParam.playerId) {
      var targetPid = routeParam.playerId;
      var found = state.derived.players.filter(function (p) {
        return p.playerId.toLowerCase() === targetPid.toLowerCase();
      })[0];
      if (found && !found.isSold) {
        formState.selectedPlayerId = found.playerId;
        formState.searchText = found.playerId + ' – ' + found.playerName + (found.village && found.village !== '—' ? ' (' + found.village + ')' : '');
        formState.priceInput = global.SPL.Currency.toPlainInputString(
          formState.priceUnit === 'LAKH' ? global.SPL.Currency.crToLakh(found.basePrice) : found.basePrice
        );
      }
    }

    if (mountedRoot !== container || !container.querySelector('#auctionEntryShell')) {
      buildShell(container);
      mountedRoot = container;
    }

    syncDynamicParts(container, state);
  }

  function buildShell(container) {
    container.innerHTML = '' +
      '<div id="auctionEntryShell" class="auction-entry-layout">' +
        '<section class="card auction-form-card">' +
          '<div class="card-head">' +
            '<div>' +
              '<span class="badge badge-gold">SIMPLE AUCTION RECORDER</span>' +
              '<h2 class="card-title-lg">Record Auction Bid</h2>' +
            '</div>' +
            '<button type="button" class="btn btn-ghost btn-sm" id="aeClearFormBtn">Reset</button>' +
          '</div>' +

          '<div id="aeFeedbackBanner" class="ae-feedback hidden"></div>' +

          '<form id="auctionEntryForm" class="ae-form" autocomplete="off" novalidate>' +
            '<div class="form-group">' +
              '<div class="label-row">' +
                '<label class="form-label" for="aePlayerSearch">1. Select Player</label>' +
                '<label class="checkbox-inline">' +
                  '<input type="checkbox" id="aeHideSold" checked />' +
                  '<span>Hide Sold Players</span>' +
                '</label>' +
              '</div>' +
              '<div class="combobox" id="aePlayerCombobox">' +
                '<div class="combobox-input-wrap">' +
                  '<input type="text" id="aePlayerSearch" class="form-control combobox-input" placeholder="Search Player ID, Name, Village, or Category..." role="combobox" aria-expanded="false" aria-controls="aePlayerListbox" />' +
                  '<button type="button" class="combobox-clear hidden" id="aeClearPlayerBtn" title="Clear selected player">&times;</button>' +
                '</div>' +
                '<div id="aePlayerListbox" class="combobox-dropdown hidden" role="listbox"></div>' +
              '</div>' +
            '</div>' +

            '<div class="player-preview-card" id="aePlayerPreview">' +
              '<div class="pp-header">' +
                '<span class="pp-title" id="aePreviewDisplay">No player selected</span>' +
                '<span class="badge badge-slate" id="aePreviewStatus">Awaiting Selection</span>' +
              '</div>' +
              '<div class="pp-grid">' +
                '<div class="pp-field"><span class="pp-label">Player ID</span><input type="text" id="aePlayerId" class="form-control readonly-field mono-val" readonly placeholder="—" /></div>' +
                '<div class="pp-field"><span class="pp-label">Category</span><input type="text" id="aeCategory" class="form-control readonly-field" readonly placeholder="—" /></div>' +
                '<div class="pp-field"><span class="pp-label">Base Price</span><input type="text" id="aeBasePrice" class="form-control readonly-field mono-val" readonly placeholder="—" /></div>' +
                '<div class="pp-field"><span class="pp-label">Our Planned Max</span><input type="text" id="aePlannedMax" class="form-control readonly-field mono-val text-gold" readonly placeholder="Not Planned" /></div>' +
              '</div>' +
            '</div>' +

            '<div class="ae-two-col">' +
              '<div class="form-group">' +
                '<label class="form-label" for="aeSoldTo">2. Who Bought This Player?</label>' +
                '<div class="quick-team-btns">' +
                  '<button type="button" class="btn btn-outline-gold btn-sm" id="aePickUsBtn">JS Power Won</button>' +
                  '<button type="button" class="btn btn-ghost btn-sm" id="aePickOtherBtn">Other Team Won</button>' +
                '</div>' +
                '<select id="aeSoldTo" class="form-control"></select>' +
                '<div id="aeTeamHint" class="field-hint"></div>' +
              '</div>' +

              '<div class="form-group">' +
                '<div class="label-row">' +
                  '<label class="form-label" for="aeSoldPrice">3. Sold Price</label>' +
                  '<div class="unit-toggle" role="group" aria-label="Price Unit">' +
                    '<button type="button" class="unit-btn active" data-unit="CR">CR</button>' +
                    '<button type="button" class="unit-btn" data-unit="LAKH">Lakh</button>' +
                  '</div>' +
                '</div>' +
                '<div class="price-input-wrap">' +
                  '<input type="number" step="any" min="0" id="aeSoldPrice" class="form-control mono-val price-input" placeholder="e.g. 2.50 or 0.0025" />' +
                  '<span class="price-unit-badge" id="aeUnitBadge">CR</span>' +
                '</div>' +
                '<div id="aePriceEquivalent" class="field-hint mono-val hidden"></div>' +
              '</div>' +
            '</div>' +

            '<div id="aeStrategyAdvisor" class="ae-advisor hidden"></div>' +
            '<div id="aeValidationBox" class="ae-validation-box"></div>' +

            '<div class="ae-submit-row">' +
              '<button type="submit" id="aeSaveBtn" class="btn btn-gold btn-lg btn-block">SAVE AUCTION ENTRY</button>' +
            '</div>' +
          '</form>' +
        '</section>' +

        '<aside class="auction-side-stack">' +
          '<section class="card">' +
            '<div class="card-head">' +
              '<h3 class="card-title" id="aeFocusCardTitle">JS Power Live Status</h3>' +
            '</div>' +
            '<div id="aeFocusSummary"></div>' +
          '</section>' +
          '<section class="card">' +
            '<div class="card-head">' +
              '<h3 class="card-title">Recent Sales</h3>' +
              '<span class="badge badge-emerald" id="aeSoldTotalBadge">0 Sold</span>' +
            '</div>' +
            '<div id="aeRecentList"></div>' +
          '</section>' +
        '</aside>' +
      '</div>';

    bindShellEvents(container);
  }

  function bindShellEvents(container) {
    var searchEl = container.querySelector('#aePlayerSearch');
    var clearPlayerBtn = container.querySelector('#aeClearPlayerBtn');
    var hideSoldEl = container.querySelector('#aeHideSold');
    var soldToEl = container.querySelector('#aeSoldTo');
    var soldPriceEl = container.querySelector('#aeSoldPrice');
    var unitBtns = container.querySelectorAll('.unit-btn');
    var formEl = container.querySelector('#auctionEntryForm');
    var clearFormBtn = container.querySelector('#aeClearFormBtn');
    var pickUsBtn = container.querySelector('#aePickUsBtn');
    var pickOtherBtn = container.querySelector('#aePickOtherBtn');

    searchEl.addEventListener('focus', function () {
      formState.dropdownOpen = true;
      renderDropdown(container, global.SPL.Store.getState());
    });

    searchEl.addEventListener('input', function () {
      formState.searchText = searchEl.value;
      formState.dropdownOpen = true;
      if (formState.selectedPlayerId) {
        formState.selectedPlayerId = '';
      }
      syncDynamicParts(container, global.SPL.Store.getState());
    });

    clearPlayerBtn.addEventListener('click', function () {
      formState.selectedPlayerId = '';
      formState.searchText = '';
      formState.dropdownOpen = true;
      searchEl.focus();
      syncDynamicParts(container, global.SPL.Store.getState());
    });

    hideSoldEl.checked = formState.hideSold;
    hideSoldEl.addEventListener('change', function () {
      formState.hideSold = hideSoldEl.checked;
      renderDropdown(container, global.SPL.Store.getState());
    });

    if (!docListenerAttached) {
      docListenerAttached = true;
      document.addEventListener('click', function (e) {
        if (!mountedRoot) return;
        var box = mountedRoot.querySelector('#aePlayerCombobox');
        if (box && !box.contains(e.target) && formState.dropdownOpen) {
          formState.dropdownOpen = false;
          var lb = mountedRoot.querySelector('#aePlayerListbox');
          if (lb) lb.classList.add('hidden');
        }
      });
    }

    pickUsBtn.addEventListener('click', function () {
      var st = global.SPL.Store.getState();
      var focus = st.derived.focusTeam;
      formState.teamPickMode = 'us';
      if (focus) {
        formState.soldTo = focus.teamName;
      }
      syncDynamicParts(container, st);
    });

    pickOtherBtn.addEventListener('click', function () {
      var st = global.SPL.Store.getState();
      var focus = st.derived.focusTeam;
      formState.teamPickMode = 'other';
      if (focus && formState.soldTo.toLowerCase() === focus.teamName.toLowerCase()) {
        formState.soldTo = '';
      }
      syncDynamicParts(container, st);
      soldToEl.focus();
    });

    soldToEl.addEventListener('change', function () {
      formState.soldTo = soldToEl.value;
      var st = global.SPL.Store.getState();
      var focus = st.derived.focusTeam;
      if (focus && formState.soldTo.toLowerCase() === focus.teamName.toLowerCase()) {
        formState.teamPickMode = 'us';
      } else if (formState.soldTo) {
        formState.teamPickMode = 'other';
      }
      syncDynamicParts(container, st);
    });

    soldPriceEl.addEventListener('input', function () {
      formState.priceInput = soldPriceEl.value;
      syncValidationAndHints(container, global.SPL.Store.getState());
    });

    for (var i = 0; i < unitBtns.length; i++) {
      unitBtns[i].addEventListener('click', function () {
        var newUnit = this.getAttribute('data-unit');
        if (newUnit === formState.priceUnit) return;
        var C = global.SPL.Currency;
        var currentCR = getEnteredPriceCR();
        formState.priceUnit = newUnit;
        if (!isNaN(currentCR) && currentCR > 0) {
          formState.priceInput = newUnit === 'LAKH'
            ? C.toPlainInputString(C.crToLakh(currentCR), 4)
            : C.toPlainInputString(currentCR, 6);
        }
        soldPriceEl.value = formState.priceInput;
        syncDynamicParts(container, global.SPL.Store.getState());
      });
    }

    clearFormBtn.addEventListener('click', function () {
      resetFormState(container, global.SPL.Store.getState(), true);
    });

    formEl.addEventListener('submit', function (e) {
      e.preventDefault();
      handleSave(container);
    });
  }

  function resetFormState(container, state, clearFeedback) {
    formState.selectedPlayerId = '';
    formState.searchText = '';
    formState.priceInput = '';
    formState.dropdownOpen = false;
    if (clearFeedback) formState.lastStatusMsg = null;

    var searchEl = container.querySelector('#aePlayerSearch');
    var priceEl = container.querySelector('#aeSoldPrice');
    if (searchEl) searchEl.value = '';
    if (priceEl) priceEl.value = '';
    syncDynamicParts(container, state);
  }

  function renderDropdown(container, state) {
    var UI = global.SPL.UI;
    var C = global.SPL.Currency;
    var esc = UI.esc;
    var listbox = container.querySelector('#aePlayerListbox');
    var searchEl = container.querySelector('#aePlayerSearch');
    if (!listbox || !searchEl) return;

    if (!formState.dropdownOpen) {
      listbox.classList.add('hidden');
      searchEl.setAttribute('aria-expanded', 'false');
      return;
    }

    var query = (formState.searchText || '').trim().toLowerCase();
    var players = state.derived.players || [];

    var matches = players.filter(function (p) {
      if (formState.hideSold && p.isSold) return false;
      if (!query) return true;
      var composite = (p.playerId + ' ' + p.playerName + ' ' + p.village + ' ' + p.category).toLowerCase();
      return composite.indexOf(query) !== -1;
    });

    var maxShow = 60;
    var sliced = matches.slice(0, maxShow);

    if (sliced.length === 0) {
      listbox.innerHTML = '<div class="combobox-empty">' +
        (players.length === 0
          ? 'No players loaded yet. Go to Player Pool or click Load Players.'
          : 'No matching players found.') + '</div>';
    } else {
      listbox.innerHTML = sliced.map(function (p) {
        var displayName = p.playerId + ' – ' + p.playerName + (p.village && p.village !== '—' ? ' (' + p.village + ')' : '');
        var isSelected = p.playerId === formState.selectedPlayerId;
        var targetBadge = p.target ? ' <span class="badge badge-gold-xs">TARGET ≤ ' + esc(C.formatCR(p.target.maxPriceCR)) + '</span>' : '';
        return '' +
          '<div class="combobox-option' + (p.isSold ? ' is-sold' : '') + (isSelected ? ' is-selected' : '') + '" ' +
            'role="option" data-player-id="' + esc(p.playerId) + '" aria-disabled="' + (p.isSold ? 'true' : 'false') + '">' +
            '<div class="cb-opt-main">' +
              '<strong>' + esc(displayName) + targetBadge + '</strong>' +
              '<span class="cb-opt-sub">' + esc(p.category) + ' &bull; Base: ' + esc(C.formatCR(p.basePrice)) + ' (' + esc(C.formatLakh(p.basePrice, true)) + ')</span>' +
            '</div>' +
            '<div class="cb-opt-right">' +
              (p.isSold
                ? '<span class="badge badge-crimson">SOLD &bull; ' + esc(p.soldTo) + '</span>'
                : '<span class="badge badge-emerald">Available</span>') +
            '</div>' +
          '</div>';
      }).join('') + (matches.length > maxShow ? '<div class="combobox-more">Showing first ' + maxShow + ' of ' + matches.length + ' matches.</div>' : '');

      var opts = listbox.querySelectorAll('.combobox-option');
      for (var i = 0; i < opts.length; i++) {
        opts[i].addEventListener('click', function () {
          var pid = this.getAttribute('data-player-id');
          var pl = state.derived.players.filter(function (x) { return x.playerId === pid; })[0];
          if (!pl) return;
          if (pl.isSold) {
            UI.toast(pl.playerId + ' – ' + pl.playerName + ' is already sold to ' + pl.soldTo + '.', 'error');
            return;
          }
          formState.selectedPlayerId = pl.playerId;
          formState.searchText = pl.playerId + ' – ' + pl.playerName + (pl.village && pl.village !== '—' ? ' (' + pl.village + ')' : '');
          formState.dropdownOpen = false;
          if (!formState.priceInput) {
            formState.priceInput = formState.priceUnit === 'LAKH'
              ? C.toPlainInputString(C.crToLakh(pl.basePrice), 4)
              : C.toPlainInputString(pl.basePrice, 6);
            container.querySelector('#aeSoldPrice').value = formState.priceInput;
          }
          syncDynamicParts(container, state);
        });
      }
    }

    listbox.classList.remove('hidden');
    searchEl.setAttribute('aria-expanded', 'true');
  }

  function syncDynamicParts(container, state) {
    if (!container || !container.querySelector('#auctionEntryShell')) return;
    var UI = global.SPL.UI;
    var C = global.SPL.Currency;
    var esc = UI.esc;
    var d = state.derived;

    var fb = container.querySelector('#aeFeedbackBanner');
    if (formState.lastStatusMsg) {
      fb.className = 'ae-feedback ' + formState.lastStatusMsg.type;
      fb.textContent = formState.lastStatusMsg.text;
    } else {
      fb.className = 'ae-feedback hidden';
      fb.textContent = '';
    }

    var searchEl = container.querySelector('#aePlayerSearch');
    var clearPlayerBtn = container.querySelector('#aeClearPlayerBtn');
    if (document.activeElement !== searchEl && searchEl.value !== formState.searchText) {
      searchEl.value = formState.searchText;
    }
    clearPlayerBtn.classList.toggle('hidden', !formState.selectedPlayerId && !formState.searchText);

    renderDropdown(container, state);

    var player = d.players.filter(function (p) { return p.playerId === formState.selectedPlayerId; })[0] || null;
    var previewDisplay = container.querySelector('#aePreviewDisplay');
    var previewStatus = container.querySelector('#aePreviewStatus');
    var pidInput = container.querySelector('#aePlayerId');
    var catInput = container.querySelector('#aeCategory');
    var baseInput = container.querySelector('#aeBasePrice');
    var plannedInput = container.querySelector('#aePlannedMax');

    if (player) {
      var fullLabel = player.playerId + ' – ' + player.playerName + (player.village && player.village !== '—' ? ' (' + player.village + ')' : '');
      previewDisplay.textContent = fullLabel;
      if (player.isSold) {
        previewStatus.className = 'badge badge-crimson';
        previewStatus.textContent = 'SOLD to ' + player.soldTo;
      } else {
        previewStatus.className = 'badge badge-emerald';
        previewStatus.textContent = 'Available';
      }
      pidInput.value = player.playerId;
      catInput.value = player.category;
      baseInput.value = C.formatCR(player.basePrice) + ' (' + C.formatLakh(player.basePrice, true) + ')';
      plannedInput.value = player.target ? (C.formatCR(player.target.maxPriceCR) + ' • ' + player.target.priority) : 'Not in Target Plan';
    } else {
      previewDisplay.textContent = 'No player selected';
      previewStatus.className = 'badge badge-slate';
      previewStatus.textContent = 'Awaiting Selection';
      pidInput.value = '';
      catInput.value = '';
      baseInput.value = '';
      plannedInput.value = '';
    }

    // Highlight JS COMPANY vs Other Team Won buttons
    var focus = d.focusTeam;
    var pickUsBtn = container.querySelector('#aePickUsBtn');
    var pickOtherBtn = container.querySelector('#aePickOtherBtn');
    if (focus) pickUsBtn.textContent = focus.teamName + ' Won';
    var focusCardTitle = container.querySelector('#aeFocusCardTitle');
    if (focus && focusCardTitle) focusCardTitle.textContent = focus.teamName + ' Live Status';
    var isUsSelected = focus && formState.soldTo && formState.soldTo.toLowerCase() === focus.teamName.toLowerCase();
    var isOtherMode = formState.teamPickMode === 'other' && !isUsSelected;
    pickUsBtn.className = isUsSelected ? 'btn btn-gold btn-sm' : 'btn btn-outline-gold btn-sm';
    pickOtherBtn.className = isOtherMode ? 'btn btn-gold btn-sm' : 'btn btn-ghost btn-sm';

    // When "Other Team Won" is selected, exclude JS COMPANY from the dropdown options
    var dropdownTeams = d.teams.filter(function (t) {
      if (isOtherMode && focus && t.teamName.toLowerCase() === focus.teamName.toLowerCase()) {
        return false;
      }
      return true;
    });

    var soldToEl = container.querySelector('#aeSoldTo');
    var prevSoldTo = formState.soldTo;
    soldToEl.innerHTML = '<option value="">' + (isOtherMode ? '-- Select Other Winning Team --' : '-- Select Winning Team --') + '</option>' +
      dropdownTeams.map(function (t) {
        var disabled = !t.isActive || t.remainingSlots <= 0;
        var label = t.teamName + ' (Rem: ' + C.formatCR(t.remainingBudget) + ' | ' + t.remainingSlots + ' slots left)';
        if (!t.isActive) label += ' [Inactive]';
        else if (t.remainingSlots <= 0) label += ' [Squad Full]';
        var selectedAttr = prevSoldTo && prevSoldTo.toLowerCase() === t.teamName.toLowerCase() ? ' selected' : '';
        return '<option value="' + esc(t.teamName) + '"' + (disabled ? ' disabled' : '') + selectedAttr + '>' + esc(label) + '</option>';
      }).join('');

    var unitBtns = container.querySelectorAll('.unit-btn');
    for (var u = 0; u < unitBtns.length; u++) {
      unitBtns[u].classList.toggle('active', unitBtns[u].getAttribute('data-unit') === formState.priceUnit);
    }
    container.querySelector('#aeUnitBadge').textContent = formState.priceUnit === 'LAKH' ? 'Lakh' : 'CR';
    var priceInputEl = container.querySelector('#aeSoldPrice');
    if (document.activeElement !== priceInputEl && priceInputEl.value !== formState.priceInput) {
      priceInputEl.value = formState.priceInput;
    }

    syncValidationAndHints(container, state);

    // JS COMPANY Live Status Sidebar
    var focusBox = container.querySelector('#aeFocusSummary');
    if (focus && d.strategy) {
      focusBox.innerHTML = '' +
        '<div class="mini-purse-list">' +
          '<div class="mini-purse-row"><span>Purse Left</span><span></span><strong class="mp-rem mono-val">' + esc(C.formatCR(focus.remainingBudget)) + '</strong></div>' +
          '<div class="mini-purse-row"><span>Slots Left to Buy</span><span></span><strong class="mono-val">' + focus.remainingSlots + ' / ' + focus.auctionSlotsTotal + '</strong></div>' +
          '<div class="mini-purse-row"><span>Avg / Remaining Slot</span><span></span><strong class="mono-val text-emerald">' + esc(C.formatCR(d.strategy.avgPerSlotCR)) + '</strong></div>' +
        '</div>';
    }

    container.querySelector('#aeSoldTotalBadge').textContent = d.recentEntries.length + ' Sold';
    var recentEl = container.querySelector('#aeRecentList');
    var recent = d.recentEntries.slice(0, 5);
    if (recent.length === 0) {
      recentEl.innerHTML = '<div class="empty-state-inline">No entries saved yet.</div>';
    } else {
      recentEl.innerHTML = '<div class="mini-sales-list">' + recent.map(function (r) {
        return '' +
          '<div class="mini-sale-row">' +
            '<div>' +
              '<strong>' + esc(r.playerId) + ' &ndash; ' + esc(r.playerName) + '</strong>' +
              '<div class="sub-val">' + esc(r.soldTo) + ' &bull; ' + esc(r.category) + '</div>' +
            '</div>' +
            '<div class="num-col">' +
              '<strong class="mono-val text-gold">' + esc(C.formatCR(r.soldPrice)) + '</strong>' +
              '<div class="sub-val mono-val">' + esc(C.formatLakh(r.soldPrice, true)) + '</div>' +
            '</div>' +
          '</div>';
      }).join('') + '</div>';
    }
  }

  function syncValidationAndHints(container, state) {
    if (!container || !container.querySelector('#auctionEntryShell')) return;
    var C = global.SPL.Currency;
    var UI = global.SPL.UI;
    var esc = UI.esc;
    var d = state.derived;

    var check = validateEntry(state);
    var priceEquivEl = container.querySelector('#aePriceEquivalent');
    var teamHintEl = container.querySelector('#aeTeamHint');
    var advisorEl = container.querySelector('#aeStrategyAdvisor');
    var valBox = container.querySelector('#aeValidationBox');
    var saveBtn = container.querySelector('#aeSaveBtn');
    if (!priceEquivEl || !teamHintEl || !advisorEl || !valBox || !saveBtn) return;

    if (!isNaN(check.priceCR) && check.priceCR > 0) {
      priceEquivEl.classList.remove('hidden');
      priceEquivEl.innerHTML = 'Value: <strong class="text-gold">' + esc(C.formatCR(check.priceCR)) + '</strong> = <strong>' + esc(C.formatLakh(check.priceCR)) + '</strong>';
    } else {
      priceEquivEl.classList.add('hidden');
      priceEquivEl.textContent = '';
    }

    if (check.team) {
      var afterRem = !isNaN(check.priceCR) && check.priceCR > 0
        ? C.subCR(check.team.remainingBudget, check.priceCR)
        : check.team.remainingBudget;
      teamHintEl.innerHTML = 'Squad: <strong>' + check.team.totalSquad + '/' + check.team.squadLimit + '</strong> (' + check.team.remainingSlots + ' open) &bull; Rem After: <strong class="mono-val">' + esc(C.formatCR(afterRem)) + '</strong>';
    } else {
      teamHintEl.textContent = '';
    }

    // Target Plan Advisor (only shows if selected player is in Target Plan)
    if (check.player && check.player.target) {
      var notes = [];
      var advClass = 'ae-advisor ok';
      notes.push('Planned Limit for <strong>' + esc(check.player.playerName) + '</strong>: <strong class="mono-val">' + esc(C.formatDual(check.player.target.maxPriceCR)) + '</strong> (' + esc(check.player.target.priority) + ')');
      if (!isNaN(check.priceCR) && C.cmpCR(check.priceCR, check.player.target.maxPriceCR) > 0) {
        advClass = 'ae-advisor warn';
        notes.push('⚠ Bid is <strong>' + esc(C.formatCR(C.subCR(check.priceCR, check.player.target.maxPriceCR))) + ' ABOVE</strong> your planned max!');
      }
      advisorEl.className = advClass;
      advisorEl.innerHTML = notes.join('<br/>');
    } else {
      advisorEl.className = 'ae-advisor hidden';
      advisorEl.innerHTML = '';
    }

    if (check.errors.length > 0) {
      valBox.className = 'ae-validation-box has-errors';
      valBox.innerHTML = '<ul>' + check.errors.map(function (err) {
        return '<li>' + esc(err) + '</li>';
      }).join('') + '</ul>';
    } else if (check.isValid) {
      valBox.className = 'ae-validation-box is-ready';
      valBox.innerHTML = '✓ Ready to save: <strong>' + esc(check.player.playerId + ' – ' + check.player.playerName) + '</strong> to <strong>' + esc(check.team.teamName) + '</strong> for <strong class="mono-val">' + esc(C.formatDual(check.priceCR)) + '</strong>.';
    } else {
      valBox.className = 'ae-validation-box hidden';
      valBox.innerHTML = '';
    }

    saveBtn.disabled = formState.isSubmitting || !check.isValid;
    saveBtn.textContent = formState.isSubmitting ? 'SAVING...' : 'SAVE AUCTION ENTRY';
  }

  function handleSave(container) {
    if (formState.isSubmitting) return;

    var Store = global.SPL.Store;
    var UI = global.SPL.UI;
    var C = global.SPL.Currency;
    var esc = UI.esc;
    var state = Store.getState();
    var check = validateEntry(state);

    if (!check.isValid) {
      UI.toast(check.errors[0], 'error');
      return;
    }

    var pLabel = check.player.playerId + ' – ' + check.player.playerName + (check.player.village && check.player.village !== '—' ? ' (' + check.player.village + ')' : '');
    var afterRem = C.subCR(check.team.remainingBudget, check.priceCR);

    UI.confirmDialog({
      title: 'Confirm Auction Sale',
      confirmLabel: 'Confirm & Save',
      confirmClass: 'btn-gold',
      bodyHtml:
        '<div class="confirm-summary">' +
          '<div class="cs-row"><span>Player</span><strong>' + esc(pLabel) + '</strong></div>' +
          '<div class="cs-row"><span>Sold To</span><strong class="text-gold">' + esc(check.team.teamName) + '</strong></div>' +
          '<div class="cs-row"><span>Sold Price</span><strong class="mono-val text-gold">' + esc(C.formatDual(check.priceCR)) + '</strong></div>' +
          '<div class="cs-row"><span>Remaining Budget After</span><strong class="mono-val">' + esc(C.formatCR(afterRem)) + '</strong></div>' +
          '<div class="cs-row"><span>Squad After</span><strong class="mono-val">' + (check.team.totalSquad + 1) + ' / ' + check.team.squadLimit + '</strong></div>' +
        '</div>'
    }).then(function (confirmed) {
      if (!confirmed) return;

      var payload = {
        playerId: check.player.playerId,
        soldTo: check.team.teamName,
        soldPrice: check.priceCR,
        requestId: generateRequestId()
      };

      Store.submitAuctionEntry(payload, {
        onOptimistic: function (res) {
          formState.lastStatusMsg = {
            type: 'success',
            text: (res && res.message) || ('Saved: ' + pLabel + ' sold to ' + check.team.teamName)
          };
          UI.toast(formState.lastStatusMsg.text, 'success', 3500);
          resetFormState(container, Store.getState(), false);
        },
        onRollback: function (err) {
          var msg = (err && err.message) ? err.message : 'Google Sheets rejected this entry.';
          formState.lastStatusMsg = { type: 'error', text: msg };
          UI.toast(msg, 'error', 7000);
          syncDynamicParts(container, Store.getState());
        }
      });
    });
  }

  global.SPL = global.SPL || {};
  global.SPL.Pages = global.SPL.Pages || {};
  global.SPL.Pages['auction-entry'] = {
    render: render
  };
})(window);
