import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Compass,
  Crosshair,
  Globe,
  Languages,
  Layers,
  Map as MapIcon,
  Minus,
  Plus,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { AppLanguage, OverlayLayerId, ProjectionMode, SpaceStage } from '../types/history';
import {
  getOverlayLayerName,
  getOverlayLayerSubtitle,
  SUPPORTED_LANGUAGES,
  UI_TEXT,
} from '../i18n/translations';
import { getActivePolityPhase } from '../utils/geoMath';

interface GlobalHeaderBarProps {
  language: AppLanguage;
  onChangeLanguage: (lang: AppLanguage) => void;
  currentYear: number;
  activeLayers: OverlayLayerId[];
  projectionMode: ProjectionMode;
  spaceStage: SpaceStage;
  hoverCoords?: [number, number] | null;
  subscribeHoverCoords?: (
    listener: (coords: [number, number] | null) => void,
  ) => () => void;
  onOpenIntro: () => void;
  onToggleLayer: (layerId: OverlayLayerId) => void;
  onClearLayers: () => void;
  onSelectTerrestrialLayers: () => void;
  onSetProjection: (mode: ProjectionMode) => void;
  onCameraAction: (kind: 'zoom_in' | 'zoom_out' | 'reset_north') => void;
}

export const OVERLAY_LAYER_OPTIONS: Array<{
  id: OverlayLayerId;
  label: string;
  subtitle: string;
  accentHex: string;
}> = [
  {
    id: 'population_density',
    label: '人口密度',
    subtitle: '定量密度热区（15–160+ 人/km²）',
    accentHex: '#3B82F6',
  },
  {
    id: 'night_lights',
    label: '夜晚光照',
    subtitle: '聚落人口分布与工矿夜光辐射',
    accentHex: '#F59E0B',
  },
  {
    id: 'transport_routes',
    label: '运输航道',
    subtitle: '真实海峡海角样条航线与频次着色',
    accentHex: '#F87171',
  },
  {
    id: 'species_discovery',
    label: '物种发现',
    subtitle: '新动植物发现地点与博物命名提示',
    accentHex: '#34D399',
  },
  {
    id: 'mortality_catastrophe',
    label: '死亡浩劫',
    subtitle: '伤亡人数定量热区与平滑淡入淡出',
    accentHex: '#EF4444',
  },
  {
    id: 'space_race',
    label: '月球与深空',
    subtitle: '滚轮缩至太阳系平面与探测器轨迹',
    accentHex: '#38BDF8',
  },
];

function formatCoordPair(
  coords: [number, number] | null,
  fallbackCoords: [number, number] = [0, 0],
): string {
  const [lon, lat] = coords ?? fallbackCoords;
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lon >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(2)}°${ns} · ${Math.abs(lon).toFixed(2)}°${ew}`;
}

const LiveCoordinateReadout: React.FC<{
  brandShort: string;
  coordAria: string;
  deepSpaceCoord: string;
  spaceStage: SpaceStage;
  fallbackCoords: [number, number];
  hoverCoords?: [number, number] | null;
  subscribeHoverCoords?: (
    listener: (coords: [number, number] | null) => void,
  ) => () => void;
  onOpenIntro: () => void;
}> = React.memo(
  ({
    brandShort,
    coordAria,
    deepSpaceCoord,
    spaceStage,
    fallbackCoords,
    hoverCoords,
    subscribeHoverCoords,
    onOpenIntro,
  }) => {
    const [liveCoords, setLiveCoords] = useState<[number, number] | null>(hoverCoords ?? null);

    useEffect(() => {
      if (!subscribeHoverCoords) return;
      return subscribeHoverCoords(setLiveCoords);
    }, [subscribeHoverCoords]);

    const effectiveCoords = subscribeHoverCoords ? liveCoords : (hoverCoords ?? null);

    return (
      <div className="pointer-events-auto flex items-center h-10 px-2.5 sm:px-3.5 rounded-xl atlas-chassis atlas-surface-rim shrink-0 gap-2.5 sm:gap-3">
        {/* Crisp Observatory Brand Mark */}
        <button
          type="button"
          onClick={onOpenIntro}
          className="flex items-center gap-2 text-left group cursor-pointer atlas-focus rounded-md py-0.5 whitespace-nowrap shrink-0"
          aria-label={brandShort}
        >
          <svg
            viewBox="0 0 20 20"
            className="w-4 h-4 shrink-0 text-sky-400 group-hover:text-[#E2C08D] transition-colors duration-200"
            fill="none"
            aria-hidden="true"
          >
            <circle cx="10" cy="10" r="8" stroke="currentColor" strokeWidth="1.4" />
            <ellipse cx="10" cy="10" rx="3.4" ry="8" stroke="currentColor" strokeWidth="1.1" />
            <line x1="2" y1="10" x2="18" y2="10" stroke="currentColor" strokeWidth="1.1" />
          </svg>
          <span className="hidden md:inline font-display text-[13px] font-semibold tracking-tight text-slate-100 group-hover:text-white transition-colors">
            {brandShort}
          </span>
        </button>

        <span
          className="hidden sm:block h-4 w-px bg-white/[0.1] shrink-0"
          aria-hidden="true"
        />

        {/* Pure Live Geodesic Coordinate Readout (Tablet & Desktop) */}
        <div
          aria-label={coordAria}
          data-testid="coordinate-readout"
          className="hidden sm:flex items-center gap-1.5 shrink-0"
        >
          <Crosshair className="w-3.5 h-3.5 text-sky-400/85 shrink-0" aria-hidden="true" />
          <span className="text-[11px] font-mono tabular-nums text-slate-200 tracking-wide whitespace-nowrap">
            {spaceStage === 'earth'
              ? formatCoordPair(effectiveCoords, fallbackCoords)
              : deepSpaceCoord}
          </span>
        </div>
      </div>
    );
  },
);

const POPOVER_EASE: [number, number, number, number] = [0.16, 1, 0.3, 1];

export const GlobalHeaderBar: React.FC<GlobalHeaderBarProps> = ({
  language,
  onChangeLanguage,
  currentYear,
  activeLayers,
  projectionMode,
  spaceStage,
  hoverCoords,
  subscribeHoverCoords,
  onOpenIntro,
  onToggleLayer,
  onClearLayers,
  onSelectTerrestrialLayers,
  onSetProjection,
  onCameraAction,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);
  const langContainerRef = useRef<HTMLDivElement | null>(null);

  const ui = UI_TEXT[language];
  const activePolity = getActivePolityPhase(currentYear);
  const fallbackCoords: [number, number] = activePolity?.capitalCoords ?? [23.73, 37.98];

  const currentLangOption =
    SUPPORTED_LANGUAGES.find((l) => l.code === language) ?? SUPPORTED_LANGUAGES[0];

  const activeItems = OVERLAY_LAYER_OPTIONS.filter((m) => activeLayers.includes(m.id));
  const activeCount = activeItems.length;

  useEffect(() => {
    if (!menuOpen && !langMenuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (menuContainerRef.current && !menuContainerRef.current.contains(target)) {
        setMenuOpen(false);
      }
      if (langContainerRef.current && !langContainerRef.current.contains(target)) {
        setLangMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        setLangMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen, langMenuOpen]);

  const firstActiveLabel =
    activeCount > 0 ? getOverlayLayerName(activeItems[0].id, language) : '';
  const triggerLabel =
    activeCount === 0
      ? ui.layerTriggerDefault
      : activeCount === 1
        ? firstActiveLabel
        : `${firstActiveLabel} +${activeCount - 1}`;

  return (
    <header className="pointer-events-none fixed top-3 inset-x-3 sm:inset-x-4 z-30 flex items-center justify-between gap-2">
      {/* Top-Left: Brand Lockup & Live Geodesic Coordinate Telemetry */}
      <LiveCoordinateReadout
        brandShort={ui.brandShort}
        coordAria={ui.coordAria}
        deepSpaceCoord={ui.deepSpaceCoord}
        spaceStage={spaceStage}
        fallbackCoords={fallbackCoords}
        hoverCoords={hoverCoords}
        subscribeHoverCoords={subscribeHoverCoords}
        onOpenIntro={onOpenIntro}
      />

      {/* Top-Right: Unified Enterprise Geospatial Command Console */}
      <div className="pointer-events-auto flex items-center h-10 px-1 sm:px-1.5 rounded-xl atlas-chassis atlas-surface-rim shrink-0">
        {/* Segment 0: Official Overview Homepage (/) */}
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
            onOpenIntro();
          }}
          aria-label={ui.introNavAria}
          data-testid="header-intro-link"
          className="flex items-center h-7 px-2 sm:px-2.5 rounded-lg text-xs font-medium text-slate-300 hover:text-white hover:bg-white/[0.06] transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer atlas-focus"
        >
          {ui.introNavLabel}
        </a>

        <div className="h-4 w-px bg-white/[0.09] mx-0.5 sm:mx-1" aria-hidden="true" />

        {/* Segment 1: Language Selector (EN / 中文 / DE) */}
        <div ref={langContainerRef} className="relative shrink-0">
          <button
            type="button"
            onClick={() => {
              setLangMenuOpen((prev) => !prev);
              setMenuOpen(false);
            }}
            aria-expanded={langMenuOpen}
            aria-haspopup="menu"
            aria-label={ui.languageMenuAria}
            data-testid="language-menu-trigger"
            className={`flex items-center gap-1 sm:gap-1.5 h-7 px-1.5 sm:px-2.5 rounded-lg text-xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer atlas-focus ${
              langMenuOpen
                ? 'bg-white/[0.08] text-white'
                : 'text-slate-300 hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            <Languages className="hidden sm:block w-3.5 h-3.5 text-sky-400/90 shrink-0" />
            <span>{currentLangOption.shortLabel}</span>
            <ChevronDown
              className={`w-3 h-3 text-slate-400 transition-transform duration-200 ${
                langMenuOpen ? 'rotate-180 text-slate-200' : ''
              }`}
            />
          </button>

          <AnimatePresence>
            {langMenuOpen && (
              <motion.div
                role="menu"
                aria-label={ui.languageMenuAria}
                initial={{ opacity: 0, y: -6, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.97 }}
                transition={{ duration: 0.16, ease: POPOVER_EASE }}
                className="absolute right-0 mt-2.5 w-40 rounded-xl atlas-popover p-1.5 z-40 space-y-0.5 origin-top-right"
              >
                {SUPPORTED_LANGUAGES.map((opt) => {
                  const isSelected = opt.code === language;
                  return (
                    <button
                      key={opt.code}
                      type="button"
                      role="menuitemradio"
                      aria-checked={isSelected}
                      data-testid={`lang-option-${opt.code}`}
                      onClick={() => {
                        onChangeLanguage(opt.code);
                        setLangMenuOpen(false);
                      }}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs font-medium transition-colors duration-150 whitespace-nowrap cursor-pointer atlas-focus ${
                        isSelected
                          ? 'bg-sky-400/[0.14] text-white'
                          : 'text-slate-300 hover:bg-white/[0.06] hover:text-white'
                      }`}
                    >
                      <span>{opt.nativeLabel}</span>
                      {isSelected && <Check className="w-3.5 h-3.5 text-sky-400 shrink-0" />}
                    </button>
                  );
                })}
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <div className="h-4 w-px bg-white/[0.09] mx-0.5 sm:mx-1" aria-hidden="true" />

        {/* Segment 2: Thematic Layer Overlay Matrix */}
        <div ref={menuContainerRef} className="relative flex items-center shrink-0">
          <button
            type="button"
            onClick={() => {
              setMenuOpen((prev) => !prev);
              setLangMenuOpen(false);
            }}
            aria-expanded={menuOpen}
            aria-haspopup="menu"
            aria-label={ui.openLayerMenuAria}
            data-testid="layer-menu-trigger"
            className={`flex items-center gap-1.5 h-7 px-2 sm:px-2.5 rounded-lg text-xs font-medium transition-colors duration-150 whitespace-nowrap cursor-pointer atlas-focus ${
              activeCount > 0
                ? 'bg-sky-400/[0.14] text-sky-100 ring-1 ring-inset ring-sky-400/30'
                : menuOpen
                  ? 'bg-white/[0.08] text-white'
                  : 'text-slate-300 hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            <Layers className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span className="max-w-[68px] sm:max-w-[148px] truncate">{triggerLabel}</span>
            {activeCount > 1 && (
              <span className="text-[11px] font-mono tabular-nums text-sky-300">
                ({activeCount})
              </span>
            )}
            <ChevronDown
              className={`w-3 h-3 text-slate-400 transition-transform duration-200 ${
                menuOpen ? 'rotate-180 text-slate-200' : ''
              }`}
            />
          </button>

          {activeCount > 0 && (
            <button
              type="button"
              onClick={() => {
                onClearLayers();
                setMenuOpen(false);
              }}
              aria-label={ui.clearAllLayersAria}
              className="ml-0.5 p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.08] transition-colors duration-150 cursor-pointer atlas-focus"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}

          <AnimatePresence>
            {menuOpen && (
              <motion.div
                role="menu"
                aria-label={ui.layerMenuAria}
                initial={{ opacity: 0, y: -6, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.97 }}
                transition={{ duration: 0.16, ease: POPOVER_EASE }}
                className="absolute right-0 lg:right-36 top-full mt-2.5 w-80 max-w-[calc(100vw-1.5rem)] rounded-xl atlas-popover p-2 z-40 origin-top-right"
              >
                <div className="flex items-center justify-between px-2.5 py-2 mb-1 border-b border-white/[0.07] text-[11px]">
                  <span className="text-slate-400 font-medium">{ui.multiSelectHint}</span>
                  <span className="font-mono tabular-nums text-slate-300">
                    {ui.selectedCount(activeCount, OVERLAY_LAYER_OPTIONS.length)}
                  </span>
                </div>

                <div className="space-y-0.5">
                  {OVERLAY_LAYER_OPTIONS.map((item) => {
                    const isChecked = activeLayers.includes(item.id);
                    const localizedLabel = getOverlayLayerName(item.id, language);
                    const localizedSub = getOverlayLayerSubtitle(item.id, language);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="menuitemcheckbox"
                        aria-checked={isChecked}
                        data-testid={`layer-option-${item.id}`}
                        onClick={() => onToggleLayer(item.id)}
                        className={`w-full flex items-center justify-between gap-3 px-2.5 py-2 rounded-lg text-left transition-colors duration-150 cursor-pointer atlas-focus ${
                          isChecked
                            ? 'bg-sky-400/[0.12] text-white'
                            : 'text-slate-200 hover:bg-white/[0.05] hover:text-white'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className="w-1 h-6 rounded-full shrink-0 transition-opacity duration-150"
                            style={{
                              backgroundColor: item.accentHex,
                              opacity: isChecked ? 1 : 0.35,
                            }}
                            aria-hidden="true"
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-medium whitespace-nowrap">
                              {localizedLabel}
                            </div>
                            <div className="text-[11px] text-slate-400 truncate mt-0.5">
                              {localizedSub}
                            </div>
                          </div>
                        </div>

                        <span
                          className={`w-4 h-4 rounded-[4px] border flex items-center justify-center shrink-0 transition-all duration-150 ${
                            isChecked
                              ? 'bg-sky-400 border-sky-400 text-slate-950'
                              : 'border-white/20 bg-white/[0.03]'
                          }`}
                          aria-hidden="true"
                        >
                          {isChecked && <Check className="w-3 h-3 stroke-[2.75]" />}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="mt-2 pt-2 border-t border-white/[0.07] flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={onSelectTerrestrialLayers}
                    className="flex-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-300 hover:text-white hover:bg-white/[0.06] text-center transition-colors duration-150 cursor-pointer whitespace-nowrap atlas-focus"
                  >
                    {ui.selectAllTerrestrial}
                  </button>
                  <button
                    type="button"
                    disabled={activeCount === 0}
                    onClick={() => {
                      onClearLayers();
                      setMenuOpen(false);
                    }}
                    className="flex-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-400 hover:text-slate-100 disabled:opacity-35 hover:bg-white/[0.06] text-center transition-colors duration-150 cursor-pointer whitespace-nowrap atlas-focus"
                  >
                    {ui.clearLayersBtn}
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <div className="h-4 w-px bg-white/[0.09] mx-0.5 sm:mx-1" aria-hidden="true" />

        {/* Segment 3: 3D Globe / 2D Map Segmented Switcher with Shared Spring Glide */}
        <div
          role="group"
          aria-label={ui.projectionGroupAria}
          className="relative flex items-center gap-0.5 p-0.5 rounded-lg atlas-well"
        >
          <button
            type="button"
            onClick={() => onSetProjection('3d')}
            aria-pressed={projectionMode === '3d'}
            aria-label={ui.globe3dAria}
            className={`relative flex items-center gap-1 h-6 px-1.5 sm:px-2 rounded-md text-xs font-medium transition-colors duration-150 whitespace-nowrap cursor-pointer atlas-focus ${
              projectionMode === '3d' ? 'text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {projectionMode === '3d' && (
              <motion.span
                layoutId="projection-active-bg"
                transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                className="absolute inset-0 rounded-md bg-sky-400/[0.18] ring-1 ring-inset ring-sky-400/40"
                aria-hidden="true"
              />
            )}
            <Globe className="relative z-10 w-3 h-3 text-sky-400 shrink-0" />
            <span className="relative z-10 hidden sm:inline">{ui.globe3d}</span>
            <span className="relative z-10 sm:hidden font-mono text-[11px]">3D</span>
          </button>

          <button
            type="button"
            onClick={() => onSetProjection('2d')}
            aria-pressed={projectionMode === '2d'}
            aria-label={ui.map2dAria}
            className={`relative flex items-center gap-1 h-6 px-1.5 sm:px-2 rounded-md text-xs font-medium transition-colors duration-150 whitespace-nowrap cursor-pointer atlas-focus ${
              projectionMode === '2d' ? 'text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {projectionMode === '2d' && (
              <motion.span
                layoutId="projection-active-bg"
                transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                className="absolute inset-0 rounded-md bg-sky-400/[0.18] ring-1 ring-inset ring-sky-400/40"
                aria-hidden="true"
              />
            )}
            <MapIcon className="relative z-10 w-3 h-3 text-sky-400 shrink-0" />
            <span className="relative z-10 hidden sm:inline">{ui.map2d}</span>
            <span className="relative z-10 sm:hidden font-mono text-[11px]">2D</span>
          </button>
        </div>

        {/* Segment 4: Camera Optical Controls (Desktop & Tablet) */}
        <div className="hidden sm:flex items-center">
          <div className="h-4 w-px bg-white/[0.09] mx-1" aria-hidden="true" />
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => onCameraAction('zoom_in')}
              className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/[0.07] active:scale-95 transition-all duration-150 cursor-pointer atlas-focus"
              aria-label={ui.zoomInAria}
              title={ui.zoomInAria}
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onCameraAction('zoom_out')}
              className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/[0.07] active:scale-95 transition-all duration-150 cursor-pointer atlas-focus"
              aria-label={ui.zoomOutAria}
              title={ui.zoomOutAria}
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onCameraAction('reset_north')}
              className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/[0.07] active:scale-95 transition-all duration-150 cursor-pointer atlas-focus"
              aria-label={ui.resetNorthAria}
              title={ui.resetNorthAria}
            >
              <Compass className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </header>
  );
};
