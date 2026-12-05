// =====================================================================
// Tennis KPI Tracker · Andamento B (grafici estesi con scala)
// IMPLEMENTAZIONE DI RIFERIMENTO della geometria del grafico, estratta
// dalla tavola di design (artboard KpiAndamentoGrafici). È la fonte di
// verità per: calcolo del dominio, scelta del passo "bello" delle tacche,
// formato delle etichette, posizioni dei punti, media, ultima partita,
// diradamento delle date sull'asse X, etichetta della direzione buona.
//
// Nell'app la si può portare in TypeScript e disegnare con il proprio
// componente (SVG / react-native-svg / libreria di grafici): conta che il
// risultato coincida con questi numeri e con gli screenshot.
//
// Ingressi
//   vals  : valori per partita, dalla più vecchia alla più recente (null = dato mancante)
//   dates : etichette delle partite, stessa lunghezza (es. "16 nov")
//   o     : { pct, signed, unitShort, dec, hb, dark }
//           pct     -> valore percentuale: il dominio non esce da 0–100
//           signed  -> scarto con segno: lo zero è sempre nel dominio ed è marcato
//           unitShort-> suffisso nelle etichette (es. "%")
//           dec     -> decimali del valore (media e ultima)
//           hb      -> true = più alto è meglio, false = più basso è meglio, null = neutro
//           dark    -> variante su sfondo blu (card Punti puliti)
// =====================================================================
var fmt = function (v, d) { return v == null ? '–' : (Math.round(v * Math.pow(10, d || 0)) / Math.pow(10, d || 0)).toString().replace('.', ','); };
var f = fmt;
var sgn = function (x, d) { if (x == null) return '–'; var m = Math.pow(10, d || 0); var a = Math.round(Math.abs(x) * m) / m; return (a === 0 ? '±' : (x > 0 ? '+' : '−')) + f(a, d); };
var avg = function (a) { var x = a.filter(function (v) { return v != null; }); return x.length ? x.reduce(function (s, v) { return s + v; }, 0) / x.length : null; };

function computeTrendChart(vals, dates, o) {
    var W = 326, H = 172, L = 38, R = 14, T = 14, B = 26;
    var pw = W - L - R, ph = H - T - B;
    var dark = !!o.dark;
    var lab = function (v, d) { return (o.signed && Math.abs(v) > 1e-9 ? sgn(v, d) : f(v, d)) + (o.unitShort || ''); };
    var x = vals.filter(function (v) { return v != null; });
    var mn = x.length ? Math.min.apply(null, x) : 0, mx = x.length ? Math.max.apply(null, x) : 1;
    if (o.signed) { mn = Math.min(mn, 0); mx = Math.max(mx, 0); }
    var span = (mx - mn) || Math.max(Math.abs(mx), 1);
    var lo = mn - span * 0.15, hi = mx + span * 0.15;
    if (!o.signed && lo < 0) lo = 0;
    if (o.pct && hi > 100) hi = 100;
    var raw = (hi - lo) / 4, mag = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10)), nr = raw / mag;
    var step = (nr <= 1 ? 1 : nr <= 2 ? 2 : nr <= 2.5 ? 2.5 : nr <= 5 ? 5 : 10) * mag;
    lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step;
    if (!o.signed && lo < 0) lo = 0;
    var sd = step >= 1 ? 0 : (step >= 0.1 ? 1 : 2);
    if (step === 2.5 * mag && mag < 10) sd = Math.max(sd, mag >= 1 ? 1 : sd + 1);
    var Y = function (v) { return T + ph * (1 - (v - lo) / (hi - lo)); };
    var n = vals.length;
    var X = function (i) { return n < 2 ? L + pw / 2 : L + 8 + (i * (pw - 16)) / (n - 1); };
    var grid = '', yl = [], zero = '';
    var lblCol = dark ? 'rgba(255,255,255,0.72)' : '#5C6B85';
    for (var t = lo; t <= hi + step / 1000; t += step) {
      var yy = Y(t).toFixed(1);
      grid += 'M' + L + ' ' + yy + ' H' + (W - R) + ' ';
      if (o.signed && Math.abs(t) < step / 1000) zero = 'M' + L + ' ' + yy + ' H' + (W - R);
      yl.push({ label: lab(Math.abs(t) < step / 1000 ? 0 : t, sd), style: 'position: absolute; left: 0; width: ' + (L - 6) + 'px; top: ' + (Y(t) - 7).toFixed(1) + 'px; text-align: right; font-size: 10.5px; font-weight: 700; line-height: 14px; font-variant-numeric: tabular-nums; color: ' + lblCol });
    }
    var pts = vals.map(function (v, i) { return v == null ? null : [X(i), Y(v)]; });
    var line = '', first = true;
    pts.forEach(function (p) { if (!p) { first = true; return; } line += (first ? 'M' : 'L') + p[0].toFixed(1) + ' ' + p[1].toFixed(1) + ' '; first = false; });
    var vp = pts.filter(function (p) { return p; });
    var base = Y(o.signed ? 0 : lo).toFixed(1);
    var area = vp.length > 1 ? 'M' + vp[0][0].toFixed(1) + ' ' + base + ' ' + vp.map(function (p) { return 'L' + p[0].toFixed(1) + ' ' + p[1].toFixed(1); }).join(' ') + ' L' + vp[vp.length - 1][0].toFixed(1) + ' ' + base + ' Z' : '';
    var r = n > 10 ? 3 : 3.5;
    var dots = vp.slice(0, -1).map(function (p) { return 'M' + (p[0] - r).toFixed(1) + ' ' + p[1].toFixed(1) + ' a' + r + ' ' + r + ' 0 1 0 ' + (2 * r) + ' 0 a' + r + ' ' + r + ' 0 1 0 ' + (-2 * r) + ' 0'; }).join(' ');
    var av = avg(vals), ay = av == null ? T : Y(av);
    var lp = vp.length ? vp[vp.length - 1] : [L, T];
    var lv = null; for (var j = vals.length - 1; j >= 0; j--) { if (vals[j] != null) { lv = vals[j]; break; } }
    var stepX = n <= 6 ? 1 : n <= 10 ? 2 : 3;
    var xl = [];
    for (var i = n - 1; i >= 0; i -= stepX) xl.push({ label: dates[i], style: 'position: absolute; top: ' + (H - B + 8) + 'px; left: ' + X(i).toFixed(1) + 'px; transform: translateX(-50%); font-size: 10.5px; font-weight: ' + (i === n - 1 ? 800 : 600) + '; line-height: 14px; white-space: nowrap; color: ' + (i === n - 1 ? (dark ? '#FFFFFF' : '#0B2A5B') : lblCol) });
    xl.reverse();
    var pill = function (bg, fg) { return 'position: absolute; height: 20px; padding: 0 7px; border-radius: 10px; display: inline-flex; align-items: center; font-size: 11px; font-weight: 800; white-space: nowrap; font-variant-numeric: tabular-nums; background: ' + bg + '; color: ' + fg + '; '; };
    var lastAbove = lp[1] - T > 30;
    var lastStyle = pill(dark ? '#C8F03A' : '#2F8F3E', dark ? '#0B2A5B' : '#FFFFFF') + 'right: ' + Math.max(0, W - lp[0] - 12).toFixed(1) + 'px; top: ' + (lastAbove ? lp[1] - 32 : lp[1] + 12).toFixed(1) + 'px';
    var lowerBetter = o.hb === false;
    return {
      grid: grid, zero: zero || 'M0 0', yl: yl, xl: xl, line: line, area: area || 'M0 0', dots: dots || 'M0 0',
      avg: 'M' + L + ' ' + ay.toFixed(1) + ' H' + (W - R), avgValue: av == null ? '–' : lab(av, o.dec),
      lx: lp[0].toFixed(1), ly: lp[1].toFixed(1), lastLabel: lv == null ? '–' : lab(lv, o.dec), lastStyle: lastStyle,
      better: lowerBetter ? 'più basso è meglio ↓' : (o.hb === true ? 'più alto è meglio ↑' : ''),
      betterStyle: 'flex: none; white-space: nowrap; font-size: 11px; font-weight: 800; color: ' + (lowerBetter ? '#9F1D24' : '#14532D')
    };
  }

if (typeof module !== 'undefined') module.exports = { computeTrendChart: computeTrendChart, fmt: fmt, sgn: sgn };
