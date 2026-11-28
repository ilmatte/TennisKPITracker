import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_TRACKER_PREFERENCES, getTrackerPreferences, resetTrackerPreferencesCache, setTrackerPreferences, TRACKER_PREFERENCES_KEY } from './trackerPreferences';

describe('tracker preferences', () => {
  beforeEach(() => { localStorage.clear(); resetTrackerPreferencesCache(); });

  it('defaults to the classic screen', () => {
    expect(getTrackerPreferences()).toEqual(DEFAULT_TRACKER_PREFERENCES);
  });

  it('persists the chosen screen and the alternative buttons', () => {
    setTrackerPreferences({ layout: 'gesture', alternativeButtons: true });
    resetTrackerPreferencesCache();
    expect(getTrackerPreferences()).toEqual({ layout: 'gesture', alternativeButtons: true, gestureCoachSeen: false });
    expect(JSON.parse(localStorage.getItem(TRACKER_PREFERENCES_KEY)!)).toMatchObject({ layout: 'gesture' });
  });

  it('ignores malformed stored values', () => {
    localStorage.setItem(TRACKER_PREFERENCES_KEY, '{"layout":"weird","alternativeButtons":"yes"');
    expect(getTrackerPreferences()).toEqual(DEFAULT_TRACKER_PREFERENCES);
    localStorage.setItem(TRACKER_PREFERENCES_KEY, '{"layout":"weird","alternativeButtons":"yes"}');
    expect(getTrackerPreferences()).toEqual(DEFAULT_TRACKER_PREFERENCES);
  });
});
