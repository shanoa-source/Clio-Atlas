import { useSyncExternalStore } from 'react';
import { getAtlasDatasetPresets } from '../shared/atlasDataLayer';
import { clamp, GLOBAL_MAX_YEAR, GLOBAL_MIN_YEAR } from '../utils/geoMath';

export interface SetTimelineYearOptions {
  /**
   * When `true` (default for discrete button clicks, jumps, pointer-up), `settledYear`
   * flushes synchronously alongside `liveYear`.
   * When `false` (continuous 60Hz pointer scrubbing or 5x playback), `liveYear` updates
   * immediately at 60 FPS for MapLibre `setFeatureState`, while `settledYear` throttles
   * React sidebar/header re-renders to `SETTLED_THROTTLE_MS`.
   */
  immediateSettled?: boolean;
}

const SETTLED_THROTTLE_MS = 140;

function resolveInitialYear(): number {
  const firstPreset = getAtlasDatasetPresets()[0];
  return firstPreset ? firstPreset.defaultYear : -454;
}

function sanitizeHistoricalYear(raw: number): number {
  const rounded = clamp(Math.round(raw), GLOBAL_MIN_YEAR, GLOBAL_MAX_YEAR);
  return rounded === 0 ? -1 : rounded;
}

export class DualRateTimelineStore {
  private liveYear: number;
  private settledYear: number;
  private liveListeners = new Set<() => void>();
  private settledListeners = new Set<() => void>();
  private lastSettledFlushMs = 0;
  private pendingTimer: ReturnType<typeof setTimeout> | null = null;
  private throttleMs: number;

  private liveUpdateCount = 0;
  private settledUpdateCount = 0;

  constructor(initialYear = resolveInitialYear(), throttleMs = SETTLED_THROTTLE_MS) {
    const clean = sanitizeHistoricalYear(initialYear);
    this.liveYear = clean;
    this.settledYear = clean;
    this.throttleMs = Math.max(16, throttleMs);
  }

  public getLiveYear = (): number => this.liveYear;

  public getSettledYear = (): number => this.settledYear;

  public subscribeLiveYear = (listener: () => void): (() => void) => {
    this.liveListeners.add(listener);
    return () => {
      this.liveListeners.delete(listener);
    };
  };

  public subscribeSettledYear = (listener: () => void): (() => void) => {
    this.settledListeners.add(listener);
    return () => {
      this.settledListeners.delete(listener);
    };
  };

  public setYear = (
    nextOrUpdater: number | ((prevLiveYear: number) => number),
    options: SetTimelineYearOptions = {},
  ): number => {
    const rawNext =
      typeof nextOrUpdater === 'function' ? nextOrUpdater(this.liveYear) : nextOrUpdater;
    const nextYear = sanitizeHistoricalYear(rawNext);
    const immediate = options.immediateSettled ?? true;

    const liveChanged = nextYear !== this.liveYear;
    if (liveChanged) {
      this.liveYear = nextYear;
      this.liveUpdateCount++;
      this.liveListeners.forEach((cb) => cb());
    }

    if (immediate) {
      this.flushSettledNow();
      return this.liveYear;
    }

    if (this.settledYear === this.liveYear) {
      return this.liveYear;
    }

    const now = Date.now();
    const elapsed = now - this.lastSettledFlushMs;
    if (elapsed >= this.throttleMs) {
      this.flushSettledNow();
    } else if (this.pendingTimer === null) {
      this.pendingTimer = setTimeout(() => {
        this.pendingTimer = null;
        this.flushSettledNow();
      }, this.throttleMs - elapsed);
    }

    return this.liveYear;
  };

  public flushSettledNow = (): void => {
    if (this.pendingTimer !== null) {
      clearTimeout(this.pendingTimer);
      this.pendingTimer = null;
    }
    this.lastSettledFlushMs = Date.now();
    if (this.settledYear !== this.liveYear) {
      this.settledYear = this.liveYear;
      this.settledUpdateCount++;
      this.settledListeners.forEach((cb) => cb());
    }
  };

  public getTelemetry(): {
    liveYear: number;
    settledYear: number;
    liveUpdateCount: number;
    settledUpdateCount: number;
  } {
    return {
      liveYear: this.liveYear,
      settledYear: this.settledYear,
      liveUpdateCount: this.liveUpdateCount,
      settledUpdateCount: this.settledUpdateCount,
    };
  }
}

export const timelineStore = new DualRateTimelineStore();

/**
 * High-frequency 60Hz timeline hook — ONLY for lightweight chronometer needle/readout UI (`GlobalTimelineDock`).
 */
export function useLiveYear(): number {
  return useSyncExternalStore(
    timelineStore.subscribeLiveYear,
    timelineStore.getLiveYear,
    timelineStore.getLiveYear,
  );
}

/**
 * Throttled settled-year hook — for React sidebar, header, entity popover, and AI overview panels
 * so dragging the timeline at 60 FPS never re-renders `<App />` or `<MapLibreGlobeStage />`.
 */
export function useSettledYear(): number {
  return useSyncExternalStore(
    timelineStore.subscribeSettledYear,
    timelineStore.getSettledYear,
    timelineStore.getSettledYear,
  );
}
