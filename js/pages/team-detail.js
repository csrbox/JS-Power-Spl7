/**
 * Page 5: Team Detail / Budget Ledger History
 */
(function (global) {
  'use strict';

  function render(container, state, routeParam) {
    var UI = global.SPL.UI;
    var C = global.SPL.Currency;
    var esc = UI.esc;

    if (!state.hasLoadedOnce && (state.status === 'loading' || state.status === 'idle')) {
      container.innerHTML = UI.renderSkeleton();
      return;
    }

    var d = state.derived;
    if (!d.teams || d.teams.length === 0) {
      container.innerHTML = '<section class="card"><div class="empty-state-inline">No teams configured in Google Sheets.</div></section>';
      return;
    }

    var requestedId = routeParam && routeParam.teamId ? decodeURIComponent(routeParam.teamId) : '';
    var team = (requestedId && d.teamsById[requestedId]) ||
      (requestedId && d.teamsByName[requestedId.toLowerCase()]) ||
      d.focusTeam ||
      d.teams[0];

    var teamSelectorHtml = d.teams.map(function (t) {
      return '<option value="' + esc(t.teamId) + '"' + (t.teamId === team.teamId ? ' selected' : '') + '>' +
        esc(t.teamId + ' — ' + t.teamName) + '</option>';
    }).join('');

    var historyRowsHtml = team.budgetHistory.length === 0
      ? '<tr><td colspan="5" class="empty-table-cell">Opening Budget: ' + esc(C.formatDual(team.totalBudget)) + '</td></tr>'
      : team.budgetHistory.map(function (h) {
        var prefix = h.isFixed ? '' : '#';
        return '' +
          '<tr>' +
          '<td class="mono-val">' + esc(prefix + h.stepLabel) + '</td>' +
          '<td><strong>' + esc((h.isFixed ? '' : h.playerId + ' – ') + h.playerName) + '</strong> <span class="muted-text">(' + esc(h.category) + ')</span></td>' +
          '<td class="num-col mono-val text-amber">-' + esc(C.formatCR(h.price)) + '</td>' +
          '<td class="num-col mono-val">' + esc(C.formatCR(h.spentAfter)) + '</td>' +
          '<td class="num-col"><strong class="mono-val text-gold">' + esc(C.formatCR(h.remainingAfter)) + '</strong></td>' +
          '</tr>';
      }).join('');

    container.innerHTML = '' +
      '<div class="page-stack">' +
      '<section class="card">' +
      '<div class="card-head">' +
      '<div>' +
      '<span class="badge ' + (team.isActive ? 'badge-emerald' : 'badge-crimson') + '">' + esc(team.teamId) + ' &bull; ' + esc(team.teamStatus) + '</span>' +
      '<h2 class="focus-team-title">' + esc(team.teamName) + '</h2>' +
      '</div>' +
      '<div class="team-switch-wrap">' +
      '<label class="form-label-inline" for="tdTeamSelect">Switch Team:</label>' +
      '<select id="tdTeamSelect" class="form-control">' + teamSelectorHtml + '</select>' +
      '</div>' +
      '</div>' +
      '<div class="kpi-grid kpi-grid-4">' +
      '<div class="kpi-tile">' +
      '<span class="kpi-label">Total Budget</span>' +
      '<strong class="kpi-value mono-val">' + esc(C.formatCR(team.totalBudget)) + '</strong>' +
      '<span class="kpi-sub mono-val">' + esc(C.formatLakh(team.totalBudget)) + '</span>' +
      '</div>' +
      '<div class="kpi-tile">' +
      '<span class="kpi-label">Points Spent</span>' +
      '<strong class="kpi-value mono-val text-amber">' + esc(C.formatCR(team.spent)) + '</strong>' +
      '<span class="kpi-sub mono-val">' + esc(C.formatLakh(team.spent)) + ' (' + team.budgetPercentUsed + '%)</span>' +
      '</div>' +
      '<div class="kpi-tile">' +
      '<span class="kpi-label">Remaining Budget</span>' +
      '<strong class="kpi-value mono-val text-gold">' + esc(C.formatCR(team.remainingBudget)) + '</strong>' +
      '<span class="kpi-sub mono-val">' + esc(C.formatLakh(team.remainingBudget)) + '</span>' +
      '</div>' +
      '<div class="kpi-tile">' +
      '<span class="kpi-label">Squad Status</span>' +
      '<strong class="kpi-value mono-val">' + team.totalSquad + ' <span class="kpi-denom">/ ' + team.squadLimit + '</span></strong>' +
      '<span class="kpi-sub">' + team.fixedCount + ' Fixed + ' + team.boughtCount + ' Bought (' + team.remainingSlots + ' open)</span>' +
      '</div>' +
      '</div>' +
      '</section>' +

      '<section class="card table-card">' +
      '<div class="card-head">' +
      '<div>' +
      '<h3 class="card-title">Budget Ledger History</h3>' +
      '<p class="card-sub">Exact CR deduction trail from ' + esc(C.formatCR(team.totalBudget)) + ' opening purse</p>' +
      '</div>' +
      '</div>' +
      '<div class="table-wrap">' +
      '<table class="data-table compact">' +
      '<thead>' +
      '<tr>' +
      '<th>Pick</th>' +
      '<th>Player</th>' +
      '<th class="num-col">Deducted</th>' +
      '<th class="num-col">Cumulative Spent</th>' +
      '<th class="num-col">Remaining Balance</th>' +
      '</tr>' +
      '</thead>' +
      '<tbody>' + historyRowsHtml + '</tbody>' +
      '</table>' +
      '</div>' +
      '</section>' +
      '</div>';

    var sel = container.querySelector('#tdTeamSelect');
    sel.addEventListener('change', function () {
      global.location.hash = '#team-detail/' + encodeURIComponent(sel.value);
    });
  }

  global.SPL = global.SPL || {};
  global.SPL.Pages = global.SPL.Pages || {};
  global.SPL.Pages['team-detail'] = {
    render: render
  };
})(window);
