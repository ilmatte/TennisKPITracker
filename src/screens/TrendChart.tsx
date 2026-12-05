import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { computeTrendChart, TREND_CHART_WIDTH, type TrendChartOptions } from '../features/kpi/trendChart';

/** "Andamento B" chart of the KPI · Consistenza trend view: scale/direction row, chart with Y scale, dates, period
 *  average (dashed) and last match (big point with a pill), legend. Geometry from computeTrendChart; colours from
 *  design/kpi-consistenza/andamento-grafici (KpiAndamentoGrafici.dc.html). Light variant for the KPI cards, dark for
 *  the "Punti puliti" card. The width follows the container; the labels drawn over the chart are hidden from screen
 *  readers (the SVG carries the accessible label, the legend the average). With `lastDetail`, touching the last point
 *  shows that text in its pill (KPI 1: "3 ogni 10 game" instead of "0,25"); a tap elsewhere puts the value back. */

const COLORS = {
  light: {
    grid: '#E6ECF5', zero: '#8A99B3', area: 'rgba(11,42,91,0.06)', avg: '#5C6B85', line: '#0B2A5B',
    dotFill: '#FFFFFF', dotStroke: '#0B2A5B', last: '#2F8F3E', lastStroke: '#FFFFFF', pillBg: '#2F8F3E', pillFg: '#FFFFFF',
  },
  dark: {
    grid: 'rgba(255,255,255,0.14)', zero: 'rgba(255,255,255,0.5)', area: 'rgba(200,240,58,0.12)', avg: 'rgba(255,255,255,0.7)', line: '#C8F03A',
    dotFill: '#0B2A5B', dotStroke: '#C8F03A', last: '#C8F03A', lastStroke: '#0B2A5B', pillBg: '#C8F03A', pillFg: '#0B2A5B',
  },
};

/** Width of the element, measured (and kept up to date) with a ResizeObserver; `fallback` until it is known. */
function useWidth(fallback: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(fallback);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const update = () => {
      const measured = Math.round(element.clientWidth);
      if (measured > 0) setWidth(measured);
    };
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

export function TrendChart({ values, dates, options, ariaLabel, scale, dark = false, lastDetail }: {
  values: (number | null)[];
  dates: string[];
  options: TrendChartOptions;
  ariaLabel: string;
  /** Unit of the scale, after "Scala · ". */
  scale: string;
  dark?: boolean;
  lastDetail?: string;
}) {
  const [ref, width] = useWidth(TREND_CHART_WIDTH);
  const [detail, setDetail] = useState(false);
  const hitRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!detail) return;
    const onDown = (event: PointerEvent) => { if (!hitRef.current?.contains(event.target as Node)) setDetail(false); };
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setDetail(false); };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [detail]);
  const showDetail = detail && !!lastDetail;
  const c = computeTrendChart(values, dates, options, width);
  const k = dark ? COLORS.dark : COLORS.light;
  return <div className={`kc-tc${dark ? ' dark' : ''}`}>
    <div className="kc-tc-head">
      <span>Scala · {scale}</span>
      {c.better && <span className={`kc-tc-better ${c.lowerBetter ? 'low' : 'high'}`}>{c.better}</span>}
    </div>
    <div ref={ref} className="kc-tc-plot" style={{ height: c.height }}>
      <svg width={c.width} height={c.height} viewBox={`0 0 ${c.width} ${c.height}`} role="img" aria-label={ariaLabel}>
        <path d={c.grid} fill="none" stroke={k.grid} strokeWidth="1" />
        {c.zero && <path d={c.zero} fill="none" stroke={k.zero} strokeWidth="1.5" />}
        {c.area && <path d={c.area} fill={k.area} />}
        <path d={c.avgPath} fill="none" stroke={k.avg} strokeWidth="1.5" strokeDasharray="5 4" />
        <path d={c.line} fill="none" stroke={k.line} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        {c.dots && <path d={c.dots} fill={k.dotFill} stroke={k.dotStroke} strokeWidth="2" />}
        <circle cx={c.last.x.toFixed(1)} cy={c.last.y.toFixed(1)} r="6" fill={k.last} stroke={k.lastStroke} strokeWidth="2" />
      </svg>
      {c.yTicks.map(t => <span key={`y${t.label}`} aria-hidden="true" className="kc-tc-y" style={{ width: c.left - 6, top: t.y - 7 }}>{t.label}</span>)}
      {c.xLabels.map((t, i) => <span key={`x${i}`} aria-hidden="true" className={`kc-tc-x${t.last ? ' last' : ''}`}
        style={{ top: c.height - c.bottom + 8, left: t.x }}>{t.label}</span>)}
      <span aria-hidden="true" className="kc-tc-pill" style={{ right: c.pill.right, top: c.pill.top, background: k.pillBg, color: k.pillFg }}>{showDetail ? lastDetail : c.last.label}</span>
      {lastDetail && <button ref={hitRef} type="button" className="kc-tc-hit" style={{ left: c.last.x, top: c.last.y }}
        aria-pressed={showDetail} aria-label={`Ultima partita: ${c.last.label}, ${lastDetail}`} onClick={() => setDetail(on => !on)} />}
    </div>
    <div className="kc-tc-legend">
      <span><i className="kc-tc-key-line" />Valore per partita</span>
      <span><i className="kc-tc-key-avg" />Media del periodo · {c.avgValue}</span>
      <span><i className="kc-tc-key-last" />Ultima partita</span>
    </div>
  </div>;
}
