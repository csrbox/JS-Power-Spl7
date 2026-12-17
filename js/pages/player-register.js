/**
 * Page 3: Player Pool (Searchable 170+ Players with Quick "+ Target" & "Bid" Actions)
 */
(function (global) {
  'use strict';

  var filterState = {
    search: '',
    category: 'ALL',
    village: 'ALL',
    status: 'ALL' // 'ALL' | 'Available' | 'Targets' | 'Sold'
  };

  var mountedRoot = null;

  function render(container, state) {
    var UI = global.SPL.UI;

    if (!state.hasLoadedOnce && (state.status === 'loading' || state.status === 'idle')) {
      mountedRoot = null;
      container.innerHTML = UI.renderSkeleton();
      return;
    }

    if (mountedRoot !== container || !container.querySelector('#playerRegisterShell')) {
      buildShell(container);
      mountedRoot = container;
    }

    syncTableAndFilters(container, state);
  }

  function buildShell(container) {
    container.innerHTML = '' +
      '<div id="playerRegisterShell" class="page-stack">' +
        '<section class="card">' +
          '<div class="card-head">' +
            '<div>' +
              '<span class="badge badge-gold">PLAYER POOL</span>' +
              '<h2 class="card-title-lg">All Registered Players</h2>' +
            '</div>' +
            '<div class="focus-hero-actions">' +
              '<div id="prSummaryBadges" class="summary-pills"></div>' +
              '<button type="button" id="prImportBtn" class="btn btn-outline-gold btn-sm hidden">Load CSV / Add Player</button>' +
            '</div>' +
          '</div>' +
          '<div class="filters-bar">' +
            '<div class="filter-search-wrap">' +
              '<input type="search" id="prSearch" class="form-control" placeholder="Search Player ID, Name, Category, or Village..." />' +
            '</div>' +
            '<select id="prCategory" class="form-control filter-select"><option value="ALL">All Categories</option></select>' +
            '<select id="prVillage" class="form-control filter-select"><option value="ALL">All Villages</option></select>' +
            '<select id="prStatus" class="form-control filter-select">' +
              '<option value="ALL">All Statuses</option>' +
              '<option value="Available">Available</option>' +
              '<option value="Targets">My Target Plan</option>' +
              '<option value="Sold">Sold</option>' +
            '</select>' +
            '<button type="button" id="prResetBtn" class="btn btn-ghost btn-sm">Clear</button>' +
          '</div>' +
        '</section>' +
        '<section class="card table-card">' +
          '<div id="prResultCount" class="table-meta-bar"></div>' +
          '<div class="table-wrap">' +
            '<table class="data-table">' +
              '<thead>' +
                '<tr>' +
                  '<th>Player ID</th>' +
                  '<th>Player Name</th>' +
                  '<th>Village</th>' +
                  '<th>Category</th>' +
                  '<th class="num-col">Base Price</th>' +
                  '<th>My Target Max</th>' +
                  '<th>Status</th>' +
                  '<th>Sold To</th>' +
                  '<th class="num-col">Sold Price</th>' +
                  '<th class="num-col">Actions</th>' +
                '</tr>' +
              '</thead>' +
              '<tbody id="prTableBody"></tbody>' +
            '</table>' +
          '</div>' +
        '</section>' +
      '</div>';

    var searchEl = container.querySelector('#prSearch');
    var catEl = container.querySelector('#prCategory');
    var vilEl = container.querySelector('#prVillage');
    var statusEl = container.querySelector('#prStatus');
    var resetBtn = container.querySelector('#prResetBtn');
    var importBtn = container.querySelector('#prImportBtn');
    var tbody = container.querySelector('#prTableBody');

    searchEl.value = filterState.search;
    statusEl.value = filterState.status;

    searchEl.addEventListener('input', function () {
      filterState.search = searchEl.value;
      syncTableAndFilters(container, global.SPL.Store.getState());
    });
    catEl.addEventListener('change', function () {
      filterState.category = catEl.value;
      syncTableAndFilters(container, global.SPL.Store.getState());
    });
    vilEl.addEventListener('change', function () {
      filterState.village = vilEl.value;
      syncTableAndFilters(container, global.SPL.Store.getState());
    });
    statusEl.addEventListener('change', function () {
      filterState.status = statusEl.value;
      syncTableAndFilters(container, global.SPL.Store.getState());
    });
    resetBtn.addEventListener('click', function () {
      filterState = { search: '', category: 'ALL', village: 'ALL', status: 'ALL' };
      searchEl.value = '';
      catEl.value = 'ALL';
      vilEl.value = 'ALL';
      statusEl.value = 'ALL';
      syncTableAndFilters(container, global.SPL.Store.getState());
    });
    importBtn.addEventListener('click', global.SPL.UI.openSoloImportModal);

    tbody.addEventListener('click', function (e) {
      var btn = e.target.closest('button[data-target-pid]');
      if (!btn) return;
      var pid = btn.getAttribute('data-target-pid');
      var st = global.SPL.Store.getState();
      var pl = st.derived.players.filter(function (p) { return p.playerId === pid; })[0];
      if (pl) global.SPL.UI.openTargetModal(pl);
    });
  }

  function syncTableAndFilters(container, state) {
    var UI = global.SPL.UI;
    var C = global.SPL.Currency;
    var esc = UI.esc;
    var d = state.derived;

    var importBtn = container.querySelector('#prImportBtn');
    if (importBtn) importBtn.classList.toggle('hidden', state.mode !== 'solo');

    var badgesEl = container.querySelector('#prSummaryBadges');
    badgesEl.innerHTML = '' +
      '<span class="badge badge-slate">Total: <strong>' + d.stats.totalPlayers + '</strong></span>' +
      '<span class="badge badge-emerald">Available: <strong>' + d.stats.unsoldCount + '</strong></span>' +
      '<span class="badge badge-gold">Targets: <strong>' + d.stats.targetCount + '</strong></span>';

    var catEl = container.querySelector('#prCategory');
    catEl.innerHTML = '<option value="ALL">All Categories</option>' +
      d.categories.map(function (c) {
        return '<option value="' + esc(c) + '"' + (filterState.category === c ? ' selected' : '') + '>' + esc(c) + '</option>';
      }).join('');

    var vilEl = container.querySelector('#prVillage');
    vilEl.innerHTML = '<option value="ALL">All Villages</option>' +
      d.villages.map(function (v) {
        return '<option value="' + esc(v) + '"' + (filterState.village === v ? ' selected' : '') + '>' + esc(v) + '</option>';
      }).join('');

    var q = (filterState.search || '').trim().toLowerCase();
    var filtered = d.players.filter(function (p) {
      if (filterState.category !== 'ALL' && p.category !== filterState.category) return false;
      if (filterState.village !== 'ALL' && p.village !== filterState.village) return false;
      if (filterState.status === 'Available' && p.isSold) return false;
      if (filterState.status === 'Sold' && !p.isSold) return false;
      if (filterState.status === 'Targets' && !p.target) return false;
      if (q) {
        var text = (p.playerId + ' ' + p.playerName + ' ' + p.category + ' ' + p.village + ' ' + p.soldTo).toLowerCase();
        if (text.indexOf(q) === -1) return false;
      }
      return true;
    });

    container.querySelector('#prResultCount').textContent =
      'Showing ' + filtered.length + ' of ' + d.players.length + ' players';

    var tbody = container.querySelector('#prTableBody');
    if (d.players.length === 0 && state.mode === 'solo') {
      tbody.innerHTML = '<tr><td colspan="10" class="empty-table-cell">No players loaded yet. Click <strong>Load CSV / Add Player</strong> above to import your 170-player list.</td></tr>';
      return;
    }
    if (filtered.length === 0) {
      tbody.innerHTML = '<tr><td colspan="10" class="empty-table-cell">No players match your current search or filters.</td></tr>';
      return;
    }

    tbody.innerHTML = filtered.map(function (p) {
      var statusBadge = p.isSold
        ? '<span class="badge badge-crimson">Sold</span>'
        : '<span class="badge badge-emerald">Available</span>';

      var targetHtml = p.target
        ? '<span class="badge badge-gold">≤ ' + esc(C.formatCR(p.target.maxPriceCR)) + '</span><div class="sub-val">' + esc(p.target.priority) + '</div>'
        : '<span class="muted-text">—</span>';

      var targetBtnLabel = p.target ? 'Edit Plan' : '+ Target';
      var actionHtml = p.isSold
        ? '<button type="button" class="btn btn-ghost btn-xs" data-target-pid="' + esc(p.playerId) + '">' + targetBtnLabel + '</button>'
        : '<div class="inline-actions">' +
            '<button type="button" class="btn btn-ghost btn-xs" data-target-pid="' + esc(p.playerId) + '">' + targetBtnLabel + '</button>' +
            '<a href="#auction-entry?player=' + encodeURIComponent(p.playerId) + '" class="btn btn-outline-gold btn-xs">Bid</a>' +
          '</div>';

      return '' +
        '<tr>' +
          '<td class="mono-val"><strong>' + esc(p.playerId) + '</strong></td>' +
          '<td><strong>' + esc(p.playerName) + '</strong></td>' +
          '<td>' + esc(p.village) + '</td>' +
          '<td><span class="badge badge-slate">' + esc(p.category) + '</span></td>' +
          '<td class="num-col"><span class="mono-val">' + esc(C.formatCR(p.basePrice)) + '</span><div class="sub-val mono-val">' + esc(C.formatLakh(p.basePrice, true)) + '</div></td>' +
          '<td>' + targetHtml + '</td>' +
          '<td>' + statusBadge + '</td>' +
          '<td>' + (p.isSold ? '<strong>' + esc(p.soldTo) + '</strong>' : '<span class="muted-text">—</span>') + '</td>' +
          '<td class="num-col">' + (p.isSold
            ? '<strong class="mono-val text-gold">' + esc(C.formatCR(p.soldPrice)) + '</strong><div class="sub-val mono-val">' + esc(C.formatLakh(p.soldPrice, true)) + '</div>'
            : '<span class="muted-text">—</span>') + '</td>' +
          '<td class="num-col">' + actionHtml + '</td>' +
        '</tr>';
    }).join('');
  }

  global.SPL = global.SPL || {};
  global.SPL.Pages = global.SPL.Pages || {};
  global.SPL.Pages.players = {
    render: render
  };
})(window);
