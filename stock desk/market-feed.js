(function (global) {
  'use strict';

  const C = global._mscCore;
  const S = C.state;
  const API_KEY = 'd7ukhu1r01qnv95nv8ngd7ukhu1r01qnv95nv8o0';
  const BASE_URL = 'https://finnhub.io/api/v1';

  global.selectTicker = function (sym) {
    if (!C.canRunDesk()) return C.toast('Akses preview terkunci. Verifikasi kode di portal.');
    S.currentSymbol = sym;
    document.getElementById('symbolInput').value = sym;
    C.mountChips();
    global.analyzeStock();
  };

  global.toggleWatchlist = function () {
    if (!C.canRunDesk()) return C.toast('Akses preview terkunci.');
    if (!S.watchlist.includes(S.currentSymbol)) {
      S.watchlist.unshift(S.currentSymbol);
      S.watchlist = S.watchlist.slice(0, 16);
      C.saveWatchlist();
      C.renderWatchlist();
      C.toast(S.currentSymbol + ' ditambahkan ke Watchlist.');
    } else {
      C.toast(S.currentSymbol + ' sudah ada di Watchlist.');
    }
  };

  global.removeWatchlist = function (sym) {
    if (!C.canRunDesk()) return C.toast('Akses preview terkunci.');
    S.watchlist = S.watchlist.filter(function (x) { return x !== sym; });
    C.saveWatchlist();
    C.renderWatchlist();
  };

  global.setChartInterval = function (iv) {
    if (!C.canRunDesk()) return C.toast('Akses preview terkunci.');
    S.currentInterval = iv;
    document.querySelectorAll('.tf-btn').forEach(function (b) {
      b.classList.toggle('active', b.dataset.iv === iv);
    });
    loadTradingView(S.currentSymbol, iv);
  };

  global.toggleAutoRefresh = function () {
    if (!C.canRunDesk()) return C.toast('Akses preview terkunci.');
    const btn = document.getElementById('autoBtn');
    const stateEl = document.getElementById('autoRefreshState');
    if (S.autoTimer) {
      clearInterval(S.autoTimer);
      S.autoTimer = null;
      stateEl.textContent = 'OFF';
      btn.textContent = 'Auto 60s';
      C.toast('Auto-refresh dimatikan.');
    } else {
      S.autoTimer = setInterval(function () { global.analyzeStock(true); }, 60000);
      stateEl.textContent = '60s';
      btn.textContent = 'Stop';
      C.toast('Auto-refresh 60s aktif.');
    }
  };

  global.analyzeStock = async function (silent) {
    if (!C.canRunDesk()) {
      if (!silent) C.toast('Akses terkunci. Login & verifikasi kode di portal.');
      return;
    }
    const symbol = (document.getElementById('symbolInput').value || 'AAPL').trim().toUpperCase();
    S.currentSymbol = symbol;
    C.mountChips();

    if (!silent) document.getElementById('loader').style.display = 'flex';
    try {
      const today = new Date().toISOString().split('T')[0];
      const lastWeek = new Date(Date.now() - 14 * 86400000).toISOString().split('T')[0];

      const [quote, profile, metricData, recData, newsData] = await Promise.all([
        fetch(BASE_URL + '/quote?symbol=' + encodeURIComponent(symbol) + '&token=' + API_KEY).then(function (r) { return r.json(); }),
        fetch(BASE_URL + '/stock/profile2?symbol=' + encodeURIComponent(symbol) + '&token=' + API_KEY).then(function (r) { return r.json(); }),
        fetch(BASE_URL + '/stock/metric?symbol=' + encodeURIComponent(symbol) + '&metric=all&token=' + API_KEY).then(function (r) { return r.json(); }),
        fetch(BASE_URL + '/stock/recommendation?symbol=' + encodeURIComponent(symbol) + '&token=' + API_KEY).then(function (r) { return r.json(); }),
        fetch(BASE_URL + '/company-news?symbol=' + encodeURIComponent(symbol) + '&from=' + lastWeek + '&to=' + today + '&token=' + API_KEY).then(function (r) { return r.json(); })
      ]);

      if (!quote || !quote.c) throw new Error('Ticker tidak ditemukan atau limit API tercapai.');

      S.lastQuote = quote;
      S.lastMetrics = (metricData && metricData.metric) ? metricData.metric : {};
      S.lastRecs = Array.isArray(recData) ? recData : [];

      updateTicker(symbol, profile || {}, quote);
      updateFundamentals(S.lastMetrics);
      updateRecommendations(S.lastRecs);
      updateNews(Array.isArray(newsData) ? newsData : []);
      computeQuantEdge(quote, S.lastMetrics, S.lastRecs);
      global.recalcSizer();
      loadTradingView(symbol, S.currentInterval);

      document.getElementById('lastSyncTime').textContent = new Date().toLocaleTimeString('id-ID');
    } catch (err) {
      C.toast(err.message || 'Gagal memuat data saham.');
    } finally {
      document.getElementById('loader').style.display = 'none';
    }
  };

  function updateTicker(symbol, profile, quote) {
    document.getElementById('exchangeInfo').textContent = profile.exchange || 'GLOBAL';
    document.getElementById('companyName').textContent = profile.name || symbol;
    const isPos = Number(quote.d) >= 0;

    const priceEl = document.getElementById('currentPrice');
    priceEl.textContent = C.fmtNum(quote.c);
    priceEl.className = 'ticker-price ' + (isPos ? 'text-green' : 'text-red');

    const chgEl = document.getElementById('priceChange');
    chgEl.textContent = (isPos ? '+' : '') + C.fmtNum(quote.d) + ' (' + (isPos ? '+' : '') + C.fmtNum(quote.dp) + '%)';
    chgEl.className = 'ticker-meta ' + (isPos ? 'text-green' : 'text-red');

    const pill = document.getElementById('trendPill');
    pill.className = 'pill ' + (isPos ? 'pill-up' : 'pill-down');
    pill.textContent = isPos ? 'BULLISH' : 'BEARISH';
  }

  function updateFundamentals(m) {
    const capRaw = m.marketCapitalization ? m.marketCapitalization * 1e6 : 0;
    document.getElementById('mktCap').textContent = C.fmtBig(capRaw);
    document.getElementById('peRatio').textContent = C.fmtNum(m.peBasicExclExtraTTM);
    document.getElementById('eps').textContent = C.fmtNum(m.epsBasicExclExtraItemsTTM);
    document.getElementById('beta').textContent = C.fmtNum(m.beta);
    document.getElementById('divYield').textContent = m.dividendYieldIndicatedAnnual ? C.fmtNum(m.dividendYieldIndicatedAnnual) + '%' : '-';
    document.getElementById('profitMargin').textContent = typeof m.netProfitMarginTTM === 'number' ? C.fmtNum(m.netProfitMarginTTM * 100) + '%' : '-';
    document.getElementById('roe').textContent = typeof m.roeTTM === 'number' ? C.fmtNum(m.roeTTM) + '%' : '-';
    document.getElementById('deRatio').textContent = typeof m['totalDebt/totalEquityQuarterly'] === 'number' ? C.fmtNum(m['totalDebt/totalEquityQuarterly']) : '-';

    document.getElementById('high52').textContent = C.fmtNum(m['52WeekHigh']);
    document.getElementById('low52').textContent = C.fmtNum(m['52WeekLow']);
  }

  function updateRecommendations(recs) {
    const latest = recs[0] || {};
    document.getElementById('rec-strongBuy').textContent = latest.strongBuy ?? '-';
    document.getElementById('rec-buy').textContent = latest.buy ?? '-';
    document.getElementById('rec-hold').textContent = latest.hold ?? '-';
    document.getElementById('rec-sell').textContent = (latest.sell ?? 0) + (latest.strongSell ?? 0);
  }

  function computeQuantEdge(quote, m, recs) {
    const price = quote.c;
    const high52 = m['52WeekHigh'] || price * 1.15;
    const low52 = m['52WeekLow'] || price * 0.75;
    const range = Math.max(0.01, high52 - low52);
    const pos52 = Math.max(0, Math.min(100, ((price - low52) / range) * 100));

    const eps = m.epsBasicExclExtraItemsTTM;
    const fairValue = (typeof eps === 'number' && eps > 0) ? eps * 18 : price * 0.92;
    const mos = ((fairValue - price) / fairValue) * 100;

    const beta = typeof m.beta === 'number' ? m.beta : 1.0;
    const stopPct = Math.max(3, Math.min(18, beta * 5.5));
    const stopPrice = price * (1 - stopPct / 100);
    document.getElementById('stopPctInput').value = stopPct.toFixed(1);

    const latest = recs[0] || {};
    const totalRec = (latest.strongBuy || 0) + (latest.buy || 0) + (latest.hold || 0) + (latest.sell || 0) + (latest.strongSell || 0);
    const buyRatio = totalRec ? (((latest.strongBuy || 0) * 1.5 + (latest.buy || 0)) / (totalRec * 1.5)) : 0.5;
    const marginScore = Math.max(0, Math.min(100, 50 + mos * 1.2));
    const edgeScore = Math.round(buyRatio * 45 + marginScore * 0.35 + (100 - pos52) * 0.2);

    document.getElementById('qEdge').textContent = edgeScore + '/100';
    document.getElementById('qPos52').textContent = pos52.toFixed(0) + '%';

    const mosEl = document.getElementById('qMos');
    mosEl.textContent = (mos >= 0 ? '+' : '') + mos.toFixed(1) + '%';
    mosEl.className = 'q-v ' + (mos >= 10 ? 'text-green' : mos <= -20 ? 'text-red' : 'text-gold');

    const riskEl = document.getElementById('qRisk');
    if (beta <= 0.9) { riskEl.textContent = 'LOW'; riskEl.className = 'q-v text-green'; }
    else if (beta <= 1.35) { riskEl.textContent = 'MOD'; riskEl.className = 'q-v text-gold'; }
    else { riskEl.textContent = 'HIGH'; riskEl.className = 'q-v text-red'; }

    document.getElementById('quantRegime').textContent = edgeScore >= 65 ? 'EDGE ACCUMULATION' : edgeScore >= 45 ? 'SELECTIVE' : 'DEFENSIVE';
    document.getElementById('fairValue').textContent = C.fmtNum(fairValue);
    document.getElementById('stopLevel').textContent = C.fmtNum(stopPrice);

    const pe = m.peBasicExclExtraTTM;
    const valNote = typeof pe === 'number'
      ? (pe < 16 ? 'Valuasi relatif diskon (P/E rendah).' : pe > 32 ? 'Valuasi premium (P/E tinggi).' : 'Valuasi moderat.')
      : 'P/E belum tersedia.';
    document.getElementById('analysisText').textContent =
      'Edge Score ' + edgeScore + '/100, posisi 52W ' + pos52.toFixed(0) + '%, estimasi Margin of Safety ' + (mos >= 0 ? '+' : '') + mos.toFixed(1) + '% vs anchor 18x EPS. ' + valNote;
  }

  global.recalcSizer = function () {
    const cap = parseFloat(document.getElementById('capInput').value) || 0;
    const riskPct = parseFloat(document.getElementById('riskInput').value) || 0;
    const stopPct = Math.max(0.5, parseFloat(document.getElementById('stopPctInput').value) || 5);
    const maxRisk = cap * (riskPct / 100);
    const price = (S.lastQuote && S.lastQuote.c) ? S.lastQuote.c : 0;
    const notional = maxRisk / (stopPct / 100);
    const shares = price > 0 ? notional / price : 0;

    document.getElementById('sizerRiskUsd').textContent = '$' + maxRisk.toFixed(2);
    document.getElementById('sizerNotional').textContent = '$' + notional.toFixed(2);
    document.getElementById('sizerShares').textContent = shares.toFixed(2) + ' SHS';
  };

  function updateNews(newsList) {
    const container = document.getElementById('newsContainer');
    if (!newsList.length) {
      container.innerHTML = '<div style="padding:14px; color:var(--text-muted); font-family:var(--font-mono); font-size:0.66rem;">Tidak ada berita terbaru.</div>';
      return;
    }
    container.innerHTML = newsList.slice(0, 6).map(function (item) {
      const dt = new Date((item.datetime || 0) * 1000).toLocaleDateString('id-ID');
      return '<div class="news-item" onclick="window.open(\'' + item.url + '\', \'_blank\', \'noopener\')">' +
        '<div class="news-headline">' + (item.headline || '') + '</div>' +
        '<div class="news-meta"><span>' + (item.source || 'WIRE') + '</span><span>' + dt + '</span></div>' +
        '</div>';
    }).join('');
  }

  global.copyBrief = function () {
    if (!C.canRunDesk()) return C.toast('Akses preview terkunci.');
    if (!S.lastQuote) return;
    const txt = [
      'MARGIN SAFETY CAPITAL — ' + S.currentSymbol,
      'Price: ' + C.fmtNum(S.lastQuote.c) + ' (' + (S.lastQuote.dp >= 0 ? '+' : '') + C.fmtNum(S.lastQuote.dp) + '%)',
      'Edge: ' + document.getElementById('qEdge').textContent + ' | MoS: ' + document.getElementById('qMos').textContent,
      'Fair Value Est: ' + document.getElementById('fairValue').textContent + ' | Stop: ' + document.getElementById('stopLevel').textContent
    ].join('\n');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt);
    }
    C.toast('Ringkasan kuantitatif disalin.');
  };

  function loadTradingView(symbol, interval) {
    if (!C.canRunDesk()) return;
    const el = document.getElementById('tv_chart_container');
    el.innerHTML = '';
    if (typeof TradingView === 'undefined') return;
    new TradingView.widget({
      autosize: true,
      symbol: symbol,
      interval: interval || 'D',
      timezone: 'Etc/UTC',
      theme: 'dark',
      style: '1',
      locale: 'en',
      enable_publishing: false,
      save_image: false,
      container_id: 'tv_chart_container',
      backgroundColor: '#000000',
      gridLineColor: '#15181e',
      overrides: {
        'paneProperties.background': '#000000',
        'mainSeriesProperties.candleStyle.wickUpColor': '#18b877',
        'mainSeriesProperties.candleStyle.wickDownColor': '#d9485f',
        'mainSeriesProperties.candleStyle.upColor': '#000000',
        'mainSeriesProperties.candleStyle.downColor': '#d9485f',
        'mainSeriesProperties.candleStyle.borderUpColor': '#18b877',
        'mainSeriesProperties.candleStyle.borderDownColor': '#d9485f'
      }
    });
  }
})(window);
