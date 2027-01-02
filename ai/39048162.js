(function (global) {
    'use strict';

    var BINANCE_BASE = 'https://api.binance.com/api/v3';
    var ALL_TIMEFRAMES = ['M1', 'M2', 'M3', 'M5', 'M15', 'M30', 'M45', 'H1', 'H2', 'H4', 'D1'];

    var TF_SPEC = {
        M1:  { base: '1m',  group: 1, weight: 0.45, label: 'native 1m' },
        M2:  { base: '1m',  group: 2, weight: 0.55, label: 'synth 2x1m' },
        M3:  { base: '3m',  group: 1, weight: 0.65, label: 'native 3m' },
        M5:  { base: '5m',  group: 1, weight: 0.80, label: 'native 5m' },
        M15: { base: '15m', group: 1, weight: 1.00, label: 'native 15m' },
        M30: { base: '30m', group: 1, weight: 1.15, label: 'native 30m' },
        M45: { base: '15m', group: 3, weight: 1.25, label: 'synth 3x15m' },
        H1:  { base: '1h',  group: 1, weight: 1.45, label: 'native 1h' },
        H2:  { base: '1h',  group: 2, weight: 1.60, label: 'synth 2x1h' },
        H4:  { base: '4h',  group: 1, weight: 1.95, label: 'native 4h' },
        D1:  { base: '1d',  group: 1, weight: 2.30, label: 'native 1d' }
    };

    var klineCache = new Map();
    var CACHE_TTL_MS = 12000;

    function normalizeSymbol(pair) {
        var clean = String(pair || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
        if (!clean) return 'BTCUSDT';
        if (!clean.endsWith('USDT') && !clean.endsWith('BUSD') && !clean.endsWith('FDUSD')) clean += 'USDT';
        return clean;
    }

    function aggregateCandles(rawKlines, groupSize) {
        if (!Array.isArray(rawKlines) || !rawKlines.length) return [];
        if (groupSize <= 1) return rawKlines;
        var out = [];
        for (var i = 0; i + groupSize <= rawKlines.length; i += groupSize) {
            var chunk = rawKlines.slice(i, i + groupSize);
            var open = parseFloat(chunk[0][1]);
            var high = -Infinity;
            var low = Infinity;
            var close = parseFloat(chunk[chunk.length - 1][4]);
            var volume = 0;
            var quoteVol = 0;
            for (var j = 0; j < chunk.length; j++) {
                var h = parseFloat(chunk[j][2]);
                var l = parseFloat(chunk[j][3]);
                var v = parseFloat(chunk[j][5]);
                var qv = parseFloat(chunk[j][7] || 0);
                if (h > high) high = h;
                if (l < low) low = l;
                volume += isNaN(v) ? 0 : v;
                quoteVol += isNaN(qv) ? 0 : qv;
            }
            out.push([chunk[0][0], String(open), String(high), String(low), String(close), String(volume), chunk[chunk.length - 1][6], String(quoteVol)]);
        }
        return out;
    }

    async function fetchKlinesCached(symbol, interval, limit) {
        var key = symbol + ':' + interval + ':' + limit;
        var now = Date.now();
        var hit = klineCache.get(key);
        if (hit && (now - hit.ts) < CACHE_TTL_MS) return hit.data;
        var url = BINANCE_BASE + '/klines?symbol=' + encodeURIComponent(symbol) + '&interval=' + encodeURIComponent(interval) + '&limit=' + limit;
        var res = await fetch(url);
        if (!res.ok) throw new Error('Kline error ' + res.status);
        var data = await res.json();
        klineCache.set(key, { ts: now, data: data });
        return data;
    }

    function calcEMAArray(values, period) {
        if (!values.length) return [];
        var k = 2 / (period + 1);
        var arr = [values[0]];
        for (var i = 1; i < values.length; i++) arr.push(values[i] * k + arr[i - 1] * (1 - k));
        return arr;
    }

    function calcRSIWilder(closes, period) {
        period = period || 14;
        if (closes.length <= period) return 50;
        var gains = 0, losses = 0;
        for (var i = 1; i <= period; i++) {
            var d = closes[i] - closes[i - 1];
            if (d >= 0) gains += d; else losses -= d;
        }
        var avgGain = gains / period;
        var avgLoss = losses / period;
        for (var j = period + 1; j < closes.length; j++) {
            var diff = closes[j] - closes[j - 1];
            avgGain = (avgGain * (period - 1) + (diff > 0 ? diff : 0)) / period;
            avgLoss = (avgLoss * (period - 1) + (diff < 0 ? -diff : 0)) / period;
        }
        if (avgLoss === 0) return 100;
        return 100 - (100 / (1 + (avgGain / avgLoss)));
    }

    function calcMACD(closes) {
        if (closes.length < 35) return { macd: 0, signal: 0, hist: 0 };
        var ema12 = calcEMAArray(closes, 12);
        var ema26 = calcEMAArray(closes, 26);
        var macdLine = closes.map(function (_, i) { return ema12[i] - ema26[i]; });
        var signalLine = calcEMAArray(macdLine, 9);
        var last = closes.length - 1;
        return { macd: macdLine[last], signal: signalLine[last], hist: macdLine[last] - signalLine[last] };
    }

    function calcATR(candles, period) {
        period = period || 14;
        if (candles.length < 2) return 0;
        var trs = [];
        for (var i = 1; i < candles.length; i++) {
            var h = parseFloat(candles[i][2]);
            var l = parseFloat(candles[i][3]);
            var pc = parseFloat(candles[i - 1][4]);
            trs.push(Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc)));
        }
        var slice = trs.slice(-period);
        return slice.reduce(function (a, b) { return a + b; }, 0) / (slice.length || 1);
    }

    function calcVWAPAndRVOL(candles) {
        if (!candles.length) return { vwap: 0, rvol: 1 };
        var pv = 0, vol = 0, vols = [];
        for (var i = 0; i < candles.length; i++) {
            var h = parseFloat(candles[i][2]);
            var l = parseFloat(candles[i][3]);
            var c = parseFloat(candles[i][4]);
            var v = parseFloat(candles[i][5]) || 0;
            pv += ((h + l + c) / 3) * v;
            vol += v;
            vols.push(v);
        }
        var vwap = vol > 0 ? pv / vol : parseFloat(candles[candles.length - 1][4]);
        var prevVols = vols.slice(-21, -1);
        var avgVol = prevVols.length ? prevVols.reduce(function (a, b) { return a + b; }, 0) / prevVols.length : 1;
        return { vwap: vwap, rvol: avgVol > 0 ? vols[vols.length - 1] / avgVol : 1 };
    }

    function calcZScoreReturn(closes, lookback) {
        lookback = lookback || 30;
        if (closes.length < lookback + 2) return 0;
        var rets = [];
        for (var i = closes.length - lookback; i < closes.length; i++) {
            var prev = closes[i - 1] || 1;
            rets.push((closes[i] - prev) / prev);
        }
        var mean = rets.reduce(function (a, b) { return a + b; }, 0) / rets.length;
        var variance = rets.reduce(function (a, b) { return a + Math.pow(b - mean, 2); }, 0) / rets.length;
        return (rets[rets.length - 1] - mean) / (Math.sqrt(variance) || 1e-6);
    }

    function analyzeSingleTimeframe(tf, rawCandles) {
        var spec = TF_SPEC[tf];
        var candles = aggregateCandles(rawCandles, spec.group);
        var closes = candles.map(function (c) { return parseFloat(c[4]); }).filter(function (v) { return !isNaN(v); });
        var price = closes[closes.length - 1] || 0;
        var ema20Arr = calcEMAArray(closes, 20);
        var ema50Arr = calcEMAArray(closes, 50);
        var ema200Arr = calcEMAArray(closes, Math.min(200, Math.max(20, closes.length)));
        var ema20 = ema20Arr[ema20Arr.length - 1] || price;
        var ema50 = ema50Arr[ema50Arr.length - 1] || price;
        var ema200 = ema200Arr[ema200Arr.length - 1] || price;
        var rsi = calcRSIWilder(closes, 14);
        var macd = calcMACD(closes);
        var atr = calcATR(candles, 14);
        var vr = calcVWAPAndRVOL(candles);
        var zScore = calcZScoreReturn(closes, 30);

        var score = 0;
        if (price > ema20) score += 16; else score -= 16;
        if (ema20 > ema50) score += 18; else score -= 18;
        if (price > ema200) score += 16; else score -= 16;
        if (price >= vr.vwap) score += 12; else score -= 12;
        if (macd.hist > 0 && macd.macd > macd.signal) score += 15;
        else if (macd.hist < 0 && macd.macd < macd.signal) score -= 15;
        if (rsi >= 55 && rsi <= 72) score += 10;
        else if (rsi > 78) score -= 8;
        else if (rsi >= 28 && rsi <= 45) score -= 10;
        else if (rsi < 22) score += 8;
        score += Math.max(-12, Math.min(12, zScore * 5));
        if (vr.rvol > 1.5) score *= 1.08;
        score = Math.max(-100, Math.min(100, Number(score.toFixed(1))));

        return {
            tf: tf,
            weight: spec.weight,
            price: price,
            rsi: Number(rsi.toFixed(1)),
            rvol: Number(vr.rvol.toFixed(2)),
            zScore: Number(zScore.toFixed(2)),
            atrPct: price > 0 ? Number(((atr / price) * 100).toFixed(2)) : 0,
            atr: atr,
            vwap: vr.vwap,
            score: score,
            bias: score >= 28 ? 'BULL' : score <= -28 ? 'BEAR' : 'RANGE'
        };
    }

    async function fetchMultiTFQuantAnalysis(pair) {
        var symbol = normalizeSymbol(pair);
        var nativeIntervals = ['1m', '3m', '5m', '15m', '30m', '1h', '4h', '1d'];
        var results = await Promise.all([
            fetch(BINANCE_BASE + '/ticker/24hr?symbol=' + encodeURIComponent(symbol)).then(function (r) { return r.json(); }),
            Promise.all(nativeIntervals.map(function (iv) {
                var lim = (iv === '1m') ? 360 : (iv === '15m') ? 360 : (iv === '1h') ? 420 : 220;
                return fetchKlinesCached(symbol, iv, lim).catch(function () { return []; });
            }))
        ]);

        var ticker = results[0];
        var byIv = {};
        nativeIntervals.forEach(function (iv, idx) { byIv[iv] = results[1][idx] || []; });

        var tfMap = {
            M1: byIv['1m'], M2: byIv['1m'], M3: byIv['3m'], M5: byIv['5m'],
            M15: byIv['15m'], M30: byIv['30m'], M45: byIv['15m'],
            H1: byIv['1h'], H2: byIv['1h'], H4: byIv['4h'], D1: byIv['1d']
        };

        var timeframes = {};
        var weightedSum = 0, weightTotal = 0, bullCount = 0, bearCount = 0;

        ALL_TIMEFRAMES.forEach(function (tf) {
            var res = analyzeSingleTimeframe(tf, tfMap[tf]);
            timeframes[tf] = res;
            weightedSum += res.score * res.weight;
            weightTotal += res.weight;
            if (res.bias === 'BULL') bullCount++;
            else if (res.bias === 'BEAR') bearCount++;
        });

        var compositeScore = weightTotal > 0 ? Number((weightedSum / weightTotal).toFixed(1)) : 0;
        var alignmentPct = Number(((Math.max(bullCount, bearCount) / ALL_TIMEFRAMES.length) * 100).toFixed(0));
        var spotPrice = parseFloat(ticker.lastPrice) || timeframes.M1.price;
        var change24h = parseFloat(ticker.priceChangePercent) || 0;
        var quoteVol24h = parseFloat(ticker.quoteVolume) || 0;
        var h1Atr = timeframes.H1.atr || spotPrice * 0.012;
        var h4Atr = timeframes.H4.atr || spotPrice * 0.025;
        var signal = compositeScore >= 22 ? 'LONG' : compositeScore <= -22 ? 'SHORT' : 'WAIT';

        var entry = signal === 'LONG'
            ? Math.min(spotPrice, timeframes.M15.vwap || spotPrice)
            : signal === 'SHORT' ? Math.max(spotPrice, timeframes.M15.vwap || spotPrice) : spotPrice;
        if (!entry || Math.abs(entry - spotPrice) / spotPrice > 0.02) entry = spotPrice;

        var slDist = Math.max(h1Atr * 1.35, spotPrice * 0.008);
        var sl = signal === 'SHORT' ? entry + slDist : entry - slDist;
        var risk = Math.abs(entry - sl) || spotPrice * 0.015;
        var tp1 = signal === 'SHORT' ? entry - risk * 1.5 : entry + risk * 1.5;
        var tp2 = signal === 'SHORT' ? entry - risk * 2.6 : entry + risk * 2.6;
        var tp3 = signal === 'SHORT' ? entry - (h4Atr * 2.2) : entry + (h4Atr * 2.2);
        var rrTp2 = Number((Math.max(0.5, Math.abs(tp2 - entry) / risk)).toFixed(2));

        var winProb = Math.max(0.35, Math.min(0.72, 0.5 + (compositeScore / 260)));
        var kelly = Math.max(0, winProb - ((1 - winProb) / rrTp2));
        var suggestedRiskPct = Number(Math.min(5, Math.max(0.5, kelly * 25)).toFixed(2));

        return {
            symbol: symbol,
            spotPrice: spotPrice,
            change24h: change24h,
            quoteVol24h: quoteVol24h,
            compositeScore: compositeScore,
            alignmentPct: alignmentPct,
            bullCount: bullCount,
            bearCount: bearCount,
            signal: signal,
            winProbEst: Number((winProb * 100).toFixed(1)),
            suggestedRiskPct: suggestedRiskPct,
            setup: { entry: entry, sl: sl, tp1: tp1, tp2: tp2, tp3: tp3, rrTp2: rrTp2 },
            timeframes: timeframes
        };
    }

    function fmtPrice(n) {
        if (!n || isNaN(n)) return '0';
        if (n >= 1000) return n.toLocaleString('en-US', { maximumFractionDigits: 2 });
        if (n >= 1) return n.toFixed(4);
        return n.toFixed(6);
    }

    function extractRequestedPairs(text) {
        var matches = String(text || '').toUpperCase().match(/\b(BTC|ETH|BNB|SOL|XRP|ADA|DOGE|AVAX|DOT|LINK|SUI|NEAR|ARB|OP|TRX|TON|LTC|UNI|AAVE)(?:USDT)?\b/g) || [];
        var uniq = [];
        matches.forEach(function (m) {
            var p = m.endsWith('USDT') ? m : m + 'USDT';
            if (uniq.indexOf(p) === -1) uniq.push(p);
        });
        return uniq.slice(0, 3);
    }

    function formatQuantMarkdown(q) {
        var rows = ALL_TIMEFRAMES.map(function (tf) {
            var t = q.timeframes[tf];
            return '| **' + tf + '** | ' + t.bias + ' | ' + t.score + ' | ' + t.rsi + ' | ' + t.rvol + 'x | ' + t.zScore + ' | ' + t.atrPct + '% |';
        });
        return [
            '### Margin Safety Capital — Quant Multi-TF (`' + q.symbol + '`)',
            '- **Spot / 24h:** $' + fmtPrice(q.spotPrice) + ' (' + (q.change24h >= 0 ? '+' : '') + q.change24h.toFixed(2) + '%) | Vol: $' + (q.quoteVol24h / 1e6).toFixed(1) + 'M',
            '- **Composite Score:** **' + q.compositeScore + '** | **Signal:** **' + q.signal + '** | **Alignment:** ' + q.alignmentPct + '% (' + q.bullCount + ' BULL / ' + q.bearCount + ' BEAR)',
            '- **Est. Win-Prob / Risk Cap:** ' + q.winProbEst + '% / **' + q.suggestedRiskPct + '%**',
            '- **Signal Plan:** Entry **$' + fmtPrice(q.setup.entry) + '** · SL **$' + fmtPrice(q.setup.sl) + '** · TP1 **$' + fmtPrice(q.setup.tp1) + '** · TP2 **$' + fmtPrice(q.setup.tp2) + '** · TP3 **$' + fmtPrice(q.setup.tp3) + '** (R:R **1:' + q.setup.rrTp2 + '**)',
            '',
            '| TF | Bias | Score | RSI(14) | RVOL | Z-Score | ATR% |',
            '|---|---|---:|---:|---:|---:|---:|'
        ].concat(rows).concat([
            '',
            '*Catatan: M2, M45, dan H2 diagregasi dari candle dasar Binance (`1m`, `15m`, `1h`). Bukan jaminan profit.*'
        ]).join('\n');
    }

    global._m39 = {
        run: fetchMultiTFQuantAnalysis,
        pairs: extractRequestedPairs,
        md: formatQuantMarkdown
    };
})(window);
