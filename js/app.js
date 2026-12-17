/**
 * Main Application Controller & Hash Router
 */
(function (global) {
  'use strict';

  var currentRoute = { page: 'dashboard', param: null };

  function parseHash() {
    var raw = (global.location.hash || '#dashboard').replace(/^#/, '');
    var qIdx = raw.indexOf('?');
    var pathPart = qIdx !== -1 ? raw.slice(0, qIdx) : raw;
    var queryPart = qIdx !== -1 ? raw.slice(qIdx + 1) : '';

    var segments = pathPart.split('/').filter(Boolean);
    var page = segments[0] || 'dashboard';
    var validPages = ['dashboard', 'auction-entry', 'players', 'teams', 'team-detail'];
    if (validPages.indexOf(page) === -1) page = 'dashboard';

    var param = {};
    if (page === 'team-detail' && segments[1]) {
      param.teamId = segments[1];
    }
    if (queryPart) {
      queryPart.split('&').forEach(function (kv) {
        var pair = kv.split('=');
        if (pair[0] === 'player' && pair[1]) {
          param.playerId = decodeURIComponent(pair[1]);
        }
      });
    }

    return { page: page, param: param };
  }

  function updateActiveNav(page) {
    if (document.body) {
      document.body.setAttribute('data-page', page);
    }
    var navItems = document.querySelectorAll('[data-route]');
    for (var i = 0; i < navItems.length; i++) {
      navItems[i].classList.toggle('active', navItems[i].getAttribute('data-route') === page);
    }
  }

  function closeMobileDrawer() {
    var sidebar = document.getElementById('sidebar');
    var backdrop = document.getElementById('sidebarBackdrop');
    if (sidebar) sidebar.classList.remove('open');
    if (backdrop) backdrop.classList.remove('open');
  }

  function renderCurrentRoute(state) {
    var container = document.getElementById('pageContent');
    if (!container) return;

    var Pages = global.SPL.Pages || {};
    var pageModule = Pages[currentRoute.page] || Pages.dashboard;
    if (pageModule && typeof pageModule.render === 'function') {
      pageModule.render(container, state, currentRoute.param);
    }

    // Clear one-time query param from auction-entry after consuming it
    if (currentRoute.page === 'auction-entry' && currentRoute.param && currentRoute.param.playerId) {
      currentRoute.param.playerId = null;
    }

    // Bind unconfigured button if present
    var setupBtn = container.querySelector('#unconfiguredOpenSettingsBtn');
    if (setupBtn) {
      setupBtn.addEventListener('click', global.SPL.UI.openSettingsModal);
    }
  }

  var transitionTimer = null;

  function triggerPageTransition() {
    var container = document.getElementById('pageContent');
    if (!container) return;
    if (transitionTimer) clearTimeout(transitionTimer);
    container.classList.remove('page-enter');
    void container.offsetWidth;
    container.classList.add('page-enter');
    transitionTimer = setTimeout(function () {
      container.classList.remove('page-enter');
    }, 380);
  }

  function onRouteChange() {
    currentRoute = parseHash();
    updateActiveNav(currentRoute.page);
    closeMobileDrawer();
    renderCurrentRoute(global.SPL.Store.getState());
    triggerPageTransition();
  }

  function init() {
    var Store = global.SPL.Store;
    var UI = global.SPL.UI;

    // Bind global UI buttons
    var mobileMenuBtn = document.getElementById('mobileMenuBtn');
    var sidebarCloseBtn = document.getElementById('sidebarCloseBtn');
    var sidebarBackdrop = document.getElementById('sidebarBackdrop');
    var openSettingsBtn = document.getElementById('openSettingsBtn');
    var manualSyncBtn = document.getElementById('manualSyncBtn');
    var globalBanner = document.getElementById('globalBanner');

    if (mobileMenuBtn) {
      mobileMenuBtn.addEventListener('click', function () {
        document.getElementById('sidebar').classList.add('open');
        document.getElementById('sidebarBackdrop').classList.add('open');
      });
    }
    if (sidebarCloseBtn) sidebarCloseBtn.addEventListener('click', closeMobileDrawer);
    if (sidebarBackdrop) sidebarBackdrop.addEventListener('click', closeMobileDrawer);
    if (openSettingsBtn) openSettingsBtn.addEventListener('click', UI.openSettingsModal);
    if (manualSyncBtn) {
      manualSyncBtn.addEventListener('click', function () {
        if (!global.SPL.Api.getApiUrl()) {
          UI.openSettingsModal();
          return;
        }
        Store.refresh({ force: true }).then(function (st) {
          if (st && st.status === 'connected') {
            UI.toast('Synced latest data from Google Sheets.', 'success', 2500);
          }
        });
      });
    }
    if (globalBanner) {
      globalBanner.addEventListener('click', function (e) {
        if (e.target && e.target.getAttribute('data-action') === 'retry-sync') {
          Store.refresh({ force: true });
        }
      });
    }

    // Subscribe to store updates (only re-render DOM when data actually changed)
    Store.subscribe(function (state) {
      UI.updateConnectionUI(state);
      if (state.needsRender !== false) {
        renderCurrentRoute(state);
      }
    });

    global.addEventListener('hashchange', onRouteChange);
    currentRoute = parseHash();
    updateActiveNav(currentRoute.page);
    triggerPageTransition();

    // Initial load & start 3-5s live polling
    Store.refresh({ force: true });
    Store.startPolling();
  }

  document.addEventListener('DOMContentLoaded', init);
})(window);
