import type { ConsistencyKpis } from './consistencyKpis';
import { fmt } from './format';
import type { KpiThresholds } from './thresholds';

/** Catalog of the KPI · Consistenza patterns: each one recognises a pattern in the KPIs and carries the predefined
 *  analysis texts. Data-driven: adding a pattern means adding an entry here (and its texts), never changing the engine
 *  (detectPatterns). Conditions, thresholds and texts are those of design/kpi-consistenza/riferimento
 *  (kpi-engine-riferimento.js, catalogo-pattern.json). */

export type KpiKey = 'clean' | 'serve' | 'errors' | 'hold' | 'plus1' | 'press' | 'psych';
export type PatternScope = 'match' | 'trend' | 'both';
export type PatternPolarity = 'neg' | 'pos';

/** Per-match series of the trend window (chronological), for the trend patterns. */
export interface PatternSeries {
  clean: (number | null)[];
  first: (number | null)[];
  dfGame: (number | null)[];
}

export interface PatternContext {
  /** KPIs of the match or of the window. */
  k: ConsistencyKpis;
  /** Per-match series (trend only; empty arrays for a single match). */
  series: PatternSeries;
  /** Thresholds for the selected player. */
  t: KpiThresholds;
}

export interface PatternHit {
  /** Intensity 0..1. */
  magnitude: number;
  /** Values for the {placeholders} of the texts, already formatted (numbers are formatted by the engine). */
  vars: Record<string, string | number>;
}

export interface Pattern {
  id: string;
  kpi: KpiKey;
  scope: PatternScope;
  /** neg: da allenare; pos: punto di forza. */
  polarity: PatternPolarity;
  severity: 1 | 2 | 3;
  /** Mutually exclusive patterns share a group: only the highest score is kept. */
  group: string;
  /** Enough data for a reliable reading: no analysis without it. */
  minSample: (ctx: PatternContext) => boolean;
  when: (ctx: PatternContext) => PatternHit | null;
  title: string;
  /** "Cosa dicono i dati": template with {placeholders} and {nome}. */
  evidence: string;
  /** "Lettura tecnica". */
  reading: string;
  /** "Su cosa lavorare". */
  work: string;
  /** Why the pattern fired, with the real thresholds of its condition (info tooltip). Optional. */
  why?: string;
}

const min = (values: readonly (number | null)[]) => Math.min(...values.map(v => v ?? 0));
const max = (values: readonly (number | null)[]) => Math.max(...values.map(v => v ?? 0));
const avg = (values: readonly (number | null)[]) => values.reduce<number>((s, x) => s + (x ?? 0), 0) / values.length;
const clamp1 = (x: number) => Math.min(1, x);
/** Comparisons with a missing value are false, as in the reference engine (null >= x is false for x > 0). */
const num = (v: number | null | undefined) => v ?? NaN;

type Texts = Pick<Pattern, 'title' | 'evidence' | 'reading' | 'work' | 'why'>;

/** Pattern texts, verbatim from catalogo-pattern.json (P02 renamed "Il peggiore si alza"; P03 is its mirror). `why`
 *  explains the condition that fired, with the thresholds passed in the vars. */
const TEXTS: Record<string, Texts> = {
  P01: {
    title: "Livello altalenante",
    evidence: "Nelle ultime partite i punti puliti vanno da {min}% a {max}%: {range} punti di differenza tra la giornata migliore e la peggiore.",
    reading: "Il problema non è il livello massimo ma la distanza tra le giornate buone e quelle storte. È il segnale tipico di chi gioca “a sensazione”: quando il colpo entra rischia di più, quando non entra non ha uno schema di riserva.",
    work: "Definire con {nome} un piano di gioco “di base” (palla alta e profonda al centro, diagonale lunga) da usare appena il livello scende. In allenamento: serie a punteggio in cui conta solo non regalare punti.",
    why: "Rilevato perché sulle {partite} partite della finestra i punti puliti vanno da {min}% a {max}%: {range} punti di differenza, almeno {soglia} richiesti (servono almeno {minPartite} partite).",
  },
  P02: {
    title: "Il peggiore si alza",
    evidence: "La partita peggiore è passata da {prima}% a {dopo}% di punti puliti.",
    reading: "Anche nelle giornate no {nome} regala meno di prima. È esattamente l’obiettivo del progetto: ridurre la varianza, non inseguire il picco.",
    work: "Mantenere le routine che stanno funzionando. Alzare gradualmente l’intensità delle situazioni di gioco in allenamento.",
    why: "Rilevato perché il Peggiore è salito da {prima}% ({gruppoPrima}) a {dopo}% ({gruppoDopo}): +{diff} punti, almeno {soglia} richiesti (servono almeno {minPartite} partite).",
  },
  P03: {
    title: "Il peggiore si abbassa",
    evidence: "La partita peggiore è passata da {prima}% a {dopo}% di punti puliti.",
    reading: "Nelle giornate no {nome} regala più di prima: le giornate storte si stanno allargando. È la direzione opposta all’obiettivo del progetto: la varianza cresce, e il picco non basta a compensarla.",
    work: "Rivedere le routine che non stanno reggendo nelle giornate no. Abbassare l’intensità delle situazioni di gioco in allenamento finché il peggiore non torna a salire.",
    why: "Rilevato perché il Peggiore è sceso da {prima}% ({gruppoPrima}) a {dopo}% ({gruppoDopo}): −{diff} punti, almeno {soglia} richiesti (servono almeno {minPartite} partite).",
  },
  S01: {
    title: "Seconda di servizio a rischio",
    evidence: "{dfg} doppi falli per game di servizio; la seconda entra nel {sec}% dei casi.",
    reading: "Con questa frequenza il doppio fallo regala quasi un punto ogni due game al servizio. Di solito la causa è una seconda giocata come una prima più lenta, senza abbastanza rotazione per avere margine sopra la rete.",
    work: "Seconda con più kick o slice e bersaglio ampio al centro del riquadro. Serie da 10 seconde di fila: obiettivo almeno 9 dentro prima di aumentare velocità.",
  },
  S02: {
    title: "Prima e doppi falli salgono insieme",
    evidence: "Nelle ultime partite la percentuale di prime è salita di {df1} punti, ma anche i doppi falli per game (+{dd}).",
    reading: "La prima più prudente lascia meno margine alla seconda solo in apparenza: in realtà {nome} sta spostando il rischio sulla seconda, che diventa il colpo più fragile.",
    work: "Allenare la seconda come colpo autonomo, con la sua routine e il suo bersaglio, non come “prima rallentata”.",
  },
  S03: {
    title: "Poche prime in campo",
    evidence: "Prime in campo al {f}%.",
    reading: "Sotto questa soglia la seconda viene giocata troppo spesso e l’avversario risponde con più aggressività. Spesso è una questione di ritmo e lancio di palla, non di potenza.",
    work: "Prima al 75–80% della velocità con bersaglio preciso. Lavoro su lancio e ritmo prima di aumentare la velocità.",
  },
  E01: {
    title: "Punti regalati nei primi colpi",
    evidence: "Errore gratuito nel {v}% dei punti chiusi entro il 4° colpo ({n} punti).",
    reading: "Gli errori arrivano su risposta e colpo dopo il servizio: {nome} cerca di comandare troppo presto, prima di aver costruito una palla vantaggiosa.",
    work: "Risposta profonda al centro e primo colpo dopo il servizio “di posizione”: profondo, senza cercare il vincente. Esercizio: punti in cui il vincente vale solo dal 5° colpo.",
  },
  E02: {
    title: "Cede in costruzione",
    evidence: "Errore gratuito nel {v}% degli scambi da 5 a 8 colpi ({n} punti).",
    reading: "È la fase in cui si decide se accelerare. Gli errori qui indicano che {nome} cambia ritmo o direzione su palle non ancora favorevoli.",
    work: "Regola semplice: si accelera solo su palla corta o centrale. Esercizio a tre colpi “neutro-neutro-attacco” con scelta guidata.",
  },
  E03: {
    title: "Cala nel rally lungo",
    evidence: "Errore gratuito nel {v}% degli scambi da 9 colpi in su ({n} punti).",
    reading: "Negli scambi lunghi gli errori sono più legati a pazienza e lucidità (o tenuta fisica) che alla tecnica: dopo molti colpi cala l’attenzione sul margine.",
    work: "Rally a obiettivo (20 colpi in diagonale con margine sopra la rete). Lavoro di resistenza specifica.",
  },
  E04: {
    title: "Attacco precipitoso",
    evidence: "Errore gratuito nel {v}% degli attacchi ({n} attacchi).",
    reading: "La scelta di attaccare c’è, ma su palle sbagliate: troppo profonde, troppo alte o in corsa. Il problema è decisionale più che tecnico.",
    work: "Attaccare solo da dentro il campo. Esercizio: l’allenatore alterna palle corte e profonde, {nome} attacca solo le corte e sulle profonde gioca in sicurezza.",
  },
  T01: {
    title: "Solido negli scambi lunghi",
    evidence: "Vince il {v}% degli scambi da 9 colpi in su ({n} punti).",
    reading: "Quando lo scambio si allunga {nome} è più affidabile dell’avversario: è un’arma. Conviene portare la partita su questo terreno, soprattutto nelle giornate in cui i colpi non entrano.",
    work: "Usare lo scambio lungo come piano B consapevole: margine, profondità, pazienza.",
  },
  T02: {
    title: "Perde campo quando lo scambio si allunga",
    evidence: "Vince il {v}% degli scambi lunghi contro il {m}% di quelli da 5 a 8 colpi.",
    reading: "Dopo molti colpi {nome} perde la capacità di tenere: o forza l’uscita dallo scambio, o perde profondità e subisce.",
    work: "Allenare la palla “di attesa”: alta, profonda, al centro. Rally lunghi a punteggio.",
  },
  T03: {
    title: "Attacca troppo poco",
    evidence: "Quando attacca vince il {v}% dei punti, ma lo fa raramente ({n} volte).",
    reading: "L’attacco funziona: {nome} è prudente oltre il necessario e lascia l’iniziativa all’avversario su palle che potrebbe sfruttare.",
    work: "Riconoscere la palla corta e prendersela: esercizi con obbligo di entrare in campo sulla palla che rimbalza prima della linea del servizio.",
  },
  T04: {
    title: "Risposta instabile",
    evidence: "Risposta in campo nel {v}% dei punti in risposta.",
    reading: "Ogni risposta fuori è un punto regalato senza scambio. Spesso dipende da preparazione tardiva o da risposte troppo ambiziose sulla seconda.",
    work: "Risposta bloccata e profonda al centro sulla prima; più spinta solo sulla seconda.",
  },
  V01: {
    title: "Il servizio non costruisce",
    evidence: "Sul colpo dopo il servizio sbaglia nel {e}% dei punti al servizio; chiude entro il +1 nel {w}%.",
    reading: "Il servizio prepara la palla giusta, ma il colpo successivo viene forzato. Il vantaggio costruito si perde sul +1.",
    work: "Schema servizio + diritto a uscire sul lato aperto, con il +1 profondo e non vincente. Ripetizioni in serie.",
  },
  V02: {
    title: "Seconda passiva",
    evidence: "Entro il +1 chiude il {f}% dei punti con la prima ma solo il {s}% con la seconda.",
    reading: "Con la seconda {nome} perde subito l’iniziativa: la risposta avversaria lo mette in difesa.",
    work: "Seconda con più profondità e un +1 di contenimento alto e profondo.",
  },
  R01: {
    title: "Fretta sotto pressione",
    evidence: "Nei punti che pesano gli errori gratuiti salgono di {ue} punti e gli scambi durano {len} colpi in meno ({n} punti).",
    reading: "Il problema è decisionale ed emotivo, non tecnico: sotto pressione {nome} vuole chiudere subito il punto e sceglie il colpo più rischioso.",
    work: "Routine tra un punto e l’altro e regola “un colpo in più” sui punti importanti. In allenamento: game che partono dal 30-30.",
  },
  R02: {
    title: "Diventa passivo sotto pressione",
    evidence: "Sotto pressione gli scambi durano {len} colpi in più e i punti vinti calano di {w} punti.",
    reading: "Non sbaglia di più, ma smette di comandare: spinge la palla e aspetta l’errore, lasciando l’iniziativa all’avversario.",
    work: "Allenare la scelta del colpo “sicuro ma attivo” (profondo e carico) sui punti importanti.",
  },
  R03: {
    title: "L’avversario alza il livello",
    evidence: "Sotto pressione i punti vinti calano di {w} punti, ma errori e lunghezza degli scambi restano stabili.",
    reading: "Il comportamento di {nome} non cambia: è l’avversario a giocare meglio i punti importanti. Non c’è un problema emotivo evidente.",
    work: "Preparare schemi specifici per i punti importanti (servizio e risposta di riferimento).",
  },
  R04: {
    title: "Servizio teso nei punti importanti",
    evidence: "Nei punti che pesano la percentuale di prime cambia di {f} punti e i doppi falli di {d} punti per 100 servizi.",
    reading: "È il gesto del servizio a soffrire la tensione: lancio e ritmo si accorciano.",
    work: "Routine fissa prima del servizio (respiro, rimbalzi, bersaglio). Servire in allenamento sempre con un punteggio simulato.",
  },
  R05: {
    title: "Regge la pressione",
    evidence: "Nei punti che pesano vince il {w}%, come o più che nei punti normali.",
    reading: "{nome} mantiene le stesse scelte quando il punteggio si fa pesante. È una base su cui costruire.",
    work: "Continuare a giocare i punti importanti con lo stesso schema degli altri.",
  },
  Y01: {
    title: "Si porta dietro l’errore",
    evidence: "Dopo un errore gioca pulito il {a}% dei punti, contro il {b}% abituale.",
    reading: "L’errore non finisce con il punto: {nome} resta sul colpo sbagliato e il punto dopo è più fragile.",
    work: "Routine di reset dopo l’errore (girarsi, sistemare le corde, respiro) e un obiettivo semplice per il punto successivo: prima in campo o risposta al centro.",
  },
  Y02: {
    title: "Errori a catena",
    evidence: "{n} volte ha commesso due o più errori di fila.",
    reading: "Gli errori arrivano a grappoli: un errore ne porta un altro, segno che la frustrazione entra nella scelta del colpo.",
    work: "Dopo un errore: il punto successivo si gioca con margine ampio, senza cercare di “recuperare”.",
  },
  Y03: {
    title: "Crollo dopo il break subito",
    evidence: "Nel game dopo un break subito gioca pulito il {v}% dei punti ({d} punti sotto il suo livello).",
    reading: "Perdere il servizio pesa più del dovuto: il game successivo diventa quello dei regali.",
    work: "Allenare la ripartenza: game in risposta che iniziano dopo un break simulato, con obiettivo di tenere almeno 3 scambi oltre il 4° colpo.",
  },
  Y04: {
    title: "Reset solido",
    evidence: "Dopo un errore gioca pulito il {a}% dei punti: l’errore non lo condiziona.",
    reading: "{nome} chiude l’errore con il punto e riparte. È una qualità mentale preziosa.",
    work: "Consolidare la routine che usa già.",
  },
};

type Definition = Omit<Pattern, keyof Texts>;

const phase = (index: 0 | 1 | 2): Pick<Definition, 'minSample' | 'when'> => ({
  minSample: c => c.k.errors.rate[index].n >= c.t.minBand,
  when: c => {
    const r = c.k.errors.rate;
    const v = num(r[index].v);
    const others = [0, 1, 2].filter(i => i !== index).map(i => r[i].v || 0);
    const highest = v >= c.t.phaseUe && others.every(o => v >= o);
    return highest ? { magnitude: clamp1(v / 25), vars: { v: fmt(v), n: r[index].n } } : null;
  },
});

/** Minimum matches of the window for the clean-points patterns (P01, P02, P03). */
export const CLEAN_MIN_MATCHES = 2;
/** Minimum change of the worst match (percentage points) for P02 / P03. */
export const WORST_SHIFT = 3;

const olderGroup = (n: number) => n === 1 ? 'la partita più vecchia' : `le ${n} partite più vecchie`;
const recentGroup = (n: number) => n === 1 ? 'la partita più recente' : `le ${n} partite più recenti`;

/** P02 (direction +1) / P03 (−1): the window split in two halves, the worst match of the recent half vs the worst
 *  of the older half; fires when it moved by at least WORST_SHIFT points in the given direction. */
function worstShift(s: readonly (number | null)[], direction: 1 | -1): PatternHit | null {
  const half = Math.floor(s.length / 2);
  const before = min(s.slice(0, half));
  const after = min(s.slice(half));
  const shift = (after - before) * direction;
  return shift >= WORST_SHIFT ? { magnitude: clamp1(shift / 10), vars: {
    prima: fmt(before), dopo: fmt(after), diff: fmt(shift), soglia: fmt(WORST_SHIFT), minPartite: CLEAN_MIN_MATCHES,
    gruppoPrima: olderGroup(half), gruppoDopo: recentGroup(s.length - half),
  } } : null;
}

const pressureSample = (c: PatternContext) => c.k.press.p.n >= c.t.minPress;

const DEFINITIONS: Definition[] = [
  { id: 'P01', kpi: 'clean', group: 'cleanVar', scope: 'trend', polarity: 'neg', severity: 3,
    minSample: c => c.series.clean.length >= CLEAN_MIN_MATCHES,
    when: c => {
      const s = c.series.clean;
      const range = max(s) - min(s);
      return range >= c.t.cleanRange ? { magnitude: clamp1(range / 25), vars: {
        range: fmt(range), min: fmt(min(s)), max: fmt(max(s)),
        partite: s.length, soglia: fmt(c.t.cleanRange), minPartite: CLEAN_MIN_MATCHES,
      } } : null;
    } },
  // P02 / P03: the same comparison, mirrored. Same group: only one of them can be active (they also exclude each other
  // by construction). P03 is negative, so it ranks among the "da allenare", below P01 (lower severity).
  { id: 'P02', kpi: 'clean', group: 'cleanFloor', scope: 'trend', polarity: 'pos', severity: 2,
    minSample: c => c.series.clean.length >= CLEAN_MIN_MATCHES,
    when: c => worstShift(c.series.clean, +1) },
  { id: 'P03', kpi: 'clean', group: 'cleanFloor', scope: 'trend', polarity: 'neg', severity: 2,
    minSample: c => c.series.clean.length >= CLEAN_MIN_MATCHES,
    when: c => worstShift(c.series.clean, -1) },

  { id: 'S01', kpi: 'serve', group: 'srvDf', scope: 'both', polarity: 'neg', severity: 3,
    minSample: c => c.k.serve.svcGames >= 5,
    when: c => {
      const s = c.k.serve;
      return num(s.dfGame) > c.t.dfGame ? { magnitude: clamp1(num(s.dfGame) / 1.2), vars: { dfg: fmt(s.dfGame, 2), sec: fmt(s.second.v) } } : null;
    } },
  { id: 'S02', kpi: 'serve', group: 'srvTrend', scope: 'trend', polarity: 'neg', severity: 2,
    minSample: c => c.series.first.length >= 4,
    when: c => {
      const f = c.series.first;
      const d = c.series.dfGame;
      const half = Math.floor(f.length / 2);
      const firstUp = avg(f.slice(half)) - avg(f.slice(0, half));
      const dfUp = avg(d.slice(half)) - avg(d.slice(0, half));
      return firstUp >= 3 && dfUp >= 0.12 ? { magnitude: clamp1(dfUp / 0.5), vars: { df1: fmt(firstUp), dd: fmt(dfUp, 2) } } : null;
    } },
  { id: 'S03', kpi: 'serve', group: 'srvFirst', scope: 'both', polarity: 'neg', severity: 2,
    minSample: c => c.k.serve.first.n >= 30,
    when: c => {
      const f = num(c.k.serve.first.v);
      return f < c.t.firstLow ? { magnitude: clamp1((c.t.firstLow - f) / 15), vars: { f: fmt(f) } } : null;
    } },

  { id: 'E01', kpi: 'errors', group: 'ePhase', scope: 'both', polarity: 'neg', severity: 3, ...phase(0) },
  { id: 'E02', kpi: 'errors', group: 'ePhase', scope: 'both', polarity: 'neg', severity: 2, ...phase(1) },
  { id: 'E03', kpi: 'errors', group: 'ePhase', scope: 'both', polarity: 'neg', severity: 2, ...phase(2) },
  { id: 'E04', kpi: 'errors', group: 'eAtt', scope: 'both', polarity: 'neg', severity: 3,
    minSample: c => c.k.errors.att.n >= c.t.minAtt,
    when: c => {
      const a = c.k.errors.att;
      return num(a.err) >= c.t.attErr ? { magnitude: clamp1(num(a.err) / 60), vars: { v: fmt(a.err), n: a.n } } : null;
    } },

  { id: 'T01', kpi: 'hold', group: 'tLong', scope: 'both', polarity: 'pos', severity: 2,
    minSample: c => c.k.hold.long.n >= c.t.minBand,
    when: c => {
      const l = c.k.hold.long;
      return num(l.v) >= c.t.longGood ? { magnitude: clamp1((num(l.v) - 50) / 20), vars: { v: fmt(l.v), n: l.n } } : null;
    } },
  { id: 'T02', kpi: 'hold', group: 'tLong', scope: 'both', polarity: 'neg', severity: 2,
    minSample: c => c.k.hold.long.n >= c.t.minBand,
    when: c => {
      const l = c.k.hold.long;
      const m = c.k.hold.mid;
      return num(l.v) < c.t.longBad && (m.v == null || num(l.v) < m.v)
        ? { magnitude: clamp1((50 - num(l.v)) / 20), vars: { v: fmt(l.v), m: fmt(m.v) } } : null;
    } },
  // Attack share on the points of matches that record the context: matches recorded before the chips are missing
  // data, not "no attacks".
  { id: 'T03', kpi: 'hold', group: 'tAtt', scope: 'both', polarity: 'neg', severity: 1,
    minSample: c => c.k.nCtx >= c.t.minPts && c.k.hold.attWin.n >= 3,
    when: c => {
      const a = c.k.hold.attWin;
      const ratio = c.k.nCtx ? a.n / c.k.nCtx : 0;
      return ratio < c.t.attFew && num(a.v) >= c.t.attGood ? { magnitude: 0.5, vars: { v: fmt(a.v), n: a.n } } : null;
    } },
  { id: 'T04', kpi: 'hold', group: 'tRet', scope: 'both', polarity: 'neg', severity: 2,
    minSample: c => c.k.hold.retIn.n >= 20,
    when: c => {
      const r = num(c.k.hold.retIn.v);
      return r < c.t.retInLow ? { magnitude: clamp1((c.t.retInLow - r) / 20), vars: { v: fmt(r) } } : null;
    } },

  { id: 'V01', kpi: 'plus1', group: 'vBuild', scope: 'both', polarity: 'neg', severity: 2,
    minSample: c => c.k.plus1.all.n >= 25,
    when: c => {
      const a = c.k.plus1.all;
      return num(a.err3) >= c.t.p1ErrHigh ? { magnitude: clamp1(num(a.err3) / 15), vars: { e: fmt(a.err3), w: fmt(a.within) } } : null;
    } },
  { id: 'V02', kpi: 'plus1', group: 'vSec', scope: 'both', polarity: 'neg', severity: 1,
    minSample: c => c.k.plus1.first.n >= 15 && c.k.plus1.second.n >= 10,
    when: c => {
      const f = c.k.plus1.first;
      const s = c.k.plus1.second;
      const gap = num(f.within) - num(s.within);
      return gap >= c.t.secGap ? { magnitude: clamp1(gap / 30), vars: { f: fmt(f.within), s: fmt(s.within) } } : null;
    } },

  { id: 'R01', kpi: 'press', group: 'rMain', scope: 'both', polarity: 'neg', severity: 3,
    minSample: pressureSample,
    when: c => {
      const p = c.k.press;
      const ue = num(p.d.ue);
      const len = num(p.d.len);
      return ue >= c.t.prUe && len <= c.t.prLen ? { magnitude: clamp1(ue / 12), vars: { ue: fmt(ue), len: fmt(-len, 1), n: p.p.n } } : null;
    } },
  { id: 'R02', kpi: 'press', group: 'rMain', scope: 'both', polarity: 'neg', severity: 2,
    minSample: pressureSample,
    when: c => {
      const d = c.k.press.d;
      return num(d.len) >= c.t.prLenUp && num(d.won) <= c.t.prWon && num(d.ue) < c.t.prUe
        ? { magnitude: clamp1(-num(d.won) / 20), vars: { len: fmt(d.len, 1), w: fmt(-num(d.won)) } } : null;
    } },
  { id: 'R03', kpi: 'press', group: 'rMain', scope: 'both', polarity: 'neg', severity: 1,
    minSample: pressureSample,
    when: c => {
      const d = c.k.press.d;
      return num(d.won) <= c.t.prWon && Math.abs(num(d.ue)) < c.t.prUe && Math.abs(num(d.len)) < c.t.prLenUp
        ? { magnitude: clamp1(-num(d.won) / 25), vars: { w: fmt(-num(d.won)) } } : null;
    } },
  { id: 'R04', kpi: 'press', group: 'rServe', scope: 'both', polarity: 'neg', severity: 2,
    minSample: pressureSample,
    when: c => {
      const d = c.k.press.d;
      return num(d.first) <= c.t.prFirst || num(d.df) >= c.t.prDf
        ? { magnitude: clamp1(Math.max(-num(d.first) / 20, num(d.df) / 10)), vars: { f: fmt(d.first), d: fmt(d.df) } } : null;
    } },
  { id: 'R05', kpi: 'press', group: 'rMain', scope: 'both', polarity: 'pos', severity: 2,
    minSample: pressureSample,
    when: c => {
      const p = c.k.press;
      return num(p.d.won) >= 0 && num(p.d.ue) <= 1 ? { magnitude: 0.6, vars: { w: fmt(p.p.won) } } : null;
    } },

  { id: 'Y01', kpi: 'psych', group: 'yReset', scope: 'both', polarity: 'neg', severity: 3,
    minSample: c => c.k.psych.after.n >= c.t.minAfter && c.k.psych.reset != null,
    when: c => {
      const y = c.k.psych;
      return num(y.reset) < c.t.resetLow ? { magnitude: clamp1((1 - num(y.reset)) / 0.3), vars: { a: fmt(y.after.v), b: fmt(c.k.clean.v) } } : null;
    } },
  { id: 'Y02', kpi: 'psych', group: 'yChain', scope: 'match', polarity: 'neg', severity: 2,
    minSample: () => true,
    when: c => {
      const y = c.k.psych;
      return y.chains >= c.t.chains ? { magnitude: clamp1(y.chains / 6), vars: { n: y.chains } } : null;
    } },
  { id: 'Y03', kpi: 'psych', group: 'yBreak', scope: 'both', polarity: 'neg', severity: 2,
    minSample: c => c.k.psych.afterBreak.n >= 8,
    when: c => {
      const b = c.k.psych.afterBreak;
      return num(b.d) <= c.t.afterBreak ? { magnitude: clamp1(-num(b.d) / 25), vars: { v: fmt(b.v), d: fmt(-num(b.d)) } } : null;
    } },
  { id: 'Y04', kpi: 'psych', group: 'yReset', scope: 'both', polarity: 'pos', severity: 2,
    minSample: c => c.k.psych.after.n >= c.t.minAfter && c.k.psych.reset != null,
    when: c => {
      const y = c.k.psych;
      return num(y.reset) >= c.t.resetGood ? { magnitude: 0.6, vars: { a: fmt(y.after.v) } } : null;
    } },
];

export const PATTERN_CATALOG: readonly Pattern[] = DEFINITIONS.map(definition => {
  const texts = TEXTS[definition.id];
  if (!texts) throw new Error(`Testi mancanti per il pattern ${definition.id}`);
  return { ...definition, ...texts };
});

/** Weight of each KPI in the pattern score. */
export const KPI_WEIGHTS: Record<KpiKey, number> = { clean: 1.2, serve: 1, errors: 1.1, hold: 1, plus1: 0.9, press: 1.1, psych: 1.1 };

export const KPI_NAMES: Record<KpiKey, string> = {
  clean: 'Punti puliti',
  serve: 'Servizio · Doppio fallo',
  errors: 'Errore · Punto perso',
  hold: 'Tenuta dello scambio',
  plus1: 'Pattern dopo il servizio',
  press: 'Score pressure',
  psych: 'Psicologia',
};
