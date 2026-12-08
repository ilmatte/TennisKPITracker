import type { KpiPoint, Situation } from './kpiPoints';

/** KPI · Consistenza formulas. Pure functions, ported from design/kpi-consistenza/riferimento/kpi-engine-riferimento.js
 *  (computeKpis / computeWindow) with the same output shape, so that the reference regression test compares them
 *  directly. "Errore del giocatore" = the player's double fault or free error. Every value carries `n`, the number of
 *  points (or games, attacks...) it is computed on; a value with denominator 0 is null (shown as "–"). */

export interface Rate { v: number | null; n: number }

export interface LostRate extends Rate { lost: number }

/** A rate with its numerator: `hits` of `n` (points won, returns in play...). */
export interface CountRate extends Rate { hits: number }

export interface PlusOne {
  n: number;
  /** Ace or unreturned serve: won with 2 shots or fewer. */
  unret: number;
  /** Won on the +1 (3 shots). */
  w3: number;
  /** Free error on the +1 (3 shots). */
  e3: number;
  /** % won within serve +1 (unret + w3). */
  within: number | null;
  /** % of free errors on the +1. */
  err3: number | null;
  /** Points lost on the +1 (3 shots), whatever the outcome (KPI 4 card). */
  l3: number;
  /** % of points lost on the +1. */
  lost3: number | null;
}

export interface PressureSide {
  n: number;
  won: number | null;
  first: number | null;
  dfRate: number | null;
  ue: number | null;
  len: number | null;
}

export interface SituationStat { n: number; won: number; v: number | null }

export interface ConsistencyKpis {
  /** Points played. */
  n: number;
  /** Points of matches that record the context (In attacco / In difesa): the base of the context shares. */
  nCtx: number;
  clean: Rate;
  serve: {
    /** Double faults per service game (tie-breaks excluded). */
    dfGame: number | null;
    dfN: number;
    svcGames: number;
    first: Rate;
    /** Seconda sicura: 1 − DF ÷ second serves. */
    second: Rate;
  };
  errors: {
    /** Free error rate by rally phase (1–4, 5–8, 9+ shots), double faults excluded. */
    rate: [Rate, Rate, Rate];
    total: number;
    /** Free errors in attack ÷ attacks. */
    att: { n: number; err: number | null };
    /** % of points played in defence (on the points of matches that record the context). */
    dif: Rate;
    /** KPI 2 card ("Errore · Punto perso"). Points lost by rally phase (1–4, 5–8, 9+ shots) ÷ points of the phase,
     *  double faults excluded from both; `lost` = points lost in the phase. */
    lostRate: [LostRate, LostRate, LostRate];
    /** Points lost (double faults excluded) per 100 points played (double faults excluded): main value of KPI 2. */
    lostPer100: Rate;
    /** Points with the context "In attacco" / "In difesa" (n) and those lost (lost), the share v = lost ÷ ALL the
     *  points played. */
    attLost: { n: number; lost: number; v: number | null };
    difLost: { n: number; lost: number; v: number | null };
    /** Points with a context chosen (attack or defence). */
    ctxPoints: number;
  };
  hold: {
    long: CountRate;
    mid: CountRate;
    retIn: CountRate;
    attWin: CountRate;
  };
  plus1: { all: PlusOne; first: PlusOne; second: PlusOne };
  press: {
    p: PressureSide;
    base: PressureSide;
    /** Deltas pressure − base. */
    d: { won: number | null; first: number | null; df: number | null; ue: number | null; len: number | null };
    sit: { s3030: SituationStat; deuce: SituationStat; bpC: SituationStat; bpF: SituationStat; tb: SituationStat };
  };
  psych: {
    /** Clean points right after a player error (also across games and sets). */
    after: Rate;
    /** after ÷ clean. */
    reset: number | null;
    /** Times with 2 or more player errors in a row. */
    chains: number;
    /** Longest run of points lost. */
    maxLost: number;
    /** Clean points in the game after a break suffered; d = gap from the clean level. */
    afterBreak: { v: number | null; n: number; d: number | null; clean: number };
  };
}

const pct = (a: number, b: number): number | null => b ? (a * 100) / b : null;
const dlt = (a: number | null, b: number | null): number | null => (a == null || b == null) ? null : a - b;

const isPlayerDf = (q: KpiPoint) => q.outcome === 'double_fault' && q.serving;
const isAnyDf = (q: KpiPoint) => q.outcome === 'double_fault';
const isFreeError = (q: KpiPoint) => q.outcome === 'free_error' && !q.won;
const isOpponentAce = (q: KpiPoint) => q.outcome === 'ace' && !q.serving;
/** The player's double fault or free error. */
export const isPlayerError = (q: KpiPoint) => isPlayerDf(q) || isFreeError(q);

/** KPIs of a set of points (one match, or several with distinct game indexes: see computeWindow). */
export function computeKpis(points: readonly KpiPoint[]): ConsistencyKpis {
  const P = points;
  const won = (arr: readonly KpiPoint[]) => arr.filter(q => q.won).length;
  const srv = P.filter(q => q.serving);
  const ret = P.filter(q => !q.serving);
  const df = srv.filter(isPlayerDf);
  const ue = P.filter(isFreeError);
  const notDf = (q: KpiPoint) => !isAnyDf(q);

  // Last point of every game, and the points of every game.
  const games = new Map<number, KpiPoint>();
  const gamePoints = new Map<number, KpiPoint[]>();
  for (const q of P) {
    games.set(q.game, q);
    const list = gamePoints.get(q.game);
    if (list) list.push(q); else gamePoints.set(q.game, [q]);
  }
  const svcGames = [...games.values()].filter(q => !q.tb && q.gameServer === 'player').length;
  const clean = P.filter(q => !isPlayerError(q)).length;

  const band = (lo: number, hi: number) => P.filter(q => notDf(q) && q.shots >= lo && q.shots <= hi);
  const bands = [band(1, 4), band(5, 8), band(9, 99)];
  const ueRate = bands.map(arr => ({ v: pct(arr.filter(isFreeError).length, arr.length), n: arr.length })) as [Rate, Rate, Rate];
  const winRate = bands.map(arr => ({ v: pct(won(arr), arr.length), n: arr.length, hits: won(arr) }));
  const lost = (arr: readonly KpiPoint[]) => arr.length - won(arr);
  const lostRate = bands.map(arr => ({ v: pct(lost(arr), arr.length), n: arr.length, lost: lost(arr) })) as [LostRate, LostRate, LostRate];
  const rallies = bands.flat();

  const att = P.filter(q => q.context === 'attack');
  const dif = P.filter(q => q.context === 'defense');
  const nCtx = P.filter(q => q.contextTracked).length;
  const retNoDf = ret.filter(notDf).filter(q => !isOpponentAce(q));
  const retIn = retNoDf.filter(q => q.shots >= 3 || (q.shots === 2 && q.won)).length;

  const srvNoDf = srv.filter(notDf);
  const plus1 = (arr: readonly KpiPoint[]): PlusOne => {
    const unret = arr.filter(q => q.won && q.shots <= 2).length;
    const w3 = arr.filter(q => q.won && q.shots === 3).length;
    const e3 = arr.filter(q => isFreeError(q) && q.shots === 3).length;
    const l3 = arr.filter(q => !q.won && q.shots === 3).length;
    return { n: arr.length, unret, w3, e3, within: pct(unret + w3, arr.length), err3: pct(e3, arr.length), l3, lost3: pct(l3, arr.length) };
  };

  const lens = (arr: readonly KpiPoint[]) => {
    const x = arr.filter(notDf);
    return x.length ? x.reduce((s, q) => s + q.shots, 0) / x.length : null;
  };
  const side = (arr: readonly KpiPoint[]): PressureSide => {
    const s = arr.filter(q => q.serving);
    return {
      n: arr.length,
      won: pct(won(arr), arr.length),
      first: pct(s.filter(q => !q.secondServe).length, s.length),
      dfRate: pct(s.filter(isPlayerDf).length, s.length),
      ue: pct(arr.filter(isFreeError).length, arr.length),
      len: lens(arr),
    };
  };
  const pr = side(P.filter(q => q.press));
  const base = side(P.filter(q => !q.press));
  const sitStat = (key: Situation): SituationStat => {
    const a = P.filter(q => q.sit.includes(key));
    return { n: a.length, won: won(a), v: pct(won(a), a.length) };
  };

  // Psychology: the "next point" carries over games and sets.
  const after: KpiPoint[] = [];
  let chains = 0;
  let run = 0;
  let maxLost = 0;
  let lostRun = 0;
  for (let i = 0; i < P.length; i++) {
    if (i > 0 && isPlayerError(P[i - 1])) after.push(P[i]);
    if (isPlayerError(P[i])) { run++; if (run === 2) chains++; } else run = 0;
    if (!P[i].won) { lostRun++; if (lostRun > maxLost) maxLost = lostRun; } else lostRun = 0;
  }
  const cleanPct = pct(clean, P.length);
  const afterClean = pct(after.filter(q => !isPlayerError(q)).length, after.length);
  // Game after a break suffered (the player served and lost a game that is not a tie-break).
  const gameIds = [...games.keys()].sort((a, b) => a - b);
  const afterBreakPts: KpiPoint[] = [];
  gameIds.forEach((gid, idx) => {
    const g = games.get(gid)!;
    if (!g.tb && g.gameServer === 'player' && g.gameWinner === 'opponent' && idx + 1 < gameIds.length) {
      afterBreakPts.push(...gamePoints.get(gameIds[idx + 1])!);
    }
  });
  const abCleanN = afterBreakPts.filter(q => !isPlayerError(q)).length;
  const abClean = pct(abCleanN, afterBreakPts.length);
  const seconds = srv.filter(q => q.secondServe);

  return {
    n: P.length,
    nCtx,
    clean: { v: cleanPct, n: P.length },
    serve: {
      dfGame: svcGames ? df.length / svcGames : null, dfN: df.length, svcGames,
      first: { v: pct(srv.filter(q => !q.secondServe).length, srv.length), n: srv.length },
      second: { v: pct(seconds.length - df.length, seconds.length), n: seconds.length },
    },
    errors: {
      rate: ueRate, total: ue.length,
      att: { n: att.length, err: pct(att.filter(isFreeError).length, att.length) },
      dif: { v: pct(dif.length, nCtx), n: dif.length },
      lostRate,
      lostPer100: { v: pct(lost(rallies), rallies.length), n: rallies.length },
      attLost: { n: att.length, lost: lost(att), v: pct(lost(att), P.length) },
      difLost: { n: dif.length, lost: lost(dif), v: pct(lost(dif), P.length) },
      ctxPoints: att.length + dif.length,
    },
    hold: {
      long: winRate[2], mid: winRate[1],
      retIn: { v: pct(retIn, retNoDf.length), n: retNoDf.length, hits: retIn },
      attWin: { v: pct(won(att), att.length), n: att.length, hits: won(att) },
    },
    plus1: { all: plus1(srvNoDf), first: plus1(srvNoDf.filter(q => !q.secondServe)), second: plus1(srvNoDf.filter(q => q.secondServe)) },
    press: {
      p: pr, base,
      d: { won: dlt(pr.won, base.won), first: dlt(pr.first, base.first), df: dlt(pr.dfRate, base.dfRate), ue: dlt(pr.ue, base.ue), len: dlt(pr.len, base.len) },
      sit: { s3030: sitStat('30-30'), deuce: sitStat('deuce'), bpC: sitStat('bpContro'), bpF: sitStat('bpFavore'), tb: sitStat('tb') },
    },
    psych: {
      after: { v: afterClean, n: after.length },
      reset: (afterClean != null && cleanPct) ? afterClean / cleanPct : null,
      chains, maxLost,
      afterBreak: { v: abClean, n: afterBreakPts.length, d: dlt(abClean, cleanPct), clean: abCleanN },
    },
  };
}

/** KPIs of several matches together, SUMMING their points (not averaging the per-match values). The matches are given
 *  in chronological order; their games get distinct indexes. */
export function computeWindow(matches: readonly (readonly KpiPoint[])[]): ConsistencyKpis {
  const all: KpiPoint[] = [];
  matches.forEach((points, mi) => {
    for (const q of points) all.push({ ...q, game: mi * 1000 + q.game });
  });
  return computeKpis(all);
}

/** Free errors per 100 points, double faults excluded from the points too: the same base as the main value of KPI 2
 *  (points lost per 100 played). */
export const freeErrorsPer100 = (k: ConsistencyKpis): number | null => {
  const n = k.errors.lostPer100.n;
  return n ? (k.errors.total * 100) / n : null;
};
