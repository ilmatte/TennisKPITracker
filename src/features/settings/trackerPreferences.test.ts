import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_TRACKER_PREFERENCES, getTrackerPreferences, normalizeOutcomeCountdown, resetTrackerPreferencesCache, setTrackerPreferences, TRACKER_PREFERENCES_KEY } from './trackerPreferences';

describe('tracker preferences', () => {
  beforeEach(() => { localStorage.clear(); resetTrackerPreferencesCache(); });

  it('defaults to the classic screen', () => {
    expect(getTrackerPreferences()).toEqual(DEFAULT_TRACKER_PREFERENCES);
  });

  it('persists the chosen screen and the alternative buttons', () => {
    setTrackerPreferences({ layout: 'gesture', alternativeButtons: true });
    resetTrackerPreferencesCache();
    expect(getTrackerPreferences()).toEqual({ layout: 'gesture', alternativeButtons: true, gestureCoachSeen: false, outcomeChoice: true, outcomeCountdownSeconds: 3 });
    expect(JSON.parse(localStorage.getItem(TRACKER_PREFERENCES_KEY)!)).toMatchObject({ layout: 'gesture' });
  });

  it('ignores malformed stored values', () => {
    localStorage.setItem(TRACKER_PREFERENCES_KEY, '{"layout":"weird","alternativeButtons":"yes"');
    expect(getTrackerPreferences()).toEqual(DEFAULT_TRACKER_PREFERENCES);
    localStorage.setItem(TRACKER_PREFERENCES_KEY, '{"layout":"weird","alternativeButtons":"yes"}');
    expect(getTrackerPreferences()).toEqual(DEFAULT_TRACKER_PREFERENCES);
  });

  it('persists the outcome choice and the timer options, 0 meaning no countdown', () => {
    expect(getTrackerPreferences()).toMatchObject({ outcomeChoice: true, outcomeCountdownSeconds: 3 });
    for (const seconds of [2, 5, 0, 3] as const) {
      setTrackerPreferences({ outcomeChoice: false, outcomeCountdownSeconds: seconds });
      resetTrackerPreferencesCache();
      expect(getTrackerPreferences()).toMatchObject({ outcomeChoice: false, outcomeCountdownSeconds: seconds });
    }
  });

  it('migrates the former 3–15 s stepper value without losing the other preferences', () => {
    // Shape written before the "Configura modalità gestuale" panel: no outcomeChoice, default countdown 7.
    localStorage.setItem(TRACKER_PREFERENCES_KEY, JSON.stringify({ layout: 'gesture', alternativeButtons: true, gestureCoachSeen: true, outcomeCountdownSeconds: 7 }));
    expect(getTrackerPreferences()).toEqual({ layout: 'gesture', alternativeButtons: true, gestureCoachSeen: true, outcomeChoice: true, outcomeCountdownSeconds: 3 });
    expect([3, 4, 5, 6, 8, 10, 15].map(normalizeOutcomeCountdown)).toEqual([3, 3, 5, 5, 5, 5, 5]);
    // The new options map to themselves, so reading a migrated value again changes nothing.
    expect([0, 2, 3, 5].map(normalizeOutcomeCountdown)).toEqual([0, 2, 3, 5]);
    expect([undefined, '5', -1, Number.NaN].map(normalizeOutcomeCountdown)).toEqual([3, 3, 3, 3]);
    setTrackerPreferences({ layout: 'gesture' });
    expect(JSON.parse(localStorage.getItem(TRACKER_PREFERENCES_KEY)!)).toMatchObject({ outcomeChoice: true, outcomeCountdownSeconds: 3, alternativeButtons: true });
  });
});
