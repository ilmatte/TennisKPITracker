import { fmt } from './format';
import {
  KPI_WEIGHTS, PATTERN_CATALOG,
  type KpiKey, type Pattern, type PatternContext, type PatternPolarity, type PatternSeries,
} from './patternCatalog';
import type { ConsistencyKpis } from './consistencyKpis';
import { KPI_THRESHOLDS, type KpiThresholds } from './thresholds';

/** Pattern engine of KPI · Consistenza: evaluates the catalog on the KPIs of a match or a window and returns the
 *  technical analyses, with the predefined texts filled in. It knows nothing about single patterns: everything comes
 *  from the catalog. */

export interface DetectedPattern {
  id: string;
  kpi: KpiKey;
  group: string;
  polarity: PatternPolarity;
  severity: number;
  title: string;
  evidence: string;
  reading: string;
  work: string;
  /** Why it fired, with the real thresholds (info tooltip); only for patterns that define it. */
  why?: string;
  score: number;
}

export interface DetectInput {
  k: ConsistencyKpis;
  /** Per-match series of the window (trend only). */
  series?: Partial<PatternSeries>;
  /** Thresholds for the player; defaults to KPI_THRESHOLDS. */
  t?: KpiThresholds;
}

/** Replaces {placeholder} with the formatted value and {nome} with the player's name; unknown placeholders stay. */
export function fillTemplate(template: string, vars: Record<string, string | number>, name: string): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => {
    if (key === 'nome') return name;
    const value = vars[key];
    if (value == null) return match;
    return typeof value === 'number' ? fmt(value, Number.isInteger(value) ? 0 : 1) : value;
  });
}

/**
 * 1. keeps the patterns of the scope ('match' for a single match, 'trend' for the window; 'both' always);
 * 2. drops those without the minimum sample (no analysis without enough data);
 * 3. evaluates the condition (a failing pattern is ignored, the screen keeps working);
 * 4. score = severity × KPI weight × (0.5 + magnitude);
 * 5. keeps the best pattern of every group;
 * 6. negatives first, then positives, each by score descending;
 * 7. fills the texts.
 */
export function detectPatterns(input: DetectInput, scope: 'match' | 'trend', playerName: string,
  catalog: readonly Pattern[] = PATTERN_CATALOG): DetectedPattern[] {
  const ctx: PatternContext = {
    k: input.k,
    series: { clean: input.series?.clean ?? [], first: input.series?.first ?? [], dfGame: input.series?.dfGame ?? [] },
    t: input.t ?? { ...KPI_THRESHOLDS },
  };
  const hits: DetectedPattern[] = [];
  for (const pattern of catalog) {
    if (pattern.scope !== 'both' && pattern.scope !== scope) continue;
    let hit = null;
    try {
      if (!pattern.minSample(ctx)) continue;
      hit = pattern.when(ctx);
    } catch {
      hit = null;
    }
    if (!hit) continue;
    const magnitude = Math.max(0, Math.min(1, Number.isFinite(hit.magnitude) ? hit.magnitude : 0));
    hits.push({
      id: pattern.id, kpi: pattern.kpi, group: pattern.group, polarity: pattern.polarity, severity: pattern.severity,
      title: pattern.title,
      evidence: fillTemplate(pattern.evidence, hit.vars, playerName),
      reading: fillTemplate(pattern.reading, hit.vars, playerName),
      work: fillTemplate(pattern.work, hit.vars, playerName),
      ...pattern.why ? { why: fillTemplate(pattern.why, hit.vars, playerName) } : {},
      score: pattern.severity * KPI_WEIGHTS[pattern.kpi] * (0.5 + magnitude),
    });
  }
  const byGroup = new Map<string, DetectedPattern>();
  for (const hit of hits) {
    const best = byGroup.get(hit.group);
    if (!best || best.score < hit.score) byGroup.set(hit.group, hit);
  }
  return [...byGroup.values()].sort((a, b) =>
    (a.polarity === b.polarity ? 0 : a.polarity === 'neg' ? -1 : 1) || b.score - a.score);
}

/** "Su cosa lavorare adesso" / "Cosa è emerso": the first 3 negatives and the first positive. */
export function focusPatterns(patterns: readonly DetectedPattern[]): DetectedPattern[] {
  return [
    ...patterns.filter(p => p.polarity === 'neg').slice(0, 3),
    ...patterns.filter(p => p.polarity === 'pos').slice(0, 1),
  ];
}
