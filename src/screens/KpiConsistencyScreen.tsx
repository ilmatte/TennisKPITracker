import './KpiConsistency.css';
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import { useFamily } from '../features/families/FamilyContextDefinition';
import { FITP_RANKING_CATEGORY_LABELS, FITP_RANKINGS } from '../features/players/fitpRankings';
import { playerShortName } from '../features/players/playerNames';
import { detectPatterns, focusPatterns, type DetectedPattern } from '../features/kpi/detectPatterns';
import { fmt } from '../features/kpi/format';
import { buildCards, buildHero, buildHeroInfo, type HeroModel, type KpiCardModel, type Tone } from '../features/kpi/kpiCards';
import { WINDOW_NOTE, kpiCopy } from '../features/kpi/kpiCopy';
import { kpiCache, windowOf, type KpiMatch, type WindowSize } from '../features/kpi/kpiView';
import { KPI_NAMES, type KpiKey } from '../features/kpi/patternCatalog';
import {
  readSelectedPlayer, storeSelectedPlayer, useKpiPlayers, useKpiThresholds, usePlayerKpiMatches, type KpiPlayer,
} from '../features/kpi/useKpiData';
import type { Player } from '../types';
import { InfoIcon } from './sharingIcons';

/** KPI · Consistenza (tab Statistiche): the KPIs of ONE player at a time, as a trend over the last 5 / 10 / all matches
 *  or for a single match, with the technical analyses produced by the pattern engine. Layout, measures and texts from
 *  design/kpi-consistenza/mockup. URL parameters (from "Fine partita"): ?view=match&player=<id>&match=<id>. */

type View = 'trend' | 'match';
type Sheet = 'player' | 'match' | null;

const MONTHS = ['GEN', 'FEB', 'MAR', 'APR', 'MAG', 'GIU', 'LUG', 'AGO', 'SET', 'OTT', 'NOV', 'DIC'];
const dayMonth = (isoDate: string) => {
  const [, month, day] = isoDate.split('-').map(Number);
  return { day: String(day || ''), mon: MONTHS[(month || 1) - 1] ?? '' };
};
const initials = (player: Player) => `${player.first_name.charAt(0)}${player.last_name.charAt(0)}`.toUpperCase() || '?';
const firstName = (player: Player | undefined) => player?.first_name || player?.last_name || 'Giocatore';

export function KpiConsistency() {
  const { activeFamily } = useFamily();
  const familyId = activeFamily?.id;
  const [searchParams, setSearchParams] = useSearchParams();
  const players = useKpiPlayers(familyId);

  // URL parameters (entry from "Fine partita") set the initial state; they are then removed from the URL.
  const [playerId, setPlayerId] = useState<string | null>(() => searchParams.get('player'));
  const [view, setView] = useState<View>(() => searchParams.get('view') === 'match' || searchParams.get('match') ? 'match' : 'trend');
  const [windowSize, setWindowSize] = useState<WindowSize>(10);
  const [matchId, setMatchId] = useState<string | null>(() => searchParams.get('match'));
  const [open, setOpen] = useState<KpiKey | null>(null);
  const [sheet, setSheet] = useState<Sheet>(null);

  useEffect(() => {
    if (!searchParams.toString()) return;
    const player = searchParams.get('player');
    if (player && familyId) storeSelectedPlayer(familyId, player);
    setSearchParams({}, { replace: true });
  }, [searchParams, setSearchParams, familyId]);

  // Selected player: the one chosen (remembered on the device), else the first with matches, else the first.
  const selected: KpiPlayer | undefined = useMemo(() => {
    if (!players?.length || !familyId) return undefined;
    const wanted = playerId ?? readSelectedPlayer(familyId);
    return players.find(p => p.player.id === wanted) ?? players.find(p => p.matchCount > 0) ?? players[0];
  }, [players, playerId, familyId]);
  const selectedId = selected?.player.id ?? null;
  const name = firstName(selected?.player);

  const matches = usePlayerKpiMatches(familyId, selectedId);
  const thresholds = useKpiThresholds(selectedId);

  function choosePlayer(id: string) {
    setPlayerId(id);
    if (familyId) storeSelectedPlayer(familyId, id);
    setMatchId(null);
    setOpen(null);
    setSheet(null);
  }

  const model = useMemo(() => {
    if (!selectedId || !matches?.length) return null;
    const windowMatches = windowOf(matches, windowSize);
    const refMatches = windowOf(matches, 10);
    const W = kpiCache.window(selectedId, `w${windowSize}`, windowMatches);
    const REF = kpiCache.window(selectedId, 'w10', refMatches);
    const current = matches.find(m => m.match.id === matchId) ?? matches[matches.length - 1];
    const isTrend = view === 'trend';
    const k = isTrend ? W : current.k;
    const series = windowMatches.map(m => m.k);
    const input = { view, k, ref: REF, series, refSeries: refMatches.map(m => m.k) };
    const patterns = detectPatterns({
      k, t: thresholds,
      series: isTrend ? { clean: series.map(s => s.clean.v), first: series.map(s => s.serve.first.v), dfGame: series.map(s => s.serve.dfGame) } : undefined,
    }, isTrend ? 'trend' : 'match', name);
    return { windowMatches, W, current, hero: buildHero(input), cards: buildCards(input), patterns };
  }, [selectedId, matches, windowSize, matchId, view, thresholds, name]);

  /** "Su cosa lavorare": opens the card of the pattern, then scrolls to its analysis and focuses it. */
  function goToPattern(pattern: DetectedPattern) {
    flushSync(() => setOpen(pattern.kpi));
    const element = document.getElementById(`kc-an-${pattern.id}`);
    if (!element) return;
    try { element.scrollIntoView?.({ behavior: 'smooth', block: 'center' }); } catch { /* Scrolling is a convenience. */ }
    element.focus({ preventScroll: true });
  }

  const lastName = selected ? playerShortName(selected.player) : '';
  const noPlayers = players !== undefined && players.length === 0;

  return <div className="kc-page">
    <header className="kc-hero">
      <svg className="kc-waves" width="390" height="120" viewBox="0 0 390 120" aria-hidden="true"><path d="M140 110C230 100 320 72 390 18V54C330 92 230 122 140 124z" fill="#2F8F3E" opacity=".45" /><path d="M220 118C290 110 345 88 390 56V78C345 104 290 122 220 124z" fill="#C8F03A" opacity=".28" /></svg>
      <div className="kc-titles">
        <span className="kc-kicker">KPI · CONSISTENZA</span>
        <h1>Statistiche</h1>
      </div>
      {selected && <button type="button" className="kc-player-button" onClick={() => setSheet('player')}
        aria-label={`Giocatore: ${selected.player.first_name} ${selected.player.last_name}. Cambia giocatore`} aria-haspopup="dialog">
        <span className="kc-avatar">{initials(selected.player)}</span>
        <span className="kc-player-name">{name}</span>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
      </button>}
      <div className="kc-segments" role="tablist" aria-label="Vista">
        <button type="button" role="tab" aria-selected={view === 'trend'} className={view === 'trend' ? 'on' : ''} onClick={() => { setView('trend'); setOpen(null); }}>Andamento</button>
        <button type="button" role="tab" aria-selected={view === 'match'} className={view === 'match' ? 'on' : ''} onClick={() => { setView('match'); setOpen(null); }}>Singola partita</button>
      </div>
    </header>

    <div className="kc-body">
      {noPlayers ? <EmptyState title="Nessun giocatore" text="Aggiungi un giocatore in Impostazioni › Giocatori e registra le sue partite: qui vedrai i suoi KPI." />
        : !selected || matches === undefined ? <div className="kc-loading" aria-busy="true">Caricamento…</div>
        : !model ? <EmptyState title={`Nessuna partita conclusa di ${name}`} text="I KPI si calcolano sulle partite concluse con almeno un punto registrato." />
        : <>
          {view === 'trend'
            ? <div className="kc-window">
              <div className="kc-window-chips" role="group" aria-label="Partite considerate">
                {([[5, 'Ultime 5'], [10, 'Ultime 10'], [0, `Tutte (${matches.length})`]] as [WindowSize, string][]).map(([size, label]) =>
                  <button type="button" key={size} aria-pressed={windowSize === size} className={windowSize === size ? 'on' : ''}
                    onClick={() => setWindowSize(size)}>{label}</button>)}
              </div>
              <p className="kc-window-note">KPI di {name} su {model.windowMatches.length} {model.windowMatches.length === 1 ? 'partita' : 'partite'} · {model.W.n} punti totali giocati. Linea = andamento, fascia = oscillazione.</p>
            </div>
            : <MatchButton current={model.current} lastName={lastName} onOpen={() => setSheet('match')} />}

          <HeroCard hero={model.hero} trend={view === 'trend'} windowSize={windowSize} analyses={model.patterns.filter(p => p.kpi === 'clean')}
            open={open === 'clean'} onToggle={() => setOpen(open === 'clean' ? null : 'clean')} />

          <FocusList trend={view === 'trend'} patterns={focusPatterns(model.patterns)} onPick={goToPattern} />

          {model.cards.map(card => <KpiCard key={card.key} card={card} name={name} analyses={model.patterns.filter(p => p.kpi === card.key)}
            open={open === card.key} onToggle={() => setOpen(open === card.key ? null : card.key)} />)}

          <p className="kc-disclaimer">Le analisi sono generate in automatico confrontando i dati con soglie predefinite. Sono un supporto alla lettura dell'allenatore, non una diagnosi. Ogni valore indica tra parentesi i punti su cui è calcolato.</p>
        </>}
    </div>

    {sheet === 'player' && players && <BottomSheet kicker="KPI PER GIOCATORE" title="Di chi vuoi vedere i KPI?" onClose={() => setSheet(null)}>
      {players.map(({ player, matchCount }) => <SheetItem key={player.id} on={player.id === selectedId} onPick={() => choosePlayer(player.id)}
        lead={<span className="kc-sheet-avatar">{initials(player)}</span>}
        title={`${player.first_name} ${player.last_name}`.trim()}
        sub={[playerCategory(player), `${matchCount} ${matchCount === 1 ? 'partita' : 'partite'}`].filter(Boolean).join(' · ')} />)}
    </BottomSheet>}
    {sheet === 'match' && matches && model && <BottomSheet kicker={`PARTITE DI ${name.toUpperCase()}`} title="Scegli la partita da analizzare" onClose={() => setSheet(null)}>
      {[...matches].reverse().map(item => {
        const date = dayMonth(item.match.match_date);
        return <SheetItem key={item.match.id} on={item.match.id === model.current.match.id}
          onPick={() => { setMatchId(item.match.id); setView('match'); setOpen(null); setSheet(null); }}
          lead={<span className="kc-sheet-date">{date.day} {date.mon}</span>}
          title={`${lastName} vs ${item.match.opponent || 'Avversario'}`}
          sub={`${item.scoreText} · punti puliti ${fmt(item.k.clean.v)}%`}
          badge={item.won === null ? undefined : <ResultBadge won={item.won} />} />;
      })}
    </BottomSheet>}
  </div>;
}

function playerCategory(player: Player): string {
  const ranking = FITP_RANKINGS.find(item => item.id === player.ranking_id);
  return ranking ? `${FITP_RANKING_CATEGORY_LABELS[ranking.category_group]} · FITP ${ranking.code}` : '';
}

function EmptyState({ title, text }: { title: string; text: string }) {
  return <div className="kc-empty" role="status"><strong>{title}</strong><span>{text}</span></div>;
}

const ResultBadge = ({ won }: { won: boolean }) => <span className={`kc-result ${won ? 'won' : 'lost'}`}>{won ? 'Vinta' : 'Persa'}</span>;

function MatchButton({ current, lastName, onOpen }: { current: KpiMatch; lastName: string; onOpen: () => void }) {
  const date = dayMonth(current.match.match_date);
  const opponent = current.match.opponent || 'Avversario';
  return <button type="button" className="kc-match-button" onClick={onOpen} aria-haspopup="dialog"
    aria-label={`Partita: ${lastName} contro ${opponent}, ${date.day} ${date.mon}, ${current.scoreText}. Cambia partita`}>
    <span className="kc-match-date"><b>{date.day}</b><small>{date.mon}</small></span>
    <span className="kc-match-text"><strong>{lastName} vs {opponent}</strong><small>{current.scoreText} · {current.k.n} punti</small></span>
    {current.won !== null && <ResultBadge won={current.won} />}
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#0B2A5B" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
  </button>;
}

/** Mini chart: line of the per-match values, band between their minimum and maximum, and a small Y scale with three
 *  ticks (minimum, middle, maximum of the values) so that the numbers can be read without overlaps whatever the number
 *  of matches. The hero variant scales with the card width (viewBox); the card variant has a fixed size. */
function Sparkline({ values, width, height, label, variant, dec = 0, unit = '' }: {
  values: (number | null)[]; width: number; height: number; label: string; variant: 'hero' | 'card'; dec?: number; unit?: string;
}) {
  const v = values.map(x => x ?? 0);
  if (!v.length) return null;
  const mn = Math.min(...v);
  const mx = Math.max(...v);
  const pad = (mx - mn) * 0.25 || 1;
  const lo = mn - pad;
  const hi = mx + pad;
  const hero = variant === 'hero';
  const fontSize = hero ? 10.5 : 9.5;
  const ticks = mx === mn ? [mx] : [mx, (mx + mn) / 2, mn];
  const tickText = (x: number) => `${fmt(x, dec)}${unit}`;
  // Left gutter for the labels: about 0.6 em per character.
  const gutter = Math.ceil(Math.max(...ticks.map(t => tickText(t).length)) * fontSize * 0.6) + 6;
  const X = (i: number) => v.length < 2 ? (gutter + width) / 2 : gutter + 5 + (i * (width - gutter - 10)) / (v.length - 1);
  const Y = (x: number) => 5 + (height - 10) * (1 - (x - lo) / (hi - lo));
  const d = v.map((x, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(x).toFixed(1)}`).join(' ');
  const muted = hero ? 'rgba(255,255,255,.72)' : '#5C6B85';
  return <svg className={`kc-spark ${variant}`} {...hero ? {} : { width, height }} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label}>
    <rect x={gutter} y={Y(mx).toFixed(1)} width={width - gutter} height={Math.max(2, Y(mn) - Y(mx)).toFixed(1)} rx={hero ? 4 : 3} fill={hero ? 'rgba(200,240,58,0.16)' : '#EEF3FB'} />
    {ticks.map(t => <g key={t} aria-hidden="true">
      <line x1={gutter} x2={width} y1={Y(t).toFixed(1)} y2={Y(t).toFixed(1)} stroke={hero ? 'rgba(255,255,255,.18)' : '#D3DCEC'} strokeWidth="1" strokeDasharray="3 3" />
      <text x={gutter - 5} y={Y(t).toFixed(1)} textAnchor="end" dominantBaseline="central" fontSize={fontSize} fontWeight="700" fill={muted} style={{ fontVariantNumeric: 'tabular-nums' }}>{tickText(t)}</text>
    </g>)}
    <path d={d} fill="none" stroke={hero ? '#C8F03A' : '#0B2A5B'} strokeWidth={hero ? 2.5 : 2} strokeLinecap="round" strokeLinejoin="round" />
    {v.length > 1 && v.slice(0, -1).map((x, i) => <circle key={i} cx={X(i).toFixed(1)} cy={Y(x).toFixed(1)} r={hero ? 2.5 : 2} fill={hero ? '#C8F03A' : '#0B2A5B'} />)}
    <circle cx={X(v.length - 1).toFixed(1)} cy={Y(v[v.length - 1]).toFixed(1)} r={hero ? 4.5 : 3.5} fill={hero ? '#C8F03A' : '#2F8F3E'} />
  </svg>;
}

/** Info icon that opens a popover on tap; a tap outside it (or Escape) closes it. */
function InfoPopover({ label, color, children }: { label: string; color: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const onDown = (event: PointerEvent) => { if (!ref.current?.contains(event.target as Node)) setOpen(false); };
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return <span ref={ref} className="kc-info">
    <button type="button" className="kc-info-button" aria-label={label} aria-expanded={open} aria-controls={id} onClick={() => setOpen(o => !o)}>
      <InfoIcon size={20} color={color} width={2.2} />
    </button>
    {open && <div id={id} className="kc-info-pop" role="dialog" aria-label={label}>{children}</div>}
  </span>;
}

const ToneChip = ({ text, tone, ariaLabel }: { text: string; tone: Tone; ariaLabel?: string }) =>
  <span className={`kc-chip ${tone}`} {...ariaLabel ? { role: 'img', 'aria-label': ariaLabel } : {}}>{text}</span>;

const bulbIcon = (color: string) => <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.7.5 1.1 1.3 1.1 2.2h5c0-.9.4-1.7 1.1-2.2A6 6 0 0 0 12 3z" /></svg>;
const chevron = (color: string, open: boolean) => <span className={`kc-chev${open ? ' open' : ''}`}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg></span>;

function HeroCard({ hero, trend, windowSize, analyses, open, onToggle }: {
  hero: HeroModel; trend: boolean; windowSize: WindowSize; analyses: DetectedPattern[]; open: boolean; onToggle: () => void;
}) {
  // Only the patterns active now, each with the condition that fired it.
  const reasons = analyses.filter(pattern => pattern.why);
  return <section id="kpi-clean" className="kc-hero-card" aria-labelledby="kc-clean-title">
    <div className="kc-hero-main">
      <div className="kc-hero-head">
        <span id="kc-clean-title" className="kc-hero-kicker">PUNTI PULITI</span>
        {trend && <InfoPopover label="Come leggere i punti puliti" color="#FFFFFF">
          {buildHeroInfo(windowSize).map(item => <p key={item.title}><b>{item.title}</b>: {item.text}</p>)}
        </InfoPopover>}
      </div>
      <div className="kc-hero-top">
        <div className="kc-hero-value">
          <span className="kc-hero-number">
            <strong>{hero.value}</strong>
            {hero.trend && <span className={`kc-trend ${hero.trend.tone}`} role="img" aria-label={hero.trend.label}>{hero.trend.symbol}</span>}
          </span>
          <span className="kc-hero-desc">Punti senza doppio fallo né errore gratuito</span>
        </div>
        {!trend && hero.delta && <ToneChip {...hero.delta} />}
      </div>
      <div className="kc-hero-stats">
        {hero.stats.map(stat => <div key={stat.label}><span>{stat.label}</span><strong>{stat.value}</strong></div>)}
      </div>
      {trend && hero.spark && <figure className="kc-hero-chart">
        <figcaption>
          <strong>Punti puliti partita per partita</strong>
          <span>{hero.spark.values.length === 1 ? '1 partita' : `Ultime ${hero.spark.values.length} partite, dalla più vecchia alla più recente`} · fascia = dalla peggiore alla migliore</span>
        </figcaption>
        <Sparkline variant="hero" width={320} height={92} values={hero.spark.values} label={hero.spark.label} dec={hero.spark.dec} unit={hero.spark.unit} />
      </figure>}
    </div>
    <div className="kc-hero-toggle-row">
      <button type="button" className="kc-hero-toggle" aria-expanded={open} aria-controls="kc-an-clean" onClick={onToggle}>
        {bulbIcon('#C8F03A')}
        <span>{analyses.length ? `Analisi tecnica · ${analyses.length} pattern` : 'Analisi tecnica'}</span>
        {chevron('#FFFFFF', open)}
      </button>
      {reasons.length > 0 && <InfoPopover label="Perché è stato rilevato" color="#FFFFFF">
        {reasons.map(pattern => <p key={pattern.id}>{reasons.length > 1 && <b>{pattern.title}: </b>}{pattern.why}</p>)}
      </InfoPopover>}
    </div>
    {open && <div id="kc-an-clean" className="kc-hero-analyses">
      {analyses.map(pattern => <Analysis key={pattern.id} pattern={pattern} />)}
      {!analyses.length && <span className="kc-hero-none">Nessun pattern rilevato sui punti puliti.</span>}
    </div>}
  </section>;
}

function FocusList({ trend, patterns, onPick }: { trend: boolean; patterns: DetectedPattern[]; onPick: (pattern: DetectedPattern) => void }) {
  const ranks = new Map(patterns.filter(p => p.polarity === 'neg').map((p, index) => [p.id, index + 1]));
  return <section className="kc-focus" aria-labelledby="kc-focus-title">
    <div className="kc-focus-head">
      <h2 id="kc-focus-title">{trend ? 'Su cosa lavorare adesso' : 'Cosa è emerso in questa partita'}</h2>
      <span>{trend ? 'Pattern più rilevanti nelle partite selezionate' : 'Pattern rilevati in questa partita · tocca per l’analisi'}</span>
    </div>
    {patterns.map(pattern => {
      const positive = pattern.polarity === 'pos';
      return <button type="button" key={pattern.id} className="kc-focus-item" onClick={() => onPick(pattern)}>
        <span className={`kc-rank ${positive ? 'pos' : 'neg'}`} aria-hidden="true">{positive ? '★' : ranks.get(pattern.id)}</span>
        <span className="kc-focus-text"><strong>{pattern.title}</strong><small>{KPI_NAMES[pattern.kpi]} · {positive ? 'punto di forza' : 'da allenare'}</small></span>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#5C6B85" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
      </button>;
    })}
    {!patterns.length && <p className="kc-focus-empty">Nessun pattern rilevato con dati sufficienti.</p>}
  </section>;
}

function KpiCard({ card, name, analyses, open, onToggle }: { card: KpiCardModel; name: string; analyses: DetectedPattern[]; open: boolean; onToggle: () => void }) {
  const negatives = analyses.filter(a => a.polarity === 'neg').length;
  const panelId = `kc-an-${card.key}`;
  const [info, setInfo] = useState(false);
  return <section id={`kpi-${card.key}`} className="kc-card" aria-labelledby={`kc-title-${card.key}`}>
    <div className="kc-card-main">
      <div className="kc-card-top">
        <div className="kc-card-head">
          <span className="kc-card-num" aria-hidden="true">{card.num}</span>
          <h3 id={`kc-title-${card.key}`}>{card.name}</h3>
          <button type="button" className="kc-info-button" aria-label={`Come si calcola: ${card.name}`} aria-haspopup="dialog" onClick={() => setInfo(true)}>
            <InfoIcon size={20} color="#0B2A5B" width={2.2} />
          </button>
        </div>
        <div className="kc-card-value">
          <span className="kc-card-label">{card.mainLabel}</span>
          <span className="kc-card-number">
            <strong>{card.main}{card.mainUnit && <small className="kc-card-unit"> {card.mainUnit}</small>}</strong>
            <ToneChip {...card.chip} />
          </span>
        </div>
        {/* The chart sits at the right of the value, under the info icon of the title row: both stay visible. */}
        {card.spark && <Sparkline variant="card" width={148} height={84} values={card.spark.values} label={card.spark.label} dec={card.spark.dec} unit={card.spark.unit} />}
      </div>
      {card.stack && <div className="kc-stack">
        <div className="kc-stack-bar" role="img" aria-label={card.stack.map(s => `${s.label} ${s.text}`).join(', ')}>
          {card.stack.map(s => <span key={s.label} style={{ width: `${s.pct.toFixed(1)}%`, background: s.color }} />)}
        </div>
        <div className="kc-stack-legend">
          {card.stack.map(s => <span key={s.label}><i style={{ background: s.color }} />{s.label} {s.text}</span>)}
        </div>
      </div>}
      <div className="kc-rows">
        {card.rows.map(row => <div key={row.label} className="kc-row">
          <span className="kc-row-label"><b>{row.label}</b><small>{row.sub}</small></span>
          <span className="kc-row-value"><strong>{row.value}</strong>{row.delta && <ToneChip {...row.delta} />}</span>
          {row.bar && <span className="kc-row-bar" aria-hidden="true"><span style={{ width: `${row.bar.pct.toFixed(0)}%`, background: row.bar.color }} /></span>}
        </div>)}
      </div>
      <p className="kc-card-foot">{card.foot}</p>
    </div>
    <button type="button" className={`kc-an-toggle${open ? ' open' : ''}`} aria-expanded={open} aria-controls={panelId} onClick={onToggle}>
      {bulbIcon('#0B2A5B')}
      <span className="kc-an-label">{analyses.length && !open ? `Analisi tecnica · ${analyses[0].title}` : 'Analisi tecnica'}</span>
      {analyses.length > 0 && <span className={`kc-an-count ${negatives ? 'neg' : 'pos'}`}
        aria-label={`${analyses.length} pattern${negatives ? `, ${negatives} da allenare` : ''}`}>{analyses.length}</span>}
      {chevron('#0B2A5B', open)}
    </button>
    {open && <div id={panelId} className="kc-analyses">
      {analyses.map(pattern => <Analysis key={pattern.id} pattern={pattern} />)}
      {!analyses.length && <span className="kc-none">Nessun pattern rilevato: i valori sono nella norma o i punti non bastano per una lettura affidabile.</span>}
    </div>}
    {info && <BottomSheet kicker={`KPI ${card.num} · COME SI CALCOLA`} title={card.name} onClose={() => setInfo(false)}>
      <KpiInfo card={card} name={name} onClose={() => setInfo(false)} />
    </BottomSheet>}
  </section>;
}

/** Info sheet of a KPI card: the reference value and every row of the card, from the copy of kpiCopy.ts. */
function KpiInfo({ card, name, onClose }: { card: KpiCardModel; name: string; onClose: () => void }) {
  const copy = kpiCopy(card.key, name);
  return <div className="kc-kpi-info">
    <button type="button" className="kc-kpi-info-close" onClick={onClose}>Chiudi</button>
    <section>
      <h3>KPI di riferimento · {card.mainLabel}</h3>
      <p><b>Come si calcola</b>: {copy.main.how}</p>
      <p><b>Cosa significa</b>: {copy.main.meaning}</p>
      <p className="kc-kpi-info-note">{WINDOW_NOTE}</p>
    </section>
    <section>
      <h3>Le righe della sezione</h3>
      {card.rows.map(row => {
        const entry = copy.rows[row.label];
        return entry && <div key={row.label} className="kc-kpi-info-row">
          <strong>{row.label}</strong>
          <p><b>Come si calcola</b>: {entry.how}</p>
          <p><b>Cosa significa</b>: {entry.meaning}</p>
        </div>;
      })}
    </section>
  </div>;
}

function Analysis({ pattern }: { pattern: DetectedPattern }) {
  const positive = pattern.polarity === 'pos';
  return <article id={`kc-an-${pattern.id}`} className="kc-analysis" tabIndex={-1} aria-label={pattern.title}>
    <div className="kc-analysis-tags"><span className={`kc-tag ${positive ? 'pos' : 'neg'}`}>{positive ? 'Punto di forza' : 'Da allenare'}</span><span className="kc-analysis-id">Pattern {pattern.id}</span></div>
    <strong className="kc-analysis-title">{pattern.title}</strong>
    <div className="kc-analysis-block"><span>COSA DICONO I DATI</span><p className="evidence">{pattern.evidence}</p></div>
    <div className="kc-analysis-block"><span>LETTURA TECNICA</span><p>{pattern.reading}</p></div>
    <div className="kc-analysis-block work"><span>SU COSA LAVORARE</span><p className="evidence">{pattern.work}</p></div>
  </article>;
}

function BottomSheet({ kicker, title, onClose, children }: { kicker: string; title: string; onClose: () => void; children: ReactNode }) {
  const sheetRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const first = sheetRef.current?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]') ?? sheetRef.current?.querySelector<HTMLButtonElement>('button');
    first?.focus();
  }, []);
  return <div className="kc-sheet-layer" onKeyDown={event => { if (event.key === 'Escape') onClose(); }}>
    <button type="button" className="kc-sheet-backdrop" aria-label="Chiudi" tabIndex={-1} onClick={onClose} />
    <div ref={sheetRef} className="kc-sheet" role="dialog" aria-modal="true" aria-labelledby="kc-sheet-title">
      <div className="kc-sheet-handle" aria-hidden="true" />
      <div className="kc-sheet-kicker">{kicker}</div>
      <h2 id="kc-sheet-title">{title}</h2>
      <div className="kc-sheet-items">{children}</div>
    </div>
  </div>;
}

function SheetItem({ on, onPick, lead, title, sub, badge }: { on: boolean; onPick: () => void; lead: ReactNode; title: string; sub: string; badge?: ReactNode }) {
  return <button type="button" className={`kc-sheet-item${on ? ' on' : ''}`} aria-pressed={on} onClick={onPick}>
    {lead}
    <span className="kc-sheet-text"><strong>{title}</strong><small>{sub}</small></span>
    {badge}
    {on && <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#2F8F3E" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>}
  </button>;
}
