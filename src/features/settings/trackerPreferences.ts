import { useSyncExternalStore } from 'react';

/** Device preferences of the "Partita in corso" screen, kept in localStorage (they are not match data and are not
 *  synchronized). Every read and write tolerates a missing or blocked storage: the defaults apply. */
export type TrackerLayout = 'classic' | 'gesture';

export interface TrackerPreferences {
  /** Which "Partita in corso" screen opens during a match. */
  layout: TrackerLayout;
  /** Gesture screen only: "Punto vinto" / "Punto perso" buttons below the pad. */
  alternativeButtons: boolean;
  /** The gesture screen's first-use guide was dismissed. */
  gestureCoachSeen: boolean;
  /** Gesture screen only: after the gesture, the "Com'è finito il punto?" sheet asks for the outcome type. When off, the
   *  point is recorded at once with the generic won/lost outcome. */
  outcomeChoice: boolean;
  /** Gesture screen only: seconds before the outcome sheet records the generic outcome; 0 = it never closes by itself. */
  outcomeCountdownSeconds: OutcomeCountdownSeconds;
}

export const OUTCOME_COUNTDOWN_OPTIONS = [2, 3, 5, 0] as const;
export type OutcomeCountdownSeconds = typeof OUTCOME_COUNTDOWN_OPTIONS[number];

export const DEFAULT_TRACKER_PREFERENCES: TrackerPreferences = {
  layout: 'classic',
  alternativeButtons: false,
  gestureCoachSeen: false,
  outcomeChoice: true,
  outcomeCountdownSeconds: 3,
};

/** One of the offered options. Values saved by the former 3–15 s stepper (always written, default 7) are migrated:
 *  7 becomes the new default 3, the others the nearest option (4 → 3, 6 and up → 5). Idempotent on the options. */
export function normalizeOutcomeCountdown(value: unknown): OutcomeCountdownSeconds {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_TRACKER_PREFERENCES.outcomeCountdownSeconds;
  if ((OUTCOME_COUNTDOWN_OPTIONS as readonly number[]).includes(value)) return value as OutcomeCountdownSeconds;
  if (value === 7) return DEFAULT_TRACKER_PREFERENCES.outcomeCountdownSeconds;
  if (value < 0) return DEFAULT_TRACKER_PREFERENCES.outcomeCountdownSeconds;
  if (value < 2.5) return 2;
  if (value <= 4.5) return 3;
  return 5;
}

export const TRACKER_PREFERENCES_KEY = 'tennis-kpi-tracker-preferences';

const listeners = new Set<() => void>();
let cached: { raw: string | null; value: TrackerPreferences } | null = null;

function readRaw(): string | null {
  try { return localStorage.getItem(TRACKER_PREFERENCES_KEY); } catch { return null; }
}

function parse(raw: string | null): TrackerPreferences {
  if (!raw) return DEFAULT_TRACKER_PREFERENCES;
  try {
    const stored = JSON.parse(raw) as Partial<TrackerPreferences>;
    return {
      layout: stored.layout === 'gesture' ? 'gesture' : 'classic',
      alternativeButtons: stored.alternativeButtons === true,
      gestureCoachSeen: stored.gestureCoachSeen === true,
      outcomeChoice: stored.outcomeChoice !== false, // absent before the setting existed: on
      outcomeCountdownSeconds: normalizeOutcomeCountdown(stored.outcomeCountdownSeconds),
    };
  } catch {
    return DEFAULT_TRACKER_PREFERENCES;
  }
}

/** Kept in memory too, so that a write still applies for the session when storage is unavailable. */
let memory: TrackerPreferences | null = null;

export function getTrackerPreferences(): TrackerPreferences {
  if (memory) return memory;
  const raw = readRaw();
  if (!cached || cached.raw !== raw) cached = { raw, value: parse(raw) };
  return cached.value;
}

export function setTrackerPreferences(changes: Partial<TrackerPreferences>): void {
  const next = { ...getTrackerPreferences(), ...changes };
  next.outcomeCountdownSeconds = normalizeOutcomeCountdown(next.outcomeCountdownSeconds);
  memory = next;
  try {
    localStorage.setItem(TRACKER_PREFERENCES_KEY, JSON.stringify(next));
    memory = null;
    cached = null;
  } catch { /* Storage unavailable: the in-memory value applies for this session. */ }
  listeners.forEach(listener => listener());
}

/** Test helper: forgets the in-memory state. */
export function resetTrackerPreferencesCache(): void {
  memory = null;
  cached = null;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => { if (event.key === TRACKER_PREFERENCES_KEY) listener(); };
  window.addEventListener('storage', onStorage);
  return () => { listeners.delete(listener); window.removeEventListener('storage', onStorage); };
}

export function useTrackerPreferences(): [TrackerPreferences, (changes: Partial<TrackerPreferences>) => void] {
  const preferences = useSyncExternalStore(subscribe, getTrackerPreferences, () => DEFAULT_TRACKER_PREFERENCES);
  return [preferences, setTrackerPreferences];
}
