import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  ChevronUp,
  History,
  Pause,
  Play,
  Repeat,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { AppLanguage, TimeRangeSelection } from '../types/history';
import { formatYearByLang, UI_TEXT } from '../i18n/translations';
import {
  AtlasDatasetPreset,
  getAtlasDatasetPresets,
  subscribeAtlasDataLayer,
} from '../shared/atlasDataLayer';
import {
  clamp,
  computeTimelineTickStep,
  GLOBAL_MAX_YEAR,
  GLOBAL_MIN_YEAR,
  stepHistoricalYearWithLoop,
} from '../utils/geoMath';
import { SetTimelineYearOptions, timelineStore, useLiveYear } from '../store/timelineStore';

interface GlobalTimelineDockProps {
  language: AppLanguage;
  currentYear?: number;
  selectedRange: TimeRangeSelection;
  isPlaying: boolean;
  playbackSpeed: 1 | 5;
  sidebarOpen?: boolean;
  onChangeYear?: (year: number, options?: SetTimelineYearOptions) => void;
  onChangeSelectedRange: (range: TimeRangeSelection) => void;
  onTogglePlay: () => void;
  onToggleSpeed: () => void;
  onJumpToEpoch?: (preset: AtlasDatasetPreset) => void;
}

const MIN_SPAN_YEARS = 16;
const MAX_SPAN_YEARS = 4500;
const DOCK_EASE: [number, number, number, number] = [0.16, 1, 0.3, 1];

function normalizeNonZeroYear(y: number, preferPositive = false): number {
  const rounded = clamp(Math.round(y), GLOBAL_MIN_YEAR, GLOBAL_MAX_YEAR);
  if (rounded === 0) return preferPositive ? 1 : -1;
  return rounded;
}

function getLocalizedPresetName(preset: AtlasDatasetPreset, lang: AppLanguage): string {
  if (lang === 'zh') return preset.nameZh;
  if (lang === 'de') return preset.nameDe || preset.nameEn;
  return preset.nameEn;
}

const EPOCH_MENU_LABELS: Record<AppLanguage, { heading: string; buttonAria: string }> = {
  en: { heading: 'Historical Epochs', buttonAria: 'Jump to historical epoch preset' },
  zh: { heading: '历史纪元快速跳转', buttonAria: '切换历史纪元预设' },
  de: { heading: 'Historische Epochen', buttonAria: 'Zu historischer Epoche springen' },
};

export const GlobalTimelineDock: React.FC<GlobalTimelineDockProps> = ({
  language,
  selectedRange,
  isPlaying,
  playbackSpeed,
  sidebarOpen = false,
  onChangeYear,
  onChangeSelectedRange,
  onTogglePlay,
  onToggleSpeed,
  onJumpToEpoch,
}) => {
  const ui = UI_TEXT[language];
  const currentYear = useLiveYear();
  const emitYearChange = (nextYear: number, options: SetTimelineYearOptions = {}) => {
    timelineStore.setYear(nextYear, options);
    onChangeYear?.(nextYear, options);
  };

  const [collapsed, setCollapsed] = useState(false);
  const [visibleSpan, setVisibleSpan] = useState(100);
  const [windowCenter, setWindowCenter] = useState(currentYear);
  const [yearInputText, setYearInputText] = useState(String(currentYear));
  const [editingInput, setEditingInput] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [epochMenuOpen, setEpochMenuOpen] = useState(false);
  const [hoverProbe, setHoverProbe] = useState<{ pct: number; year: number } | null>(null);

  const [rangeStartText, setRangeStartText] = useState('');
  const [rangeEndText, setRangeEndText] = useState('');
  const [editingRangeField, setEditingRangeField] = useState<'start' | 'end' | null>(null);

  const trackRef = useRef<HTMLDivElement | null>(null);
  const epochMenuRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    mode: 'none' | 'ruler' | 'left_handle' | 'right_handle';
    startX: number;
    initialYear: number;
    initialCenter: number;
    moved: boolean;
  }>({
    mode: 'none',
    startX: 0,
    initialYear: currentYear,
    initialCenter: currentYear,
    moved: false,
  });

  const [presetRev, setPresetRev] = useState(0);
  useEffect(() => {
    return subscribeAtlasDataLayer(() => setPresetRev((r) => r + 1));
  }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const epochPresets = useMemo(() => getAtlasDatasetPresets(), [presetRev]);

  useEffect(() => {
    if (!epochMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (epochMenuRef.current && !epochMenuRef.current.contains(e.target as Node)) {
        setEpochMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setEpochMenuOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [epochMenuOpen]);

  const normalizedRange: [number, number] | null = useMemo(() => {
    if (!selectedRange) return null;
    const s = Math.min(selectedRange[0], selectedRange[1]);
    const e = Math.max(selectedRange[0], selectedRange[1]);
    return [s, e === s ? normalizeNonZeroYear(s + 1, true) : e];
  }, [selectedRange]);

  useEffect(() => {
    if (!editingInput) {
      setYearInputText(String(Math.round(currentYear)));
    }
  }, [currentYear, editingInput]);

  useEffect(() => {
    if (!normalizedRange) {
      setRangeStartText('');
      setRangeEndText('');
      return;
    }
    if (editingRangeField !== 'start') {
      setRangeStartText(String(normalizedRange[0]));
    }
    if (editingRangeField !== 'end') {
      setRangeEndText(String(normalizedRange[1]));
    }
  }, [normalizedRange, editingRangeField]);

  useEffect(() => {
    if (!normalizedRange) {
      return;
    }
    const [rStart, rEnd] = normalizedRange;
    const half = visibleSpan * 0.5;
    const viewLeft = windowCenter - half;
    const viewRight = windowCenter + half;
    if (rStart < viewLeft + visibleSpan * 0.04 || rEnd > viewRight - visibleSpan * 0.04) {
      const neededSpan = clamp(
        Math.ceil((rEnd - rStart) * 1.45),
        MIN_SPAN_YEARS,
        MAX_SPAN_YEARS,
      );
      if (neededSpan > visibleSpan) {
        setVisibleSpan(neededSpan);
      }
      setWindowCenter((rStart + rEnd) * 0.5);
    }
  }, [normalizedRange, visibleSpan, windowCenter]);

  const effectiveWindowCenter = normalizedRange ? windowCenter : currentYear;
  const halfSpan = visibleSpan * 0.5;
  const startYear = effectiveWindowCenter - halfSpan;
  const endYear = effectiveWindowCenter + halfSpan;

  const { majorStep, minorStep } = useMemo(
    () => computeTimelineTickStep(visibleSpan),
    [visibleSpan],
  );

  const ticks = useMemo(() => {
    const firstTick = Math.ceil(startYear / minorStep) * minorStep;
    const list: Array<{ year: number; pct: number; isMajor: boolean; isMedium: boolean }> = [];
    const medStep = majorStep >= 10 ? majorStep / 2 : majorStep;
    for (let y = firstTick; y <= endYear; y += minorStep) {
      if (y < GLOBAL_MIN_YEAR || y > GLOBAL_MAX_YEAR || y === 0) continue;
      const pct = ((y - startYear) / visibleSpan) * 100;
      const isMajor = Math.abs(y % majorStep) < 1e-6;
      const isMedium = !isMajor && Math.abs(y % medStep) < 1e-6;
      list.push({ year: y, pct, isMajor, isMedium });
    }
    return list;
  }, [startYear, endYear, visibleSpan, majorStep, minorStep]);

  const stepYear = (delta: number) => {
    if (normalizedRange) {
      const { nextYear } = stepHistoricalYearWithLoop(currentYear, delta, normalizedRange);
      emitYearChange(nextYear, { immediateSettled: true });
      return;
    }
    let target = currentYear + delta;
    if (target === 0) target = delta > 0 ? 1 : -1;
    emitYearChange(clamp(target, GLOBAL_MIN_YEAR, GLOBAL_MAX_YEAR), { immediateSettled: true });
  };

  const toggleRangeSelection = () => {
    if (normalizedRange) {
      onChangeSelectedRange(null);
      return;
    }
    const halfBand = Math.max(5, Math.round(visibleSpan * 0.24));
    const rStart = normalizeNonZeroYear(currentYear - halfBand, false);
    let rEnd = normalizeNonZeroYear(currentYear + halfBand, true);
    if (rEnd <= rStart) {
      rEnd = normalizeNonZeroYear(rStart + 2, true);
    }
    setWindowCenter((rStart + rEnd) * 0.5);
    onChangeSelectedRange([rStart, rEnd]);
  };

  const updateRangeBounds = (nextStart: number, nextEnd: number) => {
    const s = normalizeNonZeroYear(nextStart, false);
    let e = normalizeNonZeroYear(nextEnd, true);
    if (e <= s) {
      e = normalizeNonZeroYear(s + 1, true);
    }
    onChangeSelectedRange([s, e]);
    if (currentYear < s) emitYearChange(s, { immediateSettled: true });
    else if (currentYear > e) emitYearChange(e, { immediateSettled: true });
  };

  const zoomTimeline = (factor: number) => {
    setVisibleSpan((prev) => clamp(Math.round(prev * factor), MIN_SPAN_YEARS, MAX_SPAN_YEARS));
  };

  const handleTrackWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    zoomTimeline(e.deltaY < 0 ? 0.76 : 1.3);
  };

  const clientXToYear = (clientX: number): number => {
    if (!trackRef.current) return currentYear;
    const rect = trackRef.current.getBoundingClientRect();
    const ratio = clamp((clientX - rect.left) / Math.max(1, rect.width), 0, 1);
    const raw = Math.round(startYear + ratio * visibleSpan);
    return normalizeNonZeroYear(raw, ratio >= 0.5);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
    setHoverProbe(null);
    dragRef.current = {
      mode: 'ruler',
      startX: e.clientX,
      initialYear: currentYear,
      initialCenter: effectiveWindowCenter,
      moved: false,
    };
  };

  const handleHandlePointerDown = (
    which: 'left_handle' | 'right_handle',
    e: React.PointerEvent<HTMLButtonElement>,
  ) => {
    e.stopPropagation();
    if (trackRef.current) {
      trackRef.current.setPointerCapture(e.pointerId);
    }
    setIsDragging(true);
    setHoverProbe(null);
    dragRef.current = {
      mode: which,
      startX: e.clientX,
      initialYear: currentYear,
      initialCenter: effectiveWindowCenter,
      moved: true,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!trackRef.current) return;

    if (drag.mode === 'none') {
      const rect = trackRef.current.getBoundingClientRect();
      const ratio = clamp((e.clientX - rect.left) / Math.max(1, rect.width), 0, 1);
      const yr = normalizeNonZeroYear(Math.round(startYear + ratio * visibleSpan), ratio >= 0.5);
      setHoverProbe({ pct: ratio * 100, year: yr });
      return;
    }

    if (drag.mode === 'left_handle' && normalizedRange) {
      const candidate = clamp(clientXToYear(e.clientX), GLOBAL_MIN_YEAR, normalizedRange[1] - 1);
      const safeStart = candidate === 0 ? -1 : candidate;
      if (safeStart !== normalizedRange[0]) {
        updateRangeBounds(safeStart, normalizedRange[1]);
      }
      return;
    }

    if (drag.mode === 'right_handle' && normalizedRange) {
      const candidate = clamp(clientXToYear(e.clientX), normalizedRange[0] + 1, GLOBAL_MAX_YEAR);
      const safeEnd = candidate === 0 ? 1 : candidate;
      if (safeEnd !== normalizedRange[1]) {
        updateRangeBounds(normalizedRange[0], safeEnd);
      }
      return;
    }

    const dx = e.clientX - drag.startX;
    if (Math.abs(dx) > 3) drag.moved = true;

    const width = trackRef.current.clientWidth || 880;
    const yearsPerPx = visibleSpan / width;

    if (normalizedRange) {
      const target = clamp(
        clientXToYear(e.clientX),
        normalizedRange[0],
        normalizedRange[1],
      );
      const safeYear = target === 0 ? -1 : target;
      if (safeYear !== currentYear) {
        emitYearChange(safeYear, { immediateSettled: false });
      }
      return;
    }

    let nextYear = clamp(
      Math.round(drag.initialYear - dx * yearsPerPx),
      GLOBAL_MIN_YEAR,
      GLOBAL_MAX_YEAR,
    );
    if (nextYear === 0) nextYear = dx > 0 ? -1 : 1;
    if (nextYear !== currentYear) {
      emitYearChange(nextYear, { immediateSettled: false });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (drag.mode === 'none') return;
    const wasRulerClick = drag.mode === 'ruler' && !drag.moved;
    dragRef.current.mode = 'none';
    setIsDragging(false);

    if (wasRulerClick && trackRef.current) {
      let clickedYear = clientXToYear(e.clientX);
      if (normalizedRange) {
        clickedYear = clamp(clickedYear, normalizedRange[0], normalizedRange[1]);
        if (clickedYear === 0) clickedYear = -1;
      }
      emitYearChange(clickedYear, { immediateSettled: true });
    } else {
      timelineStore.flushSettledNow();
    }
  };

  const commitYearInput = () => {
    setEditingInput(false);
    const parsed = parseInt(yearInputText.trim(), 10);
    if (!Number.isNaN(parsed)) {
      let target = normalizeNonZeroYear(parsed, parsed > 0);
      if (normalizedRange) {
        target = clamp(target, normalizedRange[0], normalizedRange[1]);
        if (target === 0) target = -1;
      }
      emitYearChange(target, { immediateSettled: true });
      setYearInputText(String(target));
    } else {
      setYearInputText(String(currentYear));
    }
  };

  const commitRangeField = (field: 'start' | 'end') => {
    setEditingRangeField(null);
    if (!normalizedRange) return;
    const rawText = field === 'start' ? rangeStartText : rangeEndText;
    const parsed = parseInt(rawText.trim(), 10);
    if (Number.isNaN(parsed)) {
      setRangeStartText(String(normalizedRange[0]));
      setRangeEndText(String(normalizedRange[1]));
      return;
    }
    if (field === 'start') {
      const nextStart = clamp(
        normalizeNonZeroYear(parsed, false),
        GLOBAL_MIN_YEAR,
        normalizedRange[1] - 1,
      );
      const safeStart = nextStart === 0 ? -1 : nextStart;
      setWindowCenter((safeStart + normalizedRange[1]) * 0.5);
      updateRangeBounds(safeStart, normalizedRange[1]);
    } else {
      const nextEnd = clamp(
        normalizeNonZeroYear(parsed, true),
        normalizedRange[0] + 1,
        GLOBAL_MAX_YEAR,
      );
      const safeEnd = nextEnd === 0 ? 1 : nextEnd;
      setWindowCenter((normalizedRange[0] + safeEnd) * 0.5);
      updateRangeBounds(normalizedRange[0], safeEnd);
    }
  };

  const handleSelectEpoch = (preset: AtlasDatasetPreset) => {
    setEpochMenuOpen(false);
    const presetSpan = clamp(Math.max(40, Math.round((preset.maxYear - preset.minYear) * 1.15)), 40, 600);
    setVisibleSpan(presetSpan);
    setWindowCenter(preset.defaultYear);
    if (onJumpToEpoch) {
      onJumpToEpoch(preset);
    } else {
      onChangeSelectedRange(null);
      emitYearChange(preset.defaultYear, { immediateSettled: true });
    }
  };

  const playheadPct = normalizedRange
    ? clamp(((currentYear - startYear) / visibleSpan) * 100, 0, 100)
    : 50;

  const leftHandlePct = normalizedRange
    ? clamp(((normalizedRange[0] - startYear) / visibleSpan) * 100, 0, 100)
    : 0;
  const rightHandlePct = normalizedRange
    ? clamp(((normalizedRange[1] - startYear) / visibleSpan) * 100, 0, 100)
    : 100;

  return (
    <section
      aria-label={ui.timelineSectionAria}
      className={`pointer-events-none fixed bottom-3 ${
        sidebarOpen ? 'left-3 right-3 sm:left-4 sm:right-4 lg:right-[392px]' : 'inset-x-3 sm:inset-x-4'
      } z-20 flex flex-col items-center transition-[right] duration-200 ease-out`}
    >
      <div className="pointer-events-auto w-full max-w-[1040px]">
        {/* Precision Micro-Latch Collapse / Expand Handle */}
        <div className="flex justify-center mb-1.5">
          <div className="flex items-center gap-1 rounded-lg atlas-chassis px-1 py-0.5">
            {collapsed && (
              <>
                <button
                  type="button"
                  onClick={onTogglePlay}
                  aria-label={isPlaying ? ui.pauseAria : ui.playAria}
                  className="flex items-center justify-center w-6 h-6 rounded-md bg-sky-400 hover:bg-sky-300 text-slate-950 transition-colors cursor-pointer atlas-focus"
                >
                  {isPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                </button>
                <span className="h-3.5 w-px bg-white/[0.09] mx-0.5" aria-hidden="true" />
              </>
            )}

            <button
              type="button"
              onClick={() => setCollapsed((c) => !c)}
              className="flex items-center gap-1.5 h-6 px-2.5 rounded-md text-[11px] font-medium text-slate-300 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer whitespace-nowrap atlas-focus"
              aria-expanded={!collapsed}
              aria-label={collapsed ? ui.expandTimelineAria : ui.collapseTimelineAria}
            >
              {collapsed ? (
                <>
                  <ChevronUp className="w-3.5 h-3.5 text-sky-400" />
                  <span className="font-mono tabular-nums text-white font-semibold">
                    {formatYearByLang(currentYear, language)}
                  </span>
                  {normalizedRange && (
                    <>
                      <span className="text-slate-600" aria-hidden="true">
                        ·
                      </span>
                      <span className="font-mono tabular-nums text-sky-300">
                        {formatYearByLang(normalizedRange[0], language, true)} –{' '}
                        {formatYearByLang(normalizedRange[1], language, true)}
                      </span>
                    </>
                  )}
                  <span className="text-slate-600" aria-hidden="true">
                    ·
                  </span>
                  <span>{ui.expandTimelineBtn}</span>
                </>
              ) : (
                <>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                  <span>{ui.collapseTimelineBtn}</span>
                </>
              )}
            </button>
          </div>
        </div>

        <AnimatePresence initial={false}>
          {!collapsed && (
            <motion.div
              key="timeline-body"
              initial={{ opacity: 0, y: 14, scale: 0.99 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 14, scale: 0.99 }}
              transition={{ duration: 0.2, ease: DOCK_EASE }}
              className="rounded-2xl atlas-chassis atlas-surface-rim px-3.5 sm:px-4 py-3"
            >
              {/* Top Chronometer Deck */}
              <div className="flex flex-wrap lg:flex-nowrap items-center justify-between gap-x-3 gap-y-2 mb-2.5">
                {/* Left: Epoch Quick-Jump Year Display + Unboxed Resolution Readout */}
                <div ref={epochMenuRef} className="relative flex items-center gap-2.5 shrink-0">
                  {epochPresets.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => setEpochMenuOpen((o) => !o)}
                      aria-expanded={epochMenuOpen}
                      aria-haspopup="menu"
                      aria-label={EPOCH_MENU_LABELS[language].buttonAria}
                      data-testid="epoch-preset-trigger"
                      className="group flex items-center gap-1.5 -ml-1.5 px-1.5 py-1 rounded-lg hover:bg-white/[0.06] transition-colors cursor-pointer atlas-focus"
                    >
                      <span
                        className="text-[18px] leading-none font-semibold text-white font-mono tabular-nums tracking-tight whitespace-nowrap"
                        data-testid="current-year-display"
                      >
                        {formatYearByLang(currentYear, language)}
                      </span>
                      <ChevronUp
                        className={`w-3.5 h-3.5 text-slate-400 group-hover:text-sky-300 transition-transform duration-200 ${
                          epochMenuOpen ? 'rotate-180 text-sky-400' : ''
                        }`}
                      />
                    </button>
                  ) : (
                    <span
                      className="text-[18px] leading-none font-semibold text-white font-mono tabular-nums tracking-tight whitespace-nowrap"
                      data-testid="current-year-display"
                    >
                      {formatYearByLang(currentYear, language)}
                    </span>
                  )}

                  <span className="h-3.5 w-px bg-white/[0.1]" aria-hidden="true" />
                  <span className="text-[11px] text-slate-400 font-mono tabular-nums whitespace-nowrap">
                    {ui.resolutionLabel(minorStep)}
                  </span>

                  {/* Upward Historical Epoch Quick-Jump Popover */}
                  <AnimatePresence>
                    {epochMenuOpen && epochPresets.length > 0 && (
                      <motion.div
                        role="menu"
                        aria-label={EPOCH_MENU_LABELS[language].heading}
                        initial={{ opacity: 0, y: 8, scale: 0.97 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 8, scale: 0.97 }}
                        transition={{ duration: 0.16, ease: DOCK_EASE }}
                        className="absolute left-0 bottom-full mb-3 w-80 max-w-[calc(100vw-2rem)] rounded-xl atlas-popover p-2 z-40 origin-bottom-left"
                      >
                        <div className="flex items-center gap-1.5 px-2.5 py-1.5 mb-1 border-b border-white/[0.07] text-[11px] font-medium text-slate-400">
                          <History className="w-3.5 h-3.5 text-[#E2C08D]" aria-hidden="true" />
                          <span>{EPOCH_MENU_LABELS[language].heading}</span>
                        </div>
                        <div className="space-y-0.5">
                          {epochPresets.map((preset) => {
                            const isActiveEpoch =
                              currentYear >= preset.minYear && currentYear <= preset.maxYear;
                            return (
                              <button
                                key={preset.id}
                                type="button"
                                role="menuitem"
                                data-testid={`epoch-preset-${preset.id}`}
                                onClick={() => handleSelectEpoch(preset)}
                                className={`w-full flex flex-col gap-0.5 px-2.5 py-2 rounded-lg text-left transition-colors duration-150 cursor-pointer atlas-focus ${
                                  isActiveEpoch
                                    ? 'bg-sky-400/[0.14] ring-1 ring-inset ring-sky-400/35 text-white'
                                    : 'text-slate-200 hover:bg-white/[0.06] hover:text-white'
                                }`}
                              >
                                <span className="text-xs font-medium leading-snug">
                                  {getLocalizedPresetName(preset, language)}
                                </span>
                                <span className="text-[11px] font-mono tabular-nums text-[#E2C08D]">
                                  {formatYearByLang(preset.minYear, language, true)} –{' '}
                                  {formatYearByLang(preset.maxYear, language, true)}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                {/* Center: Recessed Transport & Playback Speed Deck */}
                <div className="flex items-center gap-0.5 p-0.5 rounded-xl atlas-well shrink-0">
                  <button
                    type="button"
                    onClick={() => stepYear(-10)}
                    className="flex items-center gap-0.5 h-7 px-2 rounded-lg text-xs font-mono tabular-nums text-slate-300 hover:text-white hover:bg-white/[0.07] active:scale-95 transition-all duration-150 cursor-pointer whitespace-nowrap shrink-0 atlas-focus"
                    aria-label={ui.stepBack10Aria}
                  >
                    <ChevronsLeft className="w-3.5 h-3.5" />
                    <span>10</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => stepYear(-1)}
                    className="flex items-center gap-0.5 h-7 px-2 rounded-lg text-xs font-mono tabular-nums text-slate-200 hover:text-white hover:bg-white/[0.07] active:scale-95 transition-all duration-150 cursor-pointer whitespace-nowrap shrink-0 atlas-focus"
                    aria-label={ui.stepBack1Aria}
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    <span>{ui.oneYearShort}</span>
                  </button>

                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.96 }}
                    onClick={onTogglePlay}
                    className="flex items-center gap-1.5 h-7 px-3.5 mx-0.5 rounded-lg bg-sky-400 hover:bg-sky-300 text-xs font-semibold text-slate-950 transition-colors duration-150 shadow-[0_0_16px_rgba(56,189,248,0.24)] cursor-pointer whitespace-nowrap shrink-0 atlas-focus"
                    aria-label={isPlaying ? ui.pauseAria : ui.playAria}
                  >
                    {isPlaying ? (
                      <>
                        <Pause className="w-3.5 h-3.5" />
                        <span>{ui.pauseBtn}</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5" />
                        <span>{normalizedRange ? ui.loopPlayBtn : ui.playBtn}</span>
                      </>
                    )}
                  </motion.button>

                  <button
                    type="button"
                    onClick={() => stepYear(1)}
                    className="flex items-center gap-0.5 h-7 px-2 rounded-lg text-xs font-mono tabular-nums text-slate-200 hover:text-white hover:bg-white/[0.07] active:scale-95 transition-all duration-150 cursor-pointer whitespace-nowrap shrink-0 atlas-focus"
                    aria-label={ui.stepForward1Aria}
                  >
                    <span>{ui.oneYearShort}</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => stepYear(10)}
                    className="flex items-center gap-0.5 h-7 px-2 rounded-lg text-xs font-mono tabular-nums text-slate-300 hover:text-white hover:bg-white/[0.07] active:scale-95 transition-all duration-150 cursor-pointer whitespace-nowrap shrink-0 atlas-focus"
                    aria-label={ui.stepForward10Aria}
                  >
                    <span>10</span>
                    <ChevronsRight className="w-3.5 h-3.5" />
                  </button>

                  <div className="h-4 w-px bg-white/[0.09] mx-0.5" aria-hidden="true" />

                  <button
                    type="button"
                    onClick={onToggleSpeed}
                    className={`h-7 px-2 rounded-lg text-xs font-mono tabular-nums transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0 atlas-focus ${
                      playbackSpeed === 5
                        ? 'bg-sky-400/[0.18] text-sky-300 font-semibold'
                        : 'text-slate-300 hover:text-white hover:bg-white/[0.07]'
                    }`}
                    aria-label={ui.speedAria(playbackSpeed)}
                  >
                    {playbackSpeed}×
                  </button>
                </div>

                {/* Right: Interval Caliper + Year Jump + Vernier Scale Zoom */}
                <div className="flex items-center gap-1.5 shrink-0">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={toggleRangeSelection}
                      aria-pressed={normalizedRange !== null}
                      aria-label={ui.rangeToggleAria}
                      className={`flex items-center gap-1.5 h-7 px-2.5 rounded-lg border text-xs font-medium transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0 atlas-focus ${
                        normalizedRange
                          ? 'bg-sky-400/[0.15] border-sky-400/45 text-sky-200'
                          : 'atlas-well text-slate-300 hover:text-white hover:bg-white/[0.05]'
                      }`}
                    >
                      <Repeat className="w-3.5 h-3.5 text-sky-400" />
                      <span>{ui.rangeToggleBtn}</span>
                    </button>

                    {normalizedRange && (
                      <div className="flex items-center gap-1">
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            commitRangeField('start');
                          }}
                        >
                          <input
                            type="text"
                            inputMode="numeric"
                            value={rangeStartText}
                            onFocus={() => setEditingRangeField('start')}
                            onChange={(e) => setRangeStartText(e.target.value)}
                            onBlur={() => commitRangeField('start')}
                            aria-label={ui.rangeStartAria}
                            className="w-13 h-7 px-1.5 rounded-lg bg-sky-400/[0.08] border border-sky-400/35 text-xs font-mono tabular-nums text-sky-100 text-center focus:outline-none focus:border-sky-300"
                          />
                        </form>
                        <span className="text-xs text-slate-500 font-mono" aria-hidden="true">
                          –
                        </span>
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            commitRangeField('end');
                          }}
                        >
                          <input
                            type="text"
                            inputMode="numeric"
                            value={rangeEndText}
                            onFocus={() => setEditingRangeField('end')}
                            onChange={(e) => setRangeEndText(e.target.value)}
                            onBlur={() => commitRangeField('end')}
                            aria-label={ui.rangeEndAria}
                            className="w-13 h-7 px-1.5 rounded-lg bg-sky-400/[0.08] border border-sky-400/35 text-xs font-mono tabular-nums text-sky-100 text-center focus:outline-none focus:border-sky-300"
                          />
                        </form>
                        <button
                          type="button"
                          onClick={() => onChangeSelectedRange(null)}
                          aria-label={ui.clearRangeAria}
                          className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer atlas-focus"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="hidden sm:block h-4 w-px bg-white/[0.09] mx-0.5" aria-hidden="true" />

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      commitYearInput();
                    }}
                    className="hidden sm:flex items-center gap-1.5"
                  >
                    <label
                      htmlFor="timeline-year-jump"
                      className="text-xs text-slate-400 whitespace-nowrap"
                    >
                      {ui.jumpLabel}
                    </label>
                    <input
                      id="timeline-year-jump"
                      type="text"
                      inputMode="numeric"
                      value={yearInputText}
                      onFocus={() => setEditingInput(true)}
                      onChange={(e) => setYearInputText(e.target.value)}
                      onBlur={commitYearInput}
                      aria-label={ui.jumpInputAria}
                      className="w-15 h-7 px-1.5 rounded-lg atlas-well text-xs font-mono tabular-nums text-slate-100 text-center focus:outline-none focus:border-sky-400/70"
                    />
                  </form>

                  <div className="h-4 w-px bg-white/[0.09] mx-0.5" aria-hidden="true" />

                  <button
                    type="button"
                    onClick={() =>
                      setVisibleSpan((prev) => (prev <= MIN_SPAN_YEARS ? 100 : MIN_SPAN_YEARS))
                    }
                    aria-pressed={minorStep === 1}
                    aria-label={ui.oneYearTickAria}
                    className={`h-7 px-2 rounded-lg border text-xs font-mono tabular-nums transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0 atlas-focus ${
                      minorStep === 1
                        ? 'bg-sky-400/[0.15] border-sky-400/45 text-sky-300 font-medium'
                        : 'atlas-well text-slate-300 hover:text-white hover:bg-white/[0.05]'
                    }`}
                  >
                    {ui.oneYearTickBtn}
                  </button>

                  <div className="flex items-center gap-0.5 p-0.5 rounded-lg atlas-well">
                    <button
                      type="button"
                      onClick={() => zoomTimeline(0.65)}
                      disabled={visibleSpan <= MIN_SPAN_YEARS}
                      className="p-1 rounded-md hover:bg-white/[0.08] disabled:opacity-35 text-slate-200 transition-colors cursor-pointer atlas-focus"
                      aria-label={ui.zoomInTimelineAria}
                    >
                      <ZoomIn className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => zoomTimeline(1.55)}
                      disabled={visibleSpan >= MAX_SPAN_YEARS}
                      className="p-1 rounded-md hover:bg-white/[0.08] disabled:opacity-35 text-slate-200 transition-colors cursor-pointer atlas-focus"
                      aria-label={ui.zoomOutTimelineAria}
                    >
                      <ZoomOut className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Recessed Optical Vernier Temporal Ruler with Live Hover Probe & Caliper Handles */}
              <div
                ref={trackRef}
                onWheel={handleTrackWheel}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerLeave={() => {
                  if (!isDragging) setHoverProbe(null);
                }}
                role="slider"
                tabIndex={0}
                aria-label={ui.rulerAria}
                aria-valuemin={normalizedRange ? normalizedRange[0] : GLOBAL_MIN_YEAR}
                aria-valuemax={normalizedRange ? normalizedRange[1] : GLOBAL_MAX_YEAR}
                aria-valuenow={currentYear}
                onKeyDown={(e) => {
                  const delta = e.shiftKey ? 10 : 1;
                  if (e.key === 'ArrowLeft') stepYear(-delta);
                  else if (e.key === 'ArrowRight') stepYear(delta);
                }}
                className="relative h-[52px] rounded-xl atlas-well overflow-hidden select-none cursor-ew-resize atlas-focus"
              >
                {/* Edge Vignettes */}
                <div
                  className="pointer-events-none absolute inset-y-0 left-0 w-12 z-10"
                  style={{
                    background: 'linear-gradient(90deg, #060911 0%, rgba(6,9,17,0) 100%)',
                  }}
                />
                <div
                  className="pointer-events-none absolute inset-y-0 right-0 w-12 z-10"
                  style={{
                    background: 'linear-gradient(270deg, #060911 0%, rgba(6,9,17,0) 100%)',
                  }}
                />

                {/* Reference Hairlines */}
                <div className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 h-px bg-white/[0.04]" />

                {/* Selected Time Interval Caliper Window */}
                {normalizedRange && (
                  <>
                    <div
                      style={{ width: `${leftHandlePct}%` }}
                      className="pointer-events-none absolute inset-y-0 left-0 bg-black/65 z-[5]"
                    />
                    <div
                      style={{
                        left: `${leftHandlePct}%`,
                        width: `${Math.max(0, rightHandlePct - leftHandlePct)}%`,
                        background:
                          'linear-gradient(180deg, rgba(56,189,248,0.14) 0%, rgba(56,189,248,0.03) 100%)',
                      }}
                      className="pointer-events-none absolute inset-y-0 border-y border-sky-400/45 z-[6]"
                    />
                    <div
                      style={{ left: `${rightHandlePct}%` }}
                      className="pointer-events-none absolute inset-y-0 right-0 bg-black/65 z-[5]"
                    />
                  </>
                )}

                {/* Dual-Edge Graduated Vernier Ticks */}
                {ticks.map((t) => (
                  <div
                    key={t.year}
                    style={{ left: `${t.pct}%` }}
                    className="absolute inset-y-0 -translate-x-1/2 flex flex-col items-center justify-between pointer-events-none z-[7]"
                  >
                    <div
                      className={
                        t.isMajor
                          ? 'w-px h-1.5 bg-slate-400/45'
                          : t.isMedium
                            ? 'w-px h-1 bg-slate-600/40'
                            : 'w-px h-0.5 bg-transparent'
                      }
                    />
                    {t.isMajor && t.pct >= 5 && t.pct <= 95 && (
                      <span className="text-[10px] leading-none font-mono tabular-nums text-slate-300/90 whitespace-nowrap">
                        {formatYearByLang(t.year, language, true)}
                      </span>
                    )}
                    <div
                      className={
                        t.isMajor
                          ? 'w-px h-3.5 bg-slate-200/80'
                          : t.isMedium
                            ? 'w-px h-2.5 bg-slate-500/65'
                            : minorStep === 1
                              ? 'w-px h-2 bg-sky-400/55'
                              : 'w-px h-1.5 bg-slate-700/80'
                      }
                    />
                  </div>
                ))}

                {/* Live Hover Precision Cursor Hairline */}
                {hoverProbe && !isDragging && (
                  <div
                    style={{ left: `${hoverProbe.pct}%` }}
                    className="pointer-events-none absolute inset-y-0 -translate-x-1/2 z-15 flex flex-col items-center"
                  >
                    <div className="px-1.5 py-0.5 rounded-b bg-slate-900/95 border-x border-b border-white/[0.12] text-[9px] leading-none font-mono tabular-nums text-[#E2C08D] whitespace-nowrap">
                      {formatYearByLang(hoverProbe.year, language, true)}
                    </div>
                    <div className="w-px flex-1 bg-[#E2C08D]/45" />
                  </div>
                )}

                {/* Interactive Left Caliper Bracket Handle */}
                {normalizedRange && (
                  <button
                    type="button"
                    role="slider"
                    aria-label={ui.leftHandleAria}
                    aria-valuemin={GLOBAL_MIN_YEAR}
                    aria-valuemax={normalizedRange[1] - 1}
                    aria-valuenow={normalizedRange[0]}
                    style={{ left: `${leftHandlePct}%` }}
                    onPointerDown={(e) => handleHandlePointerDown('left_handle', e)}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      const step = e.shiftKey ? 5 : 1;
                      if (e.key === 'ArrowLeft') {
                        updateRangeBounds(normalizedRange[0] - step, normalizedRange[1]);
                      } else if (e.key === 'ArrowRight') {
                        updateRangeBounds(
                          Math.min(normalizedRange[1] - 1, normalizedRange[0] + step),
                          normalizedRange[1],
                        );
                      }
                    }}
                    className="absolute top-0 bottom-0 -translate-x-1/2 z-30 w-5 flex items-center justify-center cursor-ew-resize focus:outline-none group"
                  >
                    <span className="absolute inset-y-0 w-px bg-sky-300 shadow-[0_0_8px_rgba(56,189,248,0.55)]" />
                    <span className="relative w-3 h-5 rounded-[3px] bg-sky-400 group-hover:bg-sky-300 group-focus-visible:ring-2 group-focus-visible:ring-white text-slate-950 shadow-[0_2px_8px_rgba(0,0,0,0.75)] flex items-center justify-center gap-0.5 transition-colors">
                      <span className="w-px h-2.5 bg-slate-950/75" />
                      <span className="w-px h-2.5 bg-slate-950/75" />
                    </span>
                  </button>
                )}

                {/* Interactive Right Caliper Bracket Handle */}
                {normalizedRange && (
                  <button
                    type="button"
                    role="slider"
                    aria-label={ui.rightHandleAria}
                    aria-valuemin={normalizedRange[0] + 1}
                    aria-valuemax={GLOBAL_MAX_YEAR}
                    aria-valuenow={normalizedRange[1]}
                    style={{ left: `${rightHandlePct}%` }}
                    onPointerDown={(e) => handleHandlePointerDown('right_handle', e)}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      const step = e.shiftKey ? 5 : 1;
                      if (e.key === 'ArrowLeft') {
                        updateRangeBounds(
                          normalizedRange[0],
                          Math.max(normalizedRange[0] + 1, normalizedRange[1] - step),
                        );
                      } else if (e.key === 'ArrowRight') {
                        updateRangeBounds(normalizedRange[0], normalizedRange[1] + step);
                      }
                    }}
                    className="absolute top-0 bottom-0 -translate-x-1/2 z-30 w-5 flex items-center justify-center cursor-ew-resize focus:outline-none group"
                  >
                    <span className="absolute inset-y-0 w-px bg-sky-300 shadow-[0_0_8px_rgba(56,189,248,0.55)]" />
                    <span className="relative w-3 h-5 rounded-[3px] bg-sky-400 group-hover:bg-sky-300 group-focus-visible:ring-2 group-focus-visible:ring-white text-slate-950 shadow-[0_2px_8px_rgba(0,0,0,0.75)] flex items-center justify-center gap-0.5 transition-colors">
                      <span className="w-px h-2.5 bg-slate-950/75" />
                      <span className="w-px h-2.5 bg-slate-950/75" />
                    </span>
                  </button>
                )}

                {/* Sapphire Playhead Index Needle */}
                <div
                  style={{ left: `${playheadPct}%` }}
                  className={`absolute top-0 bottom-0 -translate-x-1/2 z-20 flex flex-col items-center pointer-events-none ${
                    !isDragging && normalizedRange ? 'transition-[left] duration-150 ease-out' : ''
                  }`}
                >
                  <div className="w-2.5 h-1.5 rounded-b-[2px] bg-sky-300 shadow-[0_0_8px_rgba(56,189,248,0.8)]" />
                  <div className="w-px flex-1 bg-sky-300/95 shadow-[0_0_8px_rgba(56,189,248,0.65)]" />
                  <div className="w-2 h-0.5 bg-sky-300" />
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </section>
  );
};
