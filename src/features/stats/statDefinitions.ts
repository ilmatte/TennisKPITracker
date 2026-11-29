import type { StatKey, StatValue } from './matchStats';

/** How a value is shown: `pct` "56%" over "65/117"; `frac` "3/8" over "38%"; `count` "4" (over the share, if any). */
export type StatFormat = 'pct' | 'frac' | 'count';

export interface StatDefinition {
  key: StatKey;
  label: string;
  /** English TV abbreviation. */
  sigla: string;
  format: StatFormat;
  /** Double faults and unforced errors: the lower value is the better one. */
  lowerIsBetter?: boolean;
  /** What it means. */
  meaning: string;
  /** "Come lo ricaviamo": how it is computed, in plain words. */
  howTo: string;
}

export interface StatSection { title: string; note?: string; items: StatDefinition[] }

/** Rows of the statistics screen, in display order. Texts from the design board (StatisticheFinePartita, `defs`). */
export const STAT_SECTIONS: readonly StatSection[] = [
  { title: 'Servizio', items: [
    { key: 'ace', label: 'Ace', sigla: 'Aces', format: 'count',
      meaning: 'Servizi vincenti che toccano l’area di battuta senza che chi risponde riesca a colpirli con la racchetta.',
      howTo: 'punti al servizio registrati con esito «Ace».' },
    { key: 'df', label: 'Doppi falli', sigla: 'Double Faults', format: 'count', lowerIsBetter: true,
      meaning: 'Due errori consecutivi al servizio sullo stesso punto: il punto va direttamente all’avversario.',
      howTo: 'punti al servizio registrati con esito «Doppio fallo».' },
    { key: 'first', label: 'Prime in campo', sigla: '1st Serve %', format: 'pct',
      meaning: 'Percentuale di prime palle messe in campo sul totale dei punti giocati al servizio.',
      howTo: 'punti con «Solo 1ª palla» ÷ punti al servizio.' },
    { key: 'firstWon', label: 'Punti vinti con la 1ª', sigla: '1st Serve Points Won', format: 'pct',
      meaning: 'Percentuale di punti vinti quando la prima palla entra in campo.',
      howTo: 'punti vinti al servizio con «Solo 1ª palla» ÷ prime in campo.' },
    { key: 'secWon', label: 'Punti vinti con la 2ª', sigla: '2nd Serve Points Won', format: 'pct',
      meaning: 'Percentuale di punti vinti quando si è costretti a giocare la seconda palla.',
      howTo: 'punti vinti al servizio con «Anche 2ª palla» ÷ punti giocati con la seconda (doppi falli compresi).' },
    { key: 'unret', label: 'Servizi non risposti', sigla: 'Unreturned Serves', format: 'count',
      meaning: 'Servizi vincenti, compresi quelli toccati da chi risponde che non superano la rete o finiscono fuori. A differenza dell’ace, la palla viene colpita.',
      howTo: 'punti vinti al servizio con 1 o 2 colpi (ace compresi).' },
    { key: 'plus1', label: 'Servizio +1', sigla: 'Serve +1', format: 'count',
      meaning: 'Punti vinti con il primo colpo giocato subito dopo il servizio (es. servizio e dritto vincente).',
      howTo: 'punti vinti al servizio con esattamente 3 colpi.' },
  ] },
  { title: 'Risposta', items: [
    { key: 'ret1', label: 'Vinti in risposta alla 1ª', sigla: '1st Serve Return Points Won', format: 'pct',
      meaning: 'Percentuale di punti vinti rispondendo alla prima palla dell’avversario.',
      howTo: 'punti vinti quando serve l’altro con «Solo 1ª palla» ÷ sue prime in campo.' },
    { key: 'ret2', label: 'Vinti in risposta alla 2ª', sigla: '2nd Serve Return Points Won', format: 'pct',
      meaning: 'Percentuale di punti vinti rispondendo alla seconda palla dell’avversario.',
      howTo: 'punti vinti quando serve l’altro con «Anche 2ª palla» ÷ sue seconde.' },
    { key: 'bp', label: 'Palle break trasformate', sigla: 'Break Points Won / Converted', format: 'frac',
      meaning: 'Palle break trasformate su quelle avute: 3/8 significa 3 break ottenuti su 8 occasioni.',
      howTo: 'dal punteggio del game: è palla break ogni punto in cui chi risponde, vincendolo, vincerebbe il game.' },
    { key: 'retTot', label: 'Punti vinti in risposta', sigla: 'Total Return Points Won', format: 'pct',
      meaning: 'Percentuale di tutti i punti vinti quando serve l’avversario, con la prima o con la seconda.',
      howTo: 'punti vinti quando serve l’altro ÷ punti giocati in risposta (tiebreak compresi).' },
    { key: 'retIn', label: 'Risposte in campo', sigla: 'Return In Play %', format: 'pct',
      meaning: 'Percentuale di risposte rimandate oltre la rete mantenendo vivo lo scambio.',
      howTo: 'punti in risposta (esclusi i doppi falli) in cui lo scambio arriva al 3° colpo o la risposta chiude il punto (2 colpi, punto a chi risponde).' },
  ] },
  { title: 'Scambio e rendimento', items: [
    { key: 'ue', label: 'Errori non forzati', sigla: 'Unforced Errors', format: 'count', lowerIsBetter: true,
      meaning: 'Sbagli commessi in situazioni comode o neutre, senza una reale pressione dell’avversario.',
      howTo: 'tu: punti registrati con esito «Errore gratuito». Avversario: ND, i suoi errori finiscono in «Vinto» senza distinzione.' },
    { key: 'short', label: 'Scambi brevi vinti', sigla: 'Rally Length · 0–4 colpi', format: 'pct',
      meaning: 'Quota di punti vinti negli scambi brevi, da 0 a 4 colpi.',
      howTo: 'punti vinti con 1–4 colpi ÷ punti con 1–4 colpi.' },
    { key: 'mid', label: 'Scambi medi vinti', sigla: 'Rally Length · 5–8 colpi', format: 'pct',
      meaning: 'Quota di punti vinti negli scambi medi, da 5 a 8 colpi.',
      howTo: 'punti vinti con 5–8 colpi ÷ punti con 5–8 colpi.' },
    { key: 'long', label: 'Scambi lunghi vinti', sigla: 'Rally Length · 9+ colpi', format: 'pct',
      meaning: 'Quota di punti vinti negli scambi lunghi, da 9 colpi in su.',
      howTo: 'punti vinti con 9 o più colpi ÷ punti con 9 o più colpi.' },
    { key: 'tot', label: 'Punti totali vinti', sigla: 'Total Points Won', format: 'count',
      meaning: 'Punti vinti da ciascuno dall’inizio dell’incontro. Non sempre chi ne vince di più vince la partita.',
      howTo: 'tutti i punti registrati, con la quota sul totale.' },
    { key: 'tbWon', label: 'Tiebreak vinti', sigla: 'Tiebreaks Won', format: 'frac',
      meaning: 'Tiebreak vinti su quelli giocati (es. 1/1). Nel filtro di un set senza tiebreak compare «–».',
      howTo: 'game di tiebreak vinti ÷ tiebreak giocati (super tiebreak compreso).' },
    { key: 'maxPts', label: 'Max punti vinti di fila', sigla: 'Most Consecutive Points Won', format: 'count',
      meaning: 'La serie più lunga di punti vinti uno dopo l’altro.',
      howTo: 'serie più lunga di punti consecutivi vinti, in ordine di gioco (nel filtro set: solo dentro quel set).' },
    { key: 'gamesWon', label: 'Giochi vinti', sigla: 'Total Games Won', format: 'count',
      meaning: 'Game vinti da ciascuno nell’incontro, con la quota sul totale.',
      howTo: 'game vinti, contando il tiebreak come un game (come nel punteggio 7-6).' },
    { key: 'holds', label: 'Giochi vinti al servizio', sigla: 'Service Games Won', format: 'pct',
      meaning: 'Percentuale di game di servizio tenuti, cioè vinti quando si serve.',
      howTo: 'game vinti servendo ÷ game al servizio (tiebreak esclusi).' },
    { key: 'maxGames', label: 'Max giochi vinti di fila', sigla: 'Most Consecutive Games Won', format: 'count',
      meaning: 'La serie più lunga di game vinti uno dopo l’altro, anche a cavallo tra due set.',
      howTo: 'serie più lunga di game consecutivi vinti, tiebreak compreso (nel filtro set: solo dentro quel set).' },
  ] },
  { title: 'Dati non disponibili', note: 'Non registrati', items: [
    { key: 'win', label: 'Vincenti', sigla: 'Winners', format: 'count',
      meaning: 'Colpi che chiudono il punto senza che l’avversario tocchi la palla (includono quasi sempre gli ace).',
      howTo: 'non registrato: l’esito del punto non distingue un vincente da un errore dell’avversario.' },
    { key: 'fe', label: 'Errori forzati', sigla: 'Forced Errors', format: 'count',
      meaning: 'Sbagli indotti da un colpo dell’avversario particolarmente potente, angolato o profondo.',
      howTo: 'non registrato: l’app non sa se l’errore è stato provocato dall’avversario.' },
    { key: 'net', label: 'Punti a rete vinti', sigla: 'Net Points Won', format: 'pct',
      meaning: 'Percentuale di punti vinti quando si scende a rete per chiudere lo scambio.',
      howTo: 'non registrato: l’app non sa quando un giocatore va a rete.' },
  ] },
];

export const percent = (num: number, den: number) => den ? Math.round((num * 100) / den) : 0;

export interface FormattedStat {
  /** Main text ("56%", "3/8", "4", "ND", "–"). */
  main: string;
  /** Text under the value: the base ("65/117") or the share ("49%"); '' when there is none. */
  sub: string;
  /** Number used for the bar and for the best value; null for ND and "–" (no bar, never highlighted). */
  comparable: number | null;
  nd: boolean;
}

export function formatStat(value: StatValue, format: StatFormat): FormattedStat {
  if (value.kind === 'nd') return { main: 'ND', sub: '', comparable: null, nd: true };
  if (value.kind === 'count') {
    const sub = value.of !== undefined ? `${percent(value.value, value.of)}%` : '';
    return { main: String(value.value), sub, comparable: value.value, nd: false };
  }
  if (!value.den) return { main: '–', sub: format === 'frac' ? 'nessuno' : '0/0', comparable: null, nd: false };
  const pct = `${percent(value.num, value.den)}%`;
  const base = `${value.num}/${value.den}`;
  return format === 'frac'
    ? { main: base, sub: pct, comparable: value.num / value.den, nd: false }
    : { main: pct, sub: base, comparable: value.num / value.den, nd: false };
}

export interface StatComparison {
  /** Bar widths in percent: each half is its value over the larger of the two. */
  playerBar: number;
  opponentBar: number;
  best: 'player' | 'opponent' | null;
}

/** Bars and best value of a row. Nothing is highlighted on a tie, or when either side has no value. */
export function compareStat(player: FormattedStat, opponent: FormattedStat, lowerIsBetter = false): StatComparison {
  const a = player.comparable;
  const b = opponent.comparable;
  const bar = (value: number | null, max: number) => value === null || !max ? 0 : Math.round((value / max) * 100);
  const max = Math.max(a ?? 0, b ?? 0);
  const result: StatComparison = { playerBar: bar(a, max), opponentBar: bar(b, max), best: null };
  if (a !== null && b !== null && a !== b) {
    const playerBetter = lowerIsBetter ? a < b : a > b;
    result.best = playerBetter ? 'player' : 'opponent';
  }
  return result;
}
