(function (global) {
  'use strict';

  const WATCHLIST_KEY = 'msc_stock_watchlist_v1';
  const QUICK_TICKERS = ['AAPL', 'MSFT', 'NVDA', 'GOOGL', 'AMZN', 'META', 'TSLA', 'BRK.B'];

  const state = {
    currentSymbol: 'AAPL',
    currentInterval: 'D',
    lastQuote: null,
    lastMetrics: null,
    lastRecs: null,
    autoTimer: null,
    watchlist: loadWatchlist(),
    isAuthorized: false,
    isPreviewOnly: false
  };

  function canRunDesk() {
    return state.isAuthorized === true && state.isPreviewOnly === false;
  }

  function applyDeskLockState() {
    const appEl = document.getElementById('app-container');
    if (!appEl) return;
    const unlocked = canRunDesk();
    appEl.classList.toggle('desk-locked', !unlocked);
    document.querySelectorAll('.desk-action').forEach(function (el) {
      el.disabled = !unlocked;
    });
    if (!unlocked && state.autoTimer) {
      clearInterval(state.autoTimer);
      state.autoTimer = null;
      document.getElementById('autoRefreshState').textContent = 'OFF';
      document.getElementById('autoBtn').textContent = 'Auto 60s';
    }
  }

  function loadWatchlist() {
    try {
      const raw = JSON.parse(localStorage.getItem(WATCHLIST_KEY) || 'null');
      return Array.isArray(raw) && raw.length ? raw : ['AAPL', 'NVDA', 'MSFT'];
    } catch (_) {
      return ['AAPL', 'NVDA', 'MSFT'];
    }
  }

  function saveWatchlist() {
    try {
      localStorage.setItem(WATCHLIST_KEY, JSON.stringify(state.watchlist));
    } catch (_) {}
  }

  function toast(msg) {
    const stack = document.getElementById('toastStack');
    if (!stack) return;
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    stack.appendChild(el);
    setTimeout(function () { el.remove(); }, 3000);
  }

  function fmtNum(n) {
    return (typeof n === 'number' && !Number.isNaN(n))
      ? n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      : '-';
  }

  function fmtBig(n) {
    if (!n || Number.isNaN(n)) return '-';
    if (n >= 1e12) return (n / 1e12).toFixed(2) + 'T';
    if (n >= 1e9) return (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return (n / 1e6).toFixed(2) + 'M';
    return Number(n).toLocaleString('en-US');
  }

  function mountChips() {
    const row = document.getElementById('chipsRow');
    if (!row) return;
    row.innerHTML = QUICK_TICKERS.map(function (t) {
      return '<button type="button" class="chip desk-action ' + (t === state.currentSymbol ? 'active' : '') + '" onclick="selectTicker(\'' + t + '\')">' + t + '</button>';
    }).join('');
    applyDeskLockState();
  }

  function renderWatchlist() {
    const countEl = document.getElementById('wlCount');
    const gridEl = document.getElementById('watchlistGrid');
    if (!countEl || !gridEl) return;
    countEl.textContent = String(state.watchlist.length);
    gridEl.innerHTML = state.watchlist.map(function (sym) {
      return '<div class="wl-chip">' +
        '<button type="button" class="desk-action" onclick="selectTicker(\'' + sym + '\')"><strong>' + sym + '</strong></button>' +
        '<button type="button" class="desk-action" style="color:var(--text-muted);" onclick="removeWatchlist(\'' + sym + '\')" title="Hapus">&times;</button>' +
        '</div>';
    }).join('');
    applyDeskLockState();
  }

  global._mscCore = {
    state: state,
    canRunDesk: canRunDesk,
    applyDeskLockState: applyDeskLockState,
    saveWatchlist: saveWatchlist,
    toast: toast,
    fmtNum: fmtNum,
    fmtBig: fmtBig,
    mountChips: mountChips,
    renderWatchlist: renderWatchlist
  };
})(window);
