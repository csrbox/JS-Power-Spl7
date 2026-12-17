/**
 * Page 4: Other Teams / All-Team Comparison
 * Shows Total Squad, Points Spent, Remaining Budget, Remaining Slots, Avg/Rem Slot & Category Mix
 */
(function (global) {
  'use strict';

  var sortState = {
    key: 'teamId', // 'teamId' | 'teamName' | 'spent' | 'remainingBudget' | 'avgPerSlotCR' | 'totalSquad'
    dir: 'asc'
  };

  function sortTeams(teams) {
    var copy = teams.slice();
    var k = sortState.key;
    var mult = sortState.dir === 'asc' ? 1 : -1;

    copy.sort(function (a, b) {
      var va = a[k];
      var vb = b[k];
      if (typeof va === 'number' && typeof vb === 'number') {
        return (va - vb) * mult;
      }
      return String(va || '').localeCompare(String(vb || ''), undefined, { numeric: true, sensitivity: 'base' }) * mult;
    });
    return copy;
  }

  function render(container, state) {
    var UI = global.SPL.UI;
    var C = global.SPL.Currency;
    var esc = UI.esc;

    if (!state.hasLoadedOnce && (state.status === 'loading' || state.status === 'idle')) {
      container.innerHTML = UI.renderSkeleton();
      return;
    }

    var d = state.derived;
    var teams = sortTeams(d.teams);
    var focusName = String((global.SPL_CONFIG && global.SPL_CONFIG.FOCUS_TEAM_NAME) || 'JS Power').toLowerCase();

    var rowsHtml = teams.length === 0
      ? '<tr><td colspan="7" class="empty-table-cell">No teams found in Teams sheet.</td></tr>'
      : teams.map(function (t) {
          var isFocus = t.teamName.toLowerCase() === focusName;
          var catKeys = Object.keys(t.categoryCounts);
          var catHtml = catKeys.length === 0
            ? '<span class="muted-text">None yet</span>'
            : catKeys.map(function (ck) {
                return '<span class="badge badge-slate-xs">' + esc(ck) + ': ' + t.categoryCounts[ck] + '</span>';
              }).join(' ');

          var realFixedNames = t.fixedPlayers.filter(function (fp) {
            return !/^\d+$/.test(fp.name);
          }).map(function (fp) { return fp.name; });
          var fixedTip = realFixedNames.length > 0
            ? realFixedNames.join(', ')
            : (t.fixedCount + ' Fixed Players');
          var avgHtml = t.remainingSlots > 0
            ? '<strong class="mono-val text-emerald">' + esc(C.formatCR(t.avgPerSlotCR)) + '</strong><div class="sub-val mono-val">' + esc(C.formatLakh(t.avgPerSlotCR, true)) + '</div>'
            : '<span class="muted-text">—</span>';

          return '' +
            '<tr class="clickable-row' + (isFocus ? ' row-focus' : '') + '" data-team-id="' + esc(t.teamId) + '">' +
              '<td class="mono-val">' + esc(t.teamId) + '</td>' +
              '<td>' +
                '<div class="team-name-cell">' +
                  '<strong class="' + (isFocus ? 'js-power-name' : '') + '">' + esc(t.teamName) + '</strong>' +
                  (isFocus ? ' <span class="badge badge-jspower-xs">FOCUS</span>' : '') +
                '</div>' +
                '<div class="sub-val">' + esc(fixedTip || 'No fixed players') + '</div>' +
              '</td>' +
              '<td class="num-col"><strong class="mono-val">' + t.totalSquad + ' / ' + t.squadLimit + '</strong></td>' +
              '<td class="num-col"><strong class="mono-val text-gold">' + esc(C.formatCR(t.remainingBudget)) + '</strong><div class="sub-val mono-val">Spent: ' + esc(C.formatCR(t.spent)) + '</div></td>' +
              '<td class="num-col">' + avgHtml + '</td>' +
              '<td class="num-col"><span class="badge ' + (t.remainingSlots === 0 ? 'badge-crimson' : 'badge-emerald') + '">' + t.remainingSlots + ' open</span></td>' +
              '<td><div class="cat-mini-wrap">' + catHtml + '</div></td>' +
            '</tr>';
        }).join('');

    container.innerHTML = '' +
      '<div class="page-stack">' +
        '<section class="card">' +
          '<div class="card-head">' +
            '<div>' +
              '<span class="badge badge-gold">LIVE STANDINGS</span>' +
              '<h2 class="card-title-lg">All-Team Comparison (' + d.teams.length + ' Teams)</h2>' +
            '</div>' +
            '<div class="sort-controls">' +
              '<label class="form-label-inline" for="tcSortSelect">Sort by:</label>' +
              '<select id="tcSortSelect" class="form-control form-control-sm">' +
                '<option value="teamId:asc"' + (sortState.key === 'teamId' ? ' selected' : '') + '>Team ID (Default)</option>' +
                '<option value="remainingBudget:desc"' + (sortState.key === 'remainingBudget' && sortState.dir === 'desc' ? ' selected' : '') + '>Highest Remaining Budget</option>' +
                '<option value="avgPerSlotCR:desc"' + (sortState.key === 'avgPerSlotCR' && sortState.dir === 'desc' ? ' selected' : '') + '>Highest Avg / Rem Slot</option>' +
                '<option value="spent:desc"' + (sortState.key === 'spent' && sortState.dir === 'desc' ? ' selected' : '') + '>Highest Spent</option>' +
                '<option value="totalSquad:desc"' + (sortState.key === 'totalSquad' && sortState.dir === 'desc' ? ' selected' : '') + '>Largest Squad</option>' +
                '<option value="teamName:asc"' + (sortState.key === 'teamName' ? ' selected' : '') + '>Team Name (A–Z)</option>' +
              '</select>' +
            '</div>' +
          '</div>' +
          '<div class="table-wrap">' +
            '<table class="data-table">' +
              '<thead>' +
                '<tr>' +
                  '<th>ID</th>' +
                  '<th>Franchise</th>' +
                  '<th class="num-col">Total Squad</th>' +
                  '<th class="num-col">Remaining Budget</th>' +
                  '<th class="num-col">Avg / Rem Slot</th>' +
                  '<th class="num-col">Remaining Slots</th>' +
                  '<th>Category Distribution</th>' +
                '</tr>' +
              '</thead>' +
              '<tbody>' + rowsHtml + '</tbody>' +
            '</table>' +
          '</div>' +
        '</section>' +
      '</div>';

    var sortSelect = container.querySelector('#tcSortSelect');
    sortSelect.addEventListener('change', function () {
      var parts = sortSelect.value.split(':');
      sortState.key = parts[0];
      sortState.dir = parts[1] || 'asc';
      render(container, global.SPL.Store.getState());
    });

    var clickables = container.querySelectorAll('[data-team-id]');
    for (var i = 0; i < clickables.length; i++) {
      clickables[i].addEventListener('click', function () {
        var tid = this.getAttribute('data-team-id');
        if (tid) global.location.hash = '#team-detail/' + encodeURIComponent(tid);
      });
    }
  }

  global.SPL = global.SPL || {};
  global.SPL.Pages = global.SPL.Pages || {};
  global.SPL.Pages.teams = {
    render: render
  };
})(window);
