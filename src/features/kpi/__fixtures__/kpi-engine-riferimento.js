// =====================================================================
// Tennis KPI Tracker · KPI Consistenza — IMPLEMENTAZIONE DI RIFERIMENTO
// Estratta dalla tavola di design (artboard KpiConsistenza). Serve come
// specifica eseguibile: formule dei KPI, catalogo dei pattern, testi delle
// analisi e motore di selezione.
//
// ATTENZIONE
// - simulateMatch() e i giocatori demo (PLAYERS) sono SOLO per il mockup:
//   nell'app i punti arrivano dal database e non vanno simulati.
// - Le chiavi dei punti qui sono: server ('tu'|'avv'), ball (1|2), colpi,
//   winner ('tu'|'avv'), esito, attacco (bool), difesa (bool), sit (array
//   di situazioni di pressione), press (bool), set, game, tb, gameServer,
//   gameWinner. Vanno mappate sul modello dati reale dell'app.
// - 'tu' = il giocatore di cui si calcolano i KPI (il giocatore selezionato).
// =====================================================================


var KPI_ENGINE = (function () {
  function rng(seed) {
    var a = seed >>> 0;
    return function () { a = (a + 0x6D2B79F5) >>> 0; var t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }

  // ---------- Simulatore (solo per il mockup) ----------
  // p: profilo della partita. Ogni punto: server, ball, colpi, winner ('tu'|'avv'), esito, attacco, difesa,
  // set, game, tb, pressione (calcolata dopo dal punteggio), seq.
  function simulateMatch(seed, p) {
    var r = rng(seed);
    var pts = [];
    var sets = [0, 0];
    var server = r() < 0.5 ? 'tu' : 'avv';
    var prevErr = false;
    var setScores = [];
    var gameIdx = 0;
    function lenSample(mul) {
      var x = 1 + Math.floor(-Math.log(1 - r()) * 4.6 * mul);
      return Math.min(x, 26);
    }
    function playPoint(srv, ctx) {
      var press = ctx.press;
      var tuServe = srv === 'tu';
      var firstIn = tuServe ? p.first + (press ? p.pFirst : 0) : 0.62;
      var ball = r() < firstIn ? 1 : 2;
      var pt = { server: srv, ball: ball, attacco: false, difesa: false };
      var ueMul = (press ? p.pUe : 1) * (prevErr ? p.reset : 1);
      var dfP = tuServe ? p.df * (press ? p.pDf : 1) * (prevErr ? p.reset : 1) : 0.09;
      if (ball === 2 && r() < dfP) {
        pt.colpi = 1; pt.winner = tuServe ? 'avv' : 'tu'; pt.esito = tuServe ? 'Doppio fallo' : 'Doppio fallo avv.';
        return pt;
      }
      // ace
      var aceP = tuServe ? (ball === 1 ? 0.08 : 0.02) : (ball === 1 ? 0.06 : 0.015);
      if (r() < aceP) { pt.colpi = 1; pt.winner = srv; pt.esito = tuServe ? 'Ace' : 'Ace avversario'; return pt; }
      var L = lenSample(press ? p.pLen : 1);
      if (L < 2) L = 2;
      // fase
      var ph = L <= 4 ? 0 : (L <= 8 ? 1 : 2);
      var winP = p.win[ph] + (tuServe ? (ball === 1 ? 0.1 : 0) : -0.07) + (press ? p.pWin : 0);
      var ueShare = p.ue[ph] * ueMul;
      // contesto tattico
      if (L >= 3 && r() < p.att) {
        pt.attacco = true; winP = p.attWin; ueShare = p.attUe;
      } else if (L >= 3 && r() < p.dif) {
        pt.difesa = true; winP = 0.3; ueShare = 0.05;
      }
      var tuWins = r() < winP;
      if (tuWins) {
        pt.winner = 'tu'; pt.esito = r() < 0.4 ? 'Bel colpo' : 'Vinto';
      } else {
        pt.winner = 'avv';
        if (r() < ueShare) {
          pt.esito = 'Errore gratuito';
          // parità: l'ultimo colpo è del giocatore
          var mine = tuServe ? (L % 2 === 1) : (L % 2 === 0);
          if (!mine) L = L + 1;
        } else pt.esito = 'Perso';
      }
      pt.colpi = L;
      return pt;
    }
    var setNo = 0;
    var targetSets = 2;
    while (sets[0] < targetSets && sets[1] < targetSets) {
      var g = [0, 0];
      var tbFirst = null;
      while (true) {
        var isTb = g[0] === 6 && g[1] === 6;
        var sp = 0, rp = 0, tp = [0, 0], k = 0;
        var gameServer = server;
        var gPts = [];
        while (true) {
          var srv, press, sit = [];
          if (isTb) {
            srv = Math.floor((k + 1) / 2) % 2 === 0 ? gameServer : (gameServer === 'tu' ? 'avv' : 'tu');
            sit.push('tb');
          } else {
            srv = gameServer;
            if (sp === 2 && rp === 2) sit.push('30-30');
            if (sp >= 3 && rp >= 3 && sp === rp) sit.push('deuce');
            if (rp >= 3 && rp > sp) sit.push(srv === 'tu' ? 'bpContro' : 'bpFavore');
          }
          press = sit.length > 0;
          var pt = playPoint(srv, { press: press });
          pt.sit = sit; pt.press = press; pt.set = setNo; pt.game = gameIdx; pt.tb = isTb;
          pt.seq = pts.length;
          var tuErr = pt.esito === 'Doppio fallo' || pt.esito === 'Errore gratuito';
          prevErr = tuErr;
          pts.push(pt);
          k++;
          if (isTb) {
            if (pt.winner === 'tu') tp[0]++; else tp[1]++;
            if ((tp[0] >= 7 || tp[1] >= 7) && Math.abs(tp[0] - tp[1]) >= 2) break;
          } else {
            if (pt.winner === srv) sp++; else rp++;
            if ((sp >= 4 || rp >= 4) && Math.abs(sp - rp) >= 2) break;
          }
        }
        var gw = isTb ? (tp[0] > tp[1] ? 'tu' : 'avv') : (sp > rp ? gameServer : (gameServer === 'tu' ? 'avv' : 'tu'));
        pts.forEach(function (q) { if (q.game === gameIdx) { q.gameWinner = gw; q.gameServer = gameServer; } });
        gameIdx++;
        if (gw === 'tu') g[0]++; else g[1]++;
        server = gameServer === 'tu' ? 'avv' : 'tu';
        if (isTb) { setScores.push([g[0], g[1], Math.min(tp[0], tp[1])]); break; }
        if ((g[0] >= 6 || g[1] >= 6) && Math.abs(g[0] - g[1]) >= 2) { setScores.push([g[0], g[1]]); break; }
        if (g[0] === 7 || g[1] === 7) { setScores.push([g[0], g[1]]); break; }
      }
      if (g[0] > g[1]) sets[0]++; else sets[1]++;
      setNo++;
    }
    return { points: pts, score: setScores, won: sets[0] > sets[1] };
  }

  // ---------- Calcolo KPI di una partita ----------
  function pct(a, b) { return b ? (a * 100) / b : null; }
  function isTuErr(q) { return q.esito === 'Doppio fallo' || q.esito === 'Errore gratuito'; }

  function computeKpis(points) {
    var P = points;
    var won = function (arr) { return arr.filter(function (q) { return q.winner === 'tu'; }).length; };
    var srv = P.filter(function (q) { return q.server === 'tu'; });
    var ret = P.filter(function (q) { return q.server === 'avv'; });
    var df = srv.filter(function (q) { return q.esito === 'Doppio fallo'; });
    var ue = P.filter(function (q) { return q.esito === 'Errore gratuito'; });
    var notDf = function (q) { return q.esito !== 'Doppio fallo' && q.esito !== 'Doppio fallo avv.'; };
    var games = {};
    P.forEach(function (q) { games[q.game] = q; });
    var svcGames = Object.keys(games).map(function (k) { return games[k]; }).filter(function (q) { return !q.tb && q.gameServer === 'tu'; }).length;
    var clean = P.filter(function (q) { return !isTuErr(q); }).length;

    var band = function (lo, hi) { return P.filter(function (q) { return notDf(q) && q.colpi >= lo && q.colpi <= hi; }); };
    var b = [band(1, 4), band(5, 8), band(9, 99)];
    var ueRate = b.map(function (arr) { return { v: pct(arr.filter(function (q) { return q.esito === 'Errore gratuito'; }).length, arr.length), n: arr.length }; });
    var winRate = b.map(function (arr) { return { v: pct(won(arr), arr.length), n: arr.length }; });

    var att = P.filter(function (q) { return q.attacco; });
    var dif = P.filter(function (q) { return q.difesa; });
    var retNoDf = ret.filter(notDf).filter(function (q) { return q.esito !== 'Ace avversario'; });
    var retIn = retNoDf.filter(function (q) { return q.colpi >= 3 || (q.colpi === 2 && q.winner === 'tu'); }).length;

    var srvNoDf = srv.filter(notDf);
    var plus1 = function (arr) {
      var unret = arr.filter(function (q) { return q.winner === 'tu' && q.colpi <= 2; }).length;
      var w3 = arr.filter(function (q) { return q.winner === 'tu' && q.colpi === 3; }).length;
      var e3 = arr.filter(function (q) { return q.esito === 'Errore gratuito' && q.colpi === 3; }).length;
      return { n: arr.length, unret: unret, w3: w3, e3: e3, within: pct(unret + w3, arr.length), err3: pct(e3, arr.length) };
    };

    // pressione: scarti rispetto alla base
    var lens = function (arr) { var x = arr.filter(notDf); return x.length ? x.reduce(function (s, q) { return s + q.colpi; }, 0) / x.length : null; };
    var side = function (arr) {
      var s = arr.filter(function (q) { return q.server === 'tu'; });
      return {
        n: arr.length,
        won: pct(won(arr), arr.length),
        first: pct(s.filter(function (q) { return q.ball === 1; }).length, s.length),
        dfRate: pct(s.filter(function (q) { return q.esito === 'Doppio fallo'; }).length, s.length),
        ue: pct(arr.filter(function (q) { return q.esito === 'Errore gratuito'; }).length, arr.length),
        len: lens(arr)
      };
    };
    var pr = side(P.filter(function (q) { return q.press; }));
    var base = side(P.filter(function (q) { return !q.press; }));
    var sitStat = function (key) { var a = P.filter(function (q) { return q.sit.indexOf(key) >= 0; }); return { n: a.length, won: won(a), v: pct(won(a), a.length) }; };

    // psicologia
    var after = [], chains = 0, run = 0, maxLost = 0, lostRun = 0;
    for (var i = 0; i < P.length; i++) {
      if (i > 0 && isTuErr(P[i - 1])) after.push(P[i]);
      if (isTuErr(P[i])) { run++; if (run === 2) chains++; } else run = 0;
      if (P[i].winner === 'avv') { lostRun++; if (lostRun > maxLost) maxLost = lostRun; } else lostRun = 0;
    }
    var cleanPct = pct(clean, P.length);
    var afterClean = pct(after.filter(function (q) { return !isTuErr(q); }).length, after.length);
    // game dopo un break subito
    var gameIds = Object.keys(games).map(Number).sort(function (a, b2) { return a - b2; });
    var afterBreakPts = [];
    gameIds.forEach(function (gid, idx) {
      var g = games[gid];
      if (!g.tb && g.gameServer === 'tu' && g.gameWinner === 'avv' && idx + 1 < gameIds.length) {
        var nx = gameIds[idx + 1];
        afterBreakPts = afterBreakPts.concat(P.filter(function (q) { return q.game === nx; }));
      }
    });
    var abClean = pct(afterBreakPts.filter(function (q) { return !isTuErr(q); }).length, afterBreakPts.length);

    return {
      n: P.length,
      clean: { v: cleanPct, n: P.length },
      serve: {
        dfGame: svcGames ? df.length / svcGames : null, dfN: df.length, svcGames: svcGames,
        first: { v: pct(srv.filter(function (q) { return q.ball === 1; }).length, srv.length), n: srv.length },
        second: { v: (function () { var s2 = srv.filter(function (q) { return q.ball === 2; }); return pct(s2.length - df.length, s2.length); })(), n: srv.filter(function (q) { return q.ball === 2; }).length }
      },
      errors: {
        rate: ueRate, total: ue.length,
        att: { n: att.length, err: pct(att.filter(function (q) { return q.esito === 'Errore gratuito'; }).length, att.length) },
        dif: { v: pct(dif.length, P.length), n: dif.length }
      },
      hold: {
        long: winRate[2], mid: winRate[1],
        retIn: { v: pct(retIn, retNoDf.length), n: retNoDf.length },
        attWin: { v: pct(won(att), att.length), n: att.length }
      },
      plus1: { all: plus1(srvNoDf), first: plus1(srvNoDf.filter(function (q) { return q.ball === 1; })), second: plus1(srvNoDf.filter(function (q) { return q.ball === 2; })) },
      press: {
        p: pr, base: base,
        d: { won: dlt(pr.won, base.won), first: dlt(pr.first, base.first), df: dlt(pr.dfRate, base.dfRate), ue: dlt(pr.ue, base.ue), len: dlt(pr.len, base.len) },
        sit: { s3030: sitStat('30-30'), deuce: sitStat('deuce'), bpC: sitStat('bpContro'), bpF: sitStat('bpFavore'), tb: sitStat('tb') }
      },
      psych: {
        after: { v: afterClean, n: after.length },
        reset: (afterClean != null && cleanPct) ? afterClean / cleanPct : null,
        chains: chains, maxLost: maxLost,
        afterBreak: { v: abClean, n: afterBreakPts.length, d: dlt(abClean, cleanPct) }
      }
    };
  }
  function dlt(a, b) { return (a == null || b == null) ? null : a - b; }

  // ---------- Aggregazione su più partite (somma punti, non media di medie) ----------
  function computeWindow(matches) {
    var all = [];
    matches.forEach(function (m, mi) { m.points.forEach(function (q) { all.push(Object.assign({}, q, { game: mi * 1000 + q.game })); }); });
    return computeKpis(all);
  }

  // ---------- Catalogo pattern ----------
  // scope: 'match' | 'trend' | 'both'. polarity: 'neg' | 'pos'. group: pattern mutuamente esclusivi.
  // when(ctx) → null oppure { mag: 0..1, vars: {...} }. ctx = { k: KPI della finestra o partita, series: [...] (solo trend) }
  var T = {
    minPts: 40, minBand: 12, minPress: 14, minAtt: 6, minAfter: 8,
    cleanRange: 10, dfGame: 0.5, firstLow: 55, phaseUe: 9, attErr: 30, attFew: 0.12, attGood: 60,
    longGood: 55, longBad: 45, retInLow: 75, p1ErrHigh: 6, secGap: 15,
    prUe: 4, prLen: -0.8, prLenUp: 1.0, prWon: -8, prFirst: -8, prDf: 4,
    resetLow: 0.92, resetGood: 1.0, chains: 3, afterBreak: -10
  };
  var fmt = function (v, d) { return v == null ? '–' : (Math.round(v * Math.pow(10, d || 0)) / Math.pow(10, d || 0)).toString().replace('.', ','); };

  var CATALOG = [
    { id: 'P01', kpi: 'clean', group: 'cleanVar', scope: 'trend', pol: 'neg', sev: 3, title: 'Livello altalenante',
      when: function (c) { var s = c.series.clean; if (s.length < 2) return null; var rg = Math.max.apply(null, s) - Math.min.apply(null, s); return rg >= T.cleanRange ? { mag: Math.min(1, rg / 25), vars: { range: fmt(rg), min: fmt(Math.min.apply(null, s)), max: fmt(Math.max.apply(null, s)) } } : null; },
      evidence: 'Nelle ultime partite i punti puliti vanno da {min}% a {max}%: {range} punti di differenza tra la giornata migliore e la peggiore.',
      reading: 'Il problema non è il livello massimo ma la distanza tra le giornate buone e quelle storte. È il segnale tipico di chi gioca “a sensazione”: quando il colpo entra rischia di più, quando non entra non ha uno schema di riserva.',
      work: 'Definire con {nome} un piano di gioco “di base” (palla alta e profonda al centro, diagonale lunga) da usare appena il livello scende. In allenamento: serie a punteggio in cui conta solo non regalare punti.' },
    { id: 'P02', kpi: 'clean', group: 'cleanFloor', scope: 'trend', pol: 'pos', sev: 2, title: 'Il peggiore si alza',
      when: function (c) { var s = c.series.clean; if (s.length < 2) return null; var h = Math.floor(s.length / 2); var a = Math.min.apply(null, s.slice(0, h)), b2 = Math.min.apply(null, s.slice(h)); return b2 - a >= 3 ? { mag: Math.min(1, (b2 - a) / 10), vars: { prima: fmt(a), dopo: fmt(b2) } } : null; },
      evidence: 'La partita peggiore è passata da {prima}% a {dopo}% di punti puliti.',
      reading: 'Anche nelle giornate no {nome} regala meno di prima. È esattamente l’obiettivo del progetto: ridurre la varianza, non inseguire il picco.',
      work: 'Mantenere le routine che stanno funzionando. Alzare gradualmente l’intensità delle situazioni di gioco in allenamento.' },
    { id: 'P03', kpi: 'clean', group: 'cleanFloor', scope: 'trend', pol: 'neg', sev: 2, title: 'Il peggiore si abbassa',
      when: function (c) { var s = c.series.clean; if (s.length < 2) return null; var h = Math.floor(s.length / 2); var a = Math.min.apply(null, s.slice(0, h)), b2 = Math.min.apply(null, s.slice(h)); return a - b2 >= 3 ? { mag: Math.min(1, (a - b2) / 10), vars: { prima: fmt(a), dopo: fmt(b2) } } : null; },
      evidence: 'La partita peggiore è passata da {prima}% a {dopo}% di punti puliti.',
      reading: 'Nelle giornate no {nome} regala più di prima: le giornate storte si stanno allargando. È la direzione opposta all’obiettivo del progetto: la varianza cresce, e il picco non basta a compensarla.',
      work: 'Rivedere le routine che non stanno reggendo nelle giornate no. Abbassare l’intensità delle situazioni di gioco in allenamento finché il peggiore non torna a salire.' },

    { id: 'S01', kpi: 'serve', group: 'srvDf', scope: 'both', pol: 'neg', sev: 3, title: 'Seconda di servizio a rischio',
      when: function (c) { var s = c.k.serve; if (!s.svcGames || s.svcGames < 5) return null; return s.dfGame > T.dfGame ? { mag: Math.min(1, s.dfGame / 1.2), vars: { dfg: fmt(s.dfGame, 2), sec: fmt(s.second.v) } } : null; },
      evidence: '{dfg} doppi falli per game di servizio; la seconda entra nel {sec}% dei casi.',
      reading: 'Con questa frequenza il doppio fallo regala quasi un punto ogni due game al servizio. Di solito la causa è una seconda giocata come una prima più lenta, senza abbastanza rotazione per avere margine sopra la rete.',
      work: 'Seconda con più kick o slice e bersaglio ampio al centro del riquadro. Serie da 10 seconde di fila: obiettivo almeno 9 dentro prima di aumentare velocità.' },
    { id: 'S02', kpi: 'serve', group: 'srvTrend', scope: 'trend', pol: 'neg', sev: 2, title: 'Prima e doppi falli salgono insieme',
      when: function (c) { var f = c.series.first, d = c.series.dfGame; if (f.length < 4) return null; var h = Math.floor(f.length / 2); var avg = function (a) { return a.reduce(function (s, x) { return s + x; }, 0) / a.length; }; var df1 = avg(f.slice(h)) - avg(f.slice(0, h)), dd = avg(d.slice(h)) - avg(d.slice(0, h)); return (df1 >= 3 && dd >= 0.12) ? { mag: Math.min(1, dd / 0.5), vars: { df1: fmt(df1), dd: fmt(dd, 2) } } : null; },
      evidence: 'Nelle ultime partite la percentuale di prime è salita di {df1} punti, ma anche i doppi falli per game (+{dd}).',
      reading: 'La prima più prudente lascia meno margine alla seconda solo in apparenza: in realtà {nome} sta spostando il rischio sulla seconda, che diventa il colpo più fragile.',
      work: 'Allenare la seconda come colpo autonomo, con la sua routine e il suo bersaglio, non come “prima rallentata”.' },
    { id: 'S03', kpi: 'serve', group: 'srvFirst', scope: 'both', pol: 'neg', sev: 2, title: 'Poche prime in campo',
      when: function (c) { var f = c.k.serve.first; if (f.n < 30) return null; return f.v < T.firstLow ? { mag: Math.min(1, (T.firstLow - f.v) / 15), vars: { f: fmt(f.v) } } : null; },
      evidence: 'Prime in campo al {f}%.',
      reading: 'Sotto questa soglia la seconda viene giocata troppo spesso e l’avversario risponde con più aggressività. Spesso è una questione di ritmo e lancio di palla, non di potenza.',
      work: 'Prima al 75–80% della velocità con bersaglio preciso. Lavoro su lancio e ritmo prima di aumentare la velocità.' },

    { id: 'E01', kpi: 'errors', group: 'ePhase', scope: 'both', pol: 'neg', sev: 3, title: 'Punti regalati nei primi colpi',
      when: function (c) { var r = c.k.errors.rate; if (r[0].n < T.minBand) return null; var hi = r[0].v >= T.phaseUe && r[0].v >= (r[1].v || 0) && r[0].v >= (r[2].v || 0); return hi ? { mag: Math.min(1, r[0].v / 25), vars: { v: fmt(r[0].v), n: r[0].n } } : null; },
      evidence: 'Errore gratuito nel {v}% dei punti chiusi entro il 4° colpo ({n} punti).',
      reading: 'Gli errori arrivano su risposta e colpo dopo il servizio: {nome} cerca di comandare troppo presto, prima di aver costruito una palla vantaggiosa.',
      work: 'Risposta profonda al centro e primo colpo dopo il servizio “di posizione”: profondo, senza cercare il vincente. Esercizio: punti in cui il vincente vale solo dal 5° colpo.' },
    { id: 'E02', kpi: 'errors', group: 'ePhase', scope: 'both', pol: 'neg', sev: 2, title: 'Cede in costruzione',
      when: function (c) { var r = c.k.errors.rate; if (r[1].n < T.minBand) return null; var hi = r[1].v >= T.phaseUe && r[1].v >= (r[0].v || 0) && r[1].v >= (r[2].v || 0); return hi ? { mag: Math.min(1, r[1].v / 25), vars: { v: fmt(r[1].v), n: r[1].n } } : null; },
      evidence: 'Errore gratuito nel {v}% degli scambi da 5 a 8 colpi ({n} punti).',
      reading: 'È la fase in cui si decide se accelerare. Gli errori qui indicano che {nome} cambia ritmo o direzione su palle non ancora favorevoli.',
      work: 'Regola semplice: si accelera solo su palla corta o centrale. Esercizio a tre colpi “neutro-neutro-attacco” con scelta guidata.' },
    { id: 'E03', kpi: 'errors', group: 'ePhase', scope: 'both', pol: 'neg', sev: 2, title: 'Cala nel rally lungo',
      when: function (c) { var r = c.k.errors.rate; if (r[2].n < T.minBand) return null; var hi = r[2].v >= T.phaseUe && r[2].v >= (r[0].v || 0) && r[2].v >= (r[1].v || 0); return hi ? { mag: Math.min(1, r[2].v / 25), vars: { v: fmt(r[2].v), n: r[2].n } } : null; },
      evidence: 'Errore gratuito nel {v}% degli scambi da 9 colpi in su ({n} punti).',
      reading: 'Negli scambi lunghi gli errori sono più legati a pazienza e lucidità (o tenuta fisica) che alla tecnica: dopo molti colpi cala l’attenzione sul margine.',
      work: 'Rally a obiettivo (20 colpi in diagonale con margine sopra la rete). Lavoro di resistenza specifica.' },
    { id: 'E04', kpi: 'errors', group: 'eAtt', scope: 'both', pol: 'neg', sev: 3, title: 'Attacco precipitoso',
      when: function (c) { var a = c.k.errors.att; if (a.n < T.minAtt) return null; return a.err >= T.attErr ? { mag: Math.min(1, a.err / 60), vars: { v: fmt(a.err), n: a.n } } : null; },
      evidence: 'Errore gratuito nel {v}% degli attacchi ({n} attacchi).',
      reading: 'La scelta di attaccare c’è, ma su palle sbagliate: troppo profonde, troppo alte o in corsa. Il problema è decisionale più che tecnico.',
      work: 'Attaccare solo da dentro il campo. Esercizio: l’allenatore alterna palle corte e profonde, {nome} attacca solo le corte e sulle profonde gioca in sicurezza.' },

    { id: 'T01', kpi: 'hold', group: 'tLong', scope: 'both', pol: 'pos', sev: 2, title: 'Solido negli scambi lunghi',
      when: function (c) { var l = c.k.hold.long; if (l.n < T.minBand) return null; return l.v >= T.longGood ? { mag: Math.min(1, (l.v - 50) / 20), vars: { v: fmt(l.v), n: l.n } } : null; },
      evidence: 'Vince il {v}% degli scambi da 9 colpi in su ({n} punti).',
      reading: 'Quando lo scambio si allunga {nome} è più affidabile dell’avversario: è un’arma. Conviene portare la partita su questo terreno, soprattutto nelle giornate in cui i colpi non entrano.',
      work: 'Usare lo scambio lungo come piano B consapevole: margine, profondità, pazienza.' },
    { id: 'T02', kpi: 'hold', group: 'tLong', scope: 'both', pol: 'neg', sev: 2, title: 'Perde campo quando lo scambio si allunga',
      when: function (c) { var l = c.k.hold.long, m = c.k.hold.mid; if (l.n < T.minBand) return null; return (l.v < T.longBad && (m.v == null || l.v < m.v)) ? { mag: Math.min(1, (50 - l.v) / 20), vars: { v: fmt(l.v), m: fmt(m.v) } } : null; },
      evidence: 'Vince il {v}% degli scambi lunghi contro il {m}% di quelli da 5 a 8 colpi.',
      reading: 'Dopo molti colpi {nome} perde la capacità di tenere: o forza l’uscita dallo scambio, o perde profondità e subisce.',
      work: 'Allenare la palla “di attesa”: alta, profonda, al centro. Rally lunghi a punteggio.' },
    { id: 'T03', kpi: 'hold', group: 'tAtt', scope: 'both', pol: 'neg', sev: 1, title: 'Attacca troppo poco',
      when: function (c) { var a = c.k.hold.attWin; var ratio = c.k.n ? a.n / c.k.n : 0; if (c.k.n < T.minPts || a.n < 3) return null; return (ratio < T.attFew && a.v >= T.attGood) ? { mag: 0.5, vars: { v: fmt(a.v), n: a.n } } : null; },
      evidence: 'Quando attacca vince il {v}% dei punti, ma lo fa raramente ({n} volte).',
      reading: 'L’attacco funziona: {nome} è prudente oltre il necessario e lascia l’iniziativa all’avversario su palle che potrebbe sfruttare.',
      work: 'Riconoscere la palla corta e prendersela: esercizi con obbligo di entrare in campo sulla palla che rimbalza prima della linea del servizio.' },
    { id: 'T04', kpi: 'hold', group: 'tRet', scope: 'both', pol: 'neg', sev: 2, title: 'Risposta instabile',
      when: function (c) { var r = c.k.hold.retIn; if (r.n < 20) return null; return r.v < T.retInLow ? { mag: Math.min(1, (T.retInLow - r.v) / 20), vars: { v: fmt(r.v) } } : null; },
      evidence: 'Risposta in campo nel {v}% dei punti in risposta.',
      reading: 'Ogni risposta fuori è un punto regalato senza scambio. Spesso dipende da preparazione tardiva o da risposte troppo ambiziose sulla seconda.',
      work: 'Risposta bloccata e profonda al centro sulla prima; più spinta solo sulla seconda.' },

    { id: 'V01', kpi: 'plus1', group: 'vBuild', scope: 'both', pol: 'neg', sev: 2, title: 'Il servizio non costruisce',
      when: function (c) { var a = c.k.plus1.all; if (a.n < 25) return null; return a.err3 >= T.p1ErrHigh ? { mag: Math.min(1, a.err3 / 15), vars: { e: fmt(a.err3), w: fmt(a.within) } } : null; },
      evidence: 'Sul colpo dopo il servizio sbaglia nel {e}% dei punti al servizio; chiude entro il +1 nel {w}%.',
      reading: 'Il servizio prepara la palla giusta, ma il colpo successivo viene forzato. Il vantaggio costruito si perde sul +1.',
      work: 'Schema servizio + diritto a uscire sul lato aperto, con il +1 profondo e non vincente. Ripetizioni in serie.' },
    { id: 'V02', kpi: 'plus1', group: 'vSec', scope: 'both', pol: 'neg', sev: 1, title: 'Seconda passiva',
      when: function (c) { var f = c.k.plus1.first, s = c.k.plus1.second; if (f.n < 15 || s.n < 10) return null; var g = f.within - s.within; return g >= T.secGap ? { mag: Math.min(1, g / 30), vars: { f: fmt(f.within), s: fmt(s.within) } } : null; },
      evidence: 'Entro il +1 chiude il {f}% dei punti con la prima ma solo il {s}% con la seconda.',
      reading: 'Con la seconda {nome} perde subito l’iniziativa: la risposta avversaria lo mette in difesa.',
      work: 'Seconda con più profondità e un +1 di contenimento alto e profondo.' },

    { id: 'R01', kpi: 'press', group: 'rMain', scope: 'both', pol: 'neg', sev: 3, title: 'Fretta sotto pressione',
      when: function (c) { var p = c.k.press; if (p.p.n < T.minPress) return null; return (p.d.ue >= T.prUe && p.d.len <= T.prLen) ? { mag: Math.min(1, p.d.ue / 12), vars: { ue: fmt(p.d.ue), len: fmt(-p.d.len, 1), n: p.p.n } } : null; },
      evidence: 'Nei punti che pesano gli errori gratuiti salgono di {ue} punti e gli scambi durano {len} colpi in meno ({n} punti).',
      reading: 'Il problema è decisionale ed emotivo, non tecnico: sotto pressione {nome} vuole chiudere subito il punto e sceglie il colpo più rischioso.',
      work: 'Routine tra un punto e l’altro e regola “un colpo in più” sui punti importanti. In allenamento: game che partono dal 30-30.' },
    { id: 'R02', kpi: 'press', group: 'rMain', scope: 'both', pol: 'neg', sev: 2, title: 'Diventa passivo sotto pressione',
      when: function (c) { var p = c.k.press; if (p.p.n < T.minPress) return null; return (p.d.len >= T.prLenUp && p.d.won <= T.prWon && p.d.ue < T.prUe) ? { mag: Math.min(1, -p.d.won / 20), vars: { len: fmt(p.d.len, 1), w: fmt(-p.d.won) } } : null; },
      evidence: 'Sotto pressione gli scambi durano {len} colpi in più e i punti vinti calano di {w} punti.',
      reading: 'Non sbaglia di più, ma smette di comandare: spinge la palla e aspetta l’errore, lasciando l’iniziativa all’avversario.',
      work: 'Allenare la scelta del colpo “sicuro ma attivo” (profondo e carico) sui punti importanti.' },
    { id: 'R03', kpi: 'press', group: 'rMain', scope: 'both', pol: 'neg', sev: 1, title: 'L’avversario alza il livello',
      when: function (c) { var p = c.k.press; if (p.p.n < T.minPress) return null; return (p.d.won <= T.prWon && Math.abs(p.d.ue) < T.prUe && Math.abs(p.d.len) < T.prLenUp) ? { mag: Math.min(1, -p.d.won / 25), vars: { w: fmt(-p.d.won) } } : null; },
      evidence: 'Sotto pressione i punti vinti calano di {w} punti, ma errori e lunghezza degli scambi restano stabili.',
      reading: 'Il comportamento di {nome} non cambia: è l’avversario a giocare meglio i punti importanti. Non c’è un problema emotivo evidente.',
      work: 'Preparare schemi specifici per i punti importanti (servizio e risposta di riferimento).' },
    { id: 'R04', kpi: 'press', group: 'rServe', scope: 'both', pol: 'neg', sev: 2, title: 'Servizio teso nei punti importanti',
      when: function (c) { var p = c.k.press; if (p.p.n < T.minPress) return null; return (p.d.first <= T.prFirst || p.d.df >= T.prDf) ? { mag: Math.min(1, Math.max(-p.d.first / 20, p.d.df / 10)), vars: { f: fmt(p.d.first), d: fmt(p.d.df) } } : null; },
      evidence: 'Nei punti che pesano la percentuale di prime cambia di {f} punti e i doppi falli di {d} punti per 100 servizi.',
      reading: 'È il gesto del servizio a soffrire la tensione: lancio e ritmo si accorciano.',
      work: 'Routine fissa prima del servizio (respiro, rimbalzi, bersaglio). Servire in allenamento sempre con un punteggio simulato.' },
    { id: 'R05', kpi: 'press', group: 'rMain', scope: 'both', pol: 'pos', sev: 2, title: 'Regge la pressione',
      when: function (c) { var p = c.k.press; if (p.p.n < T.minPress) return null; return (p.d.won >= 0 && p.d.ue <= 1) ? { mag: 0.6, vars: { w: fmt(p.p.won) } } : null; },
      evidence: 'Nei punti che pesano vince il {w}%, come o più che nei punti normali.',
      reading: '{nome} mantiene le stesse scelte quando il punteggio si fa pesante. È una base su cui costruire.',
      work: 'Continuare a giocare i punti importanti con lo stesso schema degli altri.' },

    { id: 'Y01', kpi: 'psych', group: 'yReset', scope: 'both', pol: 'neg', sev: 3, title: 'Si porta dietro l’errore',
      when: function (c) { var y = c.k.psych; if (y.after.n < T.minAfter || y.reset == null) return null; return y.reset < T.resetLow ? { mag: Math.min(1, (1 - y.reset) / 0.3), vars: { a: fmt(y.after.v), b: fmt(c.k.clean.v) } } : null; },
      evidence: 'Dopo un errore gioca pulito il {a}% dei punti, contro il {b}% abituale.',
      reading: 'L’errore non finisce con il punto: {nome} resta sul colpo sbagliato e il punto dopo è più fragile.',
      work: 'Routine di reset dopo l’errore (girarsi, sistemare le corde, respiro) e un obiettivo semplice per il punto successivo: prima in campo o risposta al centro.' },
    { id: 'Y02', kpi: 'psych', group: 'yChain', scope: 'match', pol: 'neg', sev: 2, title: 'Errori a catena',
      when: function (c) { var y = c.k.psych; return y.chains >= T.chains ? { mag: Math.min(1, y.chains / 6), vars: { n: y.chains } } : null; },
      evidence: '{n} volte ha commesso due o più errori di fila.',
      reading: 'Gli errori arrivano a grappoli: un errore ne porta un altro, segno che la frustrazione entra nella scelta del colpo.',
      work: 'Dopo un errore: il punto successivo si gioca con margine ampio, senza cercare di “recuperare”.' },
    { id: 'Y03', kpi: 'psych', group: 'yBreak', scope: 'both', pol: 'neg', sev: 2, title: 'Crollo dopo il break subito',
      when: function (c) { var b2 = c.k.psych.afterBreak; if (b2.n < 8) return null; return b2.d <= T.afterBreak ? { mag: Math.min(1, -b2.d / 25), vars: { v: fmt(b2.v), d: fmt(-b2.d) } } : null; },
      evidence: 'Nel game dopo un break subito gioca pulito il {v}% dei punti ({d} punti sotto il suo livello).',
      reading: 'Perdere il servizio pesa più del dovuto: il game successivo diventa quello dei regali.',
      work: 'Allenare la ripartenza: game in risposta che iniziano dopo un break simulato, con obiettivo di tenere almeno 3 scambi oltre il 4° colpo.' },
    { id: 'Y04', kpi: 'psych', group: 'yReset', scope: 'both', pol: 'pos', sev: 2, title: 'Reset solido',
      when: function (c) { var y = c.k.psych; if (y.after.n < T.minAfter || y.reset == null) return null; return y.reset >= T.resetGood ? { mag: 0.6, vars: { a: fmt(y.after.v) } } : null; },
      evidence: 'Dopo un errore gioca pulito il {a}% dei punti: l’errore non lo condiziona.',
      reading: '{nome} chiude l’errore con il punto e riparte. È una qualità mentale preziosa.',
      work: 'Consolidare la routine che usa già.' }
  ];

  var KPI_W = { clean: 1.2, serve: 1, errors: 1.1, hold: 1, plus1: 0.9, press: 1.1, psych: 1.1 };

  function fill(tpl, vars, nome) {
    return tpl.replace(/\{(\w+)\}/g, function (m, k) { return k === 'nome' ? nome : (vars[k] != null ? vars[k] : m); });
  }

  // Motore: valuta → filtra per scope/campione → risolve gruppi esclusivi → ordina → testi.
  function detect(ctx, scope, nome) {
    var hits = [];
    CATALOG.forEach(function (p) {
      if (p.scope !== 'both' && p.scope !== scope) return;
      var r = null;
      try { r = p.when(ctx); } catch (e) { r = null; }
      if (!r) return;
      var score = p.sev * KPI_W[p.kpi] * (0.5 + r.mag);
      hits.push({ id: p.id, kpi: p.kpi, group: p.group, pol: p.pol, sev: p.sev, title: p.title, score: score,
        evidence: fill(p.evidence, r.vars, nome), reading: fill(p.reading, r.vars, nome), work: fill(p.work, r.vars, nome) });
    });
    var byGroup = {};
    hits.forEach(function (h) { if (!byGroup[h.group] || byGroup[h.group].score < h.score) byGroup[h.group] = h; });
    var out = Object.keys(byGroup).map(function (g) { return byGroup[g]; });
    out.sort(function (a, b) { return (a.pol === b.pol ? 0 : (a.pol === 'neg' ? -1 : 1)) || b.score - a.score; });
    return out;
  }

  // ---------- Giocatori demo ----------
  var BASE = { first: 0.6, pFirst: -0.04, df: 0.12, pDf: 1.2, win: [0.5, 0.5, 0.5], ue: [0.3, 0.3, 0.3], pUe: 1.15, pLen: 0.9, pWin: -0.02, att: 0.16, attWin: 0.55, attUe: 0.3, dif: 0.18, reset: 1.1 };
  function prof(over) { return Object.assign({}, BASE, over); }
  var OPP = ['Gialli', 'Verdi', 'Neri', 'Ferri', 'Conti', 'Galli', 'Marini', 'Testa', 'Riva', 'Leone', 'Sala', 'Fontana'];
  var DATES = ['14 set', '21 set', '28 set', '5 ott', '12 ott', '19 ott', '26 ott', '2 nov', '9 nov', '16 nov', '23 nov', '30 nov'];
  function mkPlayer(id, name, initials, cat, seed, nMatches, gen) {
    var matches = [];
    for (var i = 0; i < nMatches; i++) {
      var idx = 12 - nMatches + i;
      var m = simulateMatch(seed + i * 7919, gen(i, nMatches));
      m.opp = OPP[(idx + seed) % OPP.length]; m.date = DATES[idx]; m.id = id + '-' + i;
      m.scoreText = m.score.map(function (s) { return s[0] + '-' + s[1]; }).join(' ');
      m.k = computeKpis(m.points);
      matches.push(m);
    }
    return { id: id, name: name, first: name.split(' ')[0], initials: initials, cat: cat, matches: matches };
  }
  var PLAYERS = [
    mkPlayer('mr', 'Marco Rossi', 'MR', '4ª categoria • FITP 4.2', 1201, 12, function (i, n) {
      var t = i / (n - 1); var day = [1, -1, 0.5, -1.4, 0.8, -0.6, 0.6, -0.8, 0.4, -0.3, 0.3, 0.1][i];
      return prof({ df: 0.17 - 0.07 * t + 0.05 * Math.max(0, -day), first: 0.57 + 0.04 * t, ue: [0.36 - 0.1 * t - 0.07 * day, 0.28 - 0.06 * t - 0.05 * day, 0.16], win: [0.55 + 0.02 * day, 0.56, 0.7], pUe: 1.7, pLen: 0.7, pWin: -0.03, att: 0.2, attUe: 0.68, attWin: 0.45, reset: 1.7 - 0.75 * t });
    }),
    mkPlayer('lb', 'Luca Bianchi', 'LB', '3ª categoria • FITP 3.5', 3307, 8, function (i, n) {
      var day = [0.3, -0.2, 0.2, -0.3, 0.1, -0.1, 0.2, 0][i];
      return prof({ first: 0.66, df: 0.08, ue: [0.22 - 0.04 * day, 0.25, 0.36 - 0.05 * day], win: [0.6, 0.57, 0.45], pUe: 0.7, pLen: 1.45, pWin: -0.09, att: 0.06, attWin: 0.74, attUe: 0.2, reset: 0.95 });
    })
  ];

  return { PLAYERS: PLAYERS, computeKpis: computeKpis, computeWindow: computeWindow, detect: detect, CATALOG: CATALOG, T: T, fmt: fmt };
})();

if (typeof module !== 'undefined') module.exports = KPI_ENGINE;
