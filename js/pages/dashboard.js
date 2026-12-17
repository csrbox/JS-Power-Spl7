/**
 * Page 1: Focus Franchise War Room (JS Mavericks / Akshay & Vishwa)
 * - Corner: Total Budget (100 CR) & Fixed Deductions (26 CR)
 * - 3 KPIs: Purse Remaining (74 CR opening auction purse), Players Bought (0 / 12), Avg / Remaining Slot
 * - 14-Slot Visual Squad Board
 * - Remaining Budget Burn-Down Line Chart (with Data Labels)
 */
(function (global) {
  'use strict';

  function render(container, state) {
    var UI = global.SPL.UI;
    var C = global.SPL.Currency;
    var Charts = global.SPL.Charts;
    var esc = UI.esc;

    if (!state.hasLoadedOnce && (state.status === 'loading' || state.status === 'idle')) {
      container.innerHTML = UI.renderSkeleton();
      return;
    }

    var d = state.derived;
    var focus = d.focusTeam;
    var strat = d.strategy;
    var stats = d.stats;

    var soloStartBanner = '';
    if (state.mode === 'solo' && stats.totalPlayers === 0) {
      soloStartBanner = '' +
        '<section class="card solo-welcome-card">' +
          '<div class="solo-welcome-inner">' +
            '<div>' +
              '<span class="badge badge-gold">READY FOR SOLO PLANNING</span>' +
              '<h2 class="card-title-lg">Start Planning Your 14-Player Squad</h2>' +
              '<p class="card-sub">Load your 170-player CSV (or add key players manually) to start setting Max Bid Limits in Player Pool. Want live multi-device sync? Connect Google Sheets anytime in Settings.</p>' +
            '</div>' +
            '<div class="focus-hero-actions">' +
              '<button type="button" class="btn btn-gold" id="dashImportCsvBtn">Load Players (CSV / Add)</button>' +
              '<button type="button" class="btn btn-outline-gold" id="dashOpenSettingsBtn">Connect Google Sheets</button>' +
            '</div>' +
          '</div>' +
        '</section>';
    }

    var warRoomHtml = '';
    if (focus) {
      var fixedHtmlLine = focus.fixedPlayers.map(function (f) {
        var label = f.costCR > 0 ? (f.name + ' (' + C.formatCR(f.costCR) + ')') : f.name;
        return esc(label);
      }).join(' &bull; ');

      warRoomHtml = '' +
        '<section class="focus-hero card">' +
          '<div class="focus-hero-top">' +
            '<div>' +
              '<span class="badge badge-jspower">' + esc(focus.teamName.toUpperCase()) + ' &bull; 14 PLAYERS TOTAL (2 FIXED + 12 TO BUY)</span>' +
              '<h2 class="focus-team-title"><span class="js-power-title">' + esc(focus.teamName) + '</span> War Room</h2>' +
              '<p class="focus-fixed-line">Fixed Players: <strong>' + (fixedHtmlLine || 'Akshay (15.00 CR) &bull; Vishwa (11.00 CR)') + '</strong></p>' +
            '</div>' +
            '<div class="total-budget-corner">' +
              '<span class="tbc-label">TOTAL BUDGET</span>' +
              '<strong class="tbc-value mono-val">' + esc(C.formatCR(focus.totalBudget)) + '</strong>' +
              (focus.fixedCostCR > 0 ? '<span class="tbc-sub mono-val">Fixed: ' + esc(C.formatCR(focus.fixedCostCR)) + '</span>' : '') +
            '</div>' +
          '</div>' +

          '<div class="kpi-grid kpi-grid-3">' +
            '<div class="kpi-tile">' +
              '<span class="kpi-label">Purse Remaining</span>' +
              '<strong class="kpi-value mono-val text-gold">' + esc(C.formatCR(focus.remainingBudget)) + '</strong>' +
              '<span class="kpi-sub mono-val">' + esc(C.formatLakh(focus.remainingBudget)) + ' (Spent ' + esc(C.formatCR(focus.spent)) + ')</span>' +
            '</div>' +
            '<div class="kpi-tile">' +
              '<span class="kpi-label">Players Bought</span>' +
              '<strong class="kpi-value mono-val">' + focus.boughtCount + ' <span class="kpi-denom">/ ' + focus.auctionSlotsTotal + '</span></strong>' +
              '<span class="kpi-sub">Total Squad: ' + focus.totalSquad + ' / ' + focus.squadLimit + ' (' + focus.fixedCount + ' Fixed + ' + focus.boughtCount + ' Bought)</span>' +
            '</div>' +
            '<div class="kpi-tile">' +
              '<span class="kpi-label">Avg / Remaining Slot</span>' +
              '<strong class="kpi-value mono-val text-emerald">' + esc(C.formatCR(strat.avgPerSlotCR)) + '</strong>' +
              '<span class="kpi-sub mono-val">' + esc(C.formatLakh(strat.avgPerSlotCR)) + ' per player (' + focus.remainingSlots + ' left)</span>' +
            '</div>' +
          '</div>' +

          '<div class="focus-progress-strip">' +
            '<div class="cat-progress-track"><div class="cat-progress-fill" style="width:' + focus.budgetPercentUsed + '%"></div></div>' +
          '</div>' +
        '</section>';
    }

    var squadSlotsHtml = '';
    if (focus) {
      var slots = [];
      focus.fixedPlayers.forEach(function (fp, i) {
        slots.push({
          num: i + 1,
          type: 'fixed',
          name: fp.name,
          sub: fp.costCR > 0 ? 'FIXED PLAYER' : 'FIXED • 0 CR Deducted',
          price: C.formatCR(fp.costCR || 0)
        });
      });
      focus.boughtPlayers.forEach(function (bp) {
        slots.push({
          num: slots.length + 1,
          type: 'bought',
          name: bp.playerId + ' – ' + bp.playerName,
          sub: bp.category + (bp.village && bp.village !== '—' ? ' • ' + bp.village : ''),
          price: C.formatCR(bp.soldPrice)
        });
      });
      while (slots.length < focus.squadLimit) {
        slots.push({
          num: slots.length + 1,
          type: 'empty',
          name: 'Open Auction Slot',
          sub: 'Avg Budget: ' + C.formatCR(strat.avgPerSlotCR),
          price: '—'
        });
      }

      squadSlotsHtml = '<div class="squad-14-grid">' + slots.map(function (s) {
        return '' +
          '<div class="squad-slot-card slot-' + s.type + '">' +
            '<div class="slot-top">' +
              '<span class="slot-num mono-val">#' + s.num + '</span>' +
              '<span class="slot-price mono-val">' + esc(s.price) + '</span>' +
            '</div>' +
            '<strong class="slot-name">' + esc(s.name) + '</strong>' +
            '<span class="slot-sub">' + esc(s.sub) + '</span>' +
          '</div>';
      }).join('') + '</div>';
    }

    var burnChartCardHtml = focus ? (
      '<section class="card">' +
        '<div class="card-head">' +
          '<div>' +
            '<h3 class="card-title">Remaining Budget Burn-Down</h3>' +
            '<p class="card-sub">Progression from ' + esc(C.formatCR(focus.totalBudget)) + ' opening budget across fixed &amp; auction picks</p>' +
          '</div>' +
          '<a href="#team-detail/' + encodeURIComponent(focus.teamId) + '" class="btn btn-ghost btn-sm">Budget Ledger &rarr;</a>' +
        '</div>' +
        Charts.renderBudgetBurnChart(focus) +
      '</section>'
    ) : '';

    container.innerHTML = '' +
      '<div class="page-stack">' +
        soloStartBanner +
        warRoomHtml +
        '<section class="card">' +
          '<div class="card-head">' +
            '<div>' +
              '<h3 class="card-title">' + esc(focus ? focus.teamName : 'JS Power') + ' &mdash; 14-Player Squad Board</h3>' +
              '<p class="card-sub">2 Fixed Players + 12 Auction Slots = 14 Total</p>' +
            '</div>' +
            '<a href="#team-detail/' + encodeURIComponent(focus ? focus.teamId : 'T01') + '" class="btn btn-ghost btn-sm">Budget Ledger &rarr;</a>' +
          '</div>' +
          squadSlotsHtml +
        '</section>' +
        burnChartCardHtml +
      '</div>';

    var importBtn = container.querySelector('#dashImportCsvBtn');
    if (importBtn) importBtn.addEventListener('click', UI.openSoloImportModal);

    var settingsBtn = container.querySelector('#dashOpenSettingsBtn');
    if (settingsBtn) settingsBtn.addEventListener('click', UI.openSettingsModal);
  }

  global.SPL = global.SPL || {};
  global.SPL.Pages = global.SPL.Pages || {};
  global.SPL.Pages.dashboard = {
    render: render
  };
})(window);
