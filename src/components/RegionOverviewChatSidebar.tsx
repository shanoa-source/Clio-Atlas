import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  CircleDot,
  Maximize2,
  Minimize2,
  PanelRightClose,
  PanelRightOpen,
  Send,
  SlidersHorizontal,
  SquareDashedMousePointer,
  Trash2,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AiChannelConfig,
  AppLanguage,
  ChatMessage,
  MapRegionSelection,
  OverlayLayerId,
  RegionDrawToolMode,
  RegionOverviewData,
  TimeRangeSelection,
} from '../types/history';
import {
  formatCompactCountByLang,
  getOverlayLayerName,
  getShortPolityLayerName,
  UI_TEXT,
} from '../i18n/translations';
import { SpatialDossierResponse } from '../types/pmtilesManifest';
import { formatDisplayModelName } from '../utils/aiChannelStorage';

interface RegionOverviewChatSidebarProps {
  language: AppLanguage;
  isOpen: boolean;
  onToggleOpen: () => void;
  overview: RegionOverviewData;
  selectedRegion: MapRegionSelection | null;
  drawToolMode: RegionDrawToolMode;
  currentYear: number;
  selectedRange: TimeRangeSelection;
  activeLayers: OverlayLayerId[];
  aiConfig: AiChannelConfig;
  onOpenAiConfig: () => void;
  onSetDrawToolMode: (mode: RegionDrawToolMode) => void;
  onClearRegion: () => void;
}

const DRAWER_EASE: [number, number, number, number] = [0.16, 1, 0.3, 1];

function renderFormattedChatText(text: string): React.ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function buildLayerAwareQuickPrompts(
  hasSelection: boolean,
  activePolityLabel: string | null,
  activeLayers: OverlayLayerId[],
  lang: AppLanguage,
): string[] {
  const hasPop = activeLayers.includes('population_density');
  const hasNight = activeLayers.includes('night_lights');

  if (lang === 'en') {
    if (hasPop && hasNight) {
      return [
        hasSelection
          ? 'Analyze how population density correlates with nighttime radiance in this region'
          : 'Compare urban oil-lamp density vs. harbor beacons and smelting furnace radiance',
        hasSelection
          ? 'How do urban lamps differ from harbor beacons and mining fires here?'
          : 'Why do lower-density mining zones still emit intense nighttime light?',
      ];
    }
    if (activeLayers.length >= 2) {
      const names = activeLayers.map((id) => getOverlayLayerName(id, 'en')).join(' & ');
      return [
        hasSelection
          ? `Analyze the spatial coupling of ${names} in this region`
          : `Analyze the historical relationship between ${names}`,
        `Summarize key quantitative patterns across ${names}`,
      ];
    }
    if (activeLayers.length === 1) {
      const singleName = getOverlayLayerName(activeLayers[0], 'en');
      return [
        hasSelection
          ? `Explain the ${singleName} pattern and drivers in this selected region`
          : `Explain the spatial distribution of ${singleName} at this period`,
        `Interpret the primary historical sources behind ${singleName}`,
      ];
    }
    const polityTarget = activePolityLabel || 'the active polity';
    return hasSelection
      ? [
          'Summarize the key historical events in this selected region and timeframe',
          `Analyze this region’s political and strategic role within ${polityTarget}`,
        ]
      : [
          `Summarize the current phase and territorial reach of ${polityTarget}`,
          'What major historical turning points define this year?',
        ];
  }

  if (lang === 'de') {
    if (hasPop && hasNight) {
      return [
        hasSelection
          ? 'Korrelation von Bevölkerungsdichte und Nachtbeleuchtung im Auswahlgebiet analysieren'
          : 'Städtische Öllampendichte mit Hafenleuchtfeuern und 24h-Schmelzöfen vergleichen',
        hasSelection
          ? 'Wie unterscheiden sich Stadtlichter, Hafenfeuer und Hüttenöfen hier?'
          : 'Warum zeigen dünner besiedelte Bergbaureviere dennoch starke Nachtstrahlung?',
      ];
    }
    if (activeLayers.length >= 2) {
      const names = activeLayers.map((id) => getOverlayLayerName(id, 'de')).join(' & ');
      return [
        hasSelection
          ? `Räumliche Kopplung von ${names} im Auswahlgebiet analysieren`
          : `Historische Wechselwirkung zwischen ${names} im aktuellen Zeitraum erklären`,
        `Wichtigste Befunde der aktiven Ebenen (${names}) zusammenfassen`,
      ];
    }
    if (activeLayers.length === 1) {
      const singleName = getOverlayLayerName(activeLayers[0], 'de');
      return [
        hasSelection
          ? `Verteilung und Ursachen von ${singleName} in diesem Gebiet erläutern`
          : `Räumliches Muster von ${singleName} in dieser Epoche analysieren`,
        `Quellenbefunde zur Ebene ${singleName} interpretieren`,
      ];
    }
    const polityTargetDe = activePolityLabel || 'der aktiven Herrschaft';
    return hasSelection
      ? [
          'Wichtigste historische Ereignisse dieses Gebiets zusammenfassen',
          `Politische und maritime Rolle dieses Gebiets in ${polityTargetDe} erläutern`,
        ]
      : [
          `Aktuelle Herrschaftsphase und territoriale Reichweite (${polityTargetDe}) zusammenfassen`,
          'Welche historischen Schlüsselereignisse prägen dieses Jahr?',
        ];
  }

  const scopePrefix = hasSelection ? '分析该选区在当前时间范围内' : '结合当前时间范围分析';
  if (hasPop && hasNight) {
    return [
      `${scopePrefix}人口密度与夜晚光照强度的分布关联`,
      hasSelection
        ? '该选区内高密城区油灯与工矿/港口夜火有何差异？'
        : '为什么部分低人口密度矿区仍呈现高强度夜间火光？',
    ];
  }

  if (activeLayers.length >= 2) {
    const names = activeLayers.map((id) => getOverlayLayerName(id, 'zh')).join('与');
    return [
      `${scopePrefix}${names}的空间耦合关系`,
      `解读当前叠加图层（${names}）反映的核心历史特征`,
    ];
  }

  if (activeLayers.length === 1) {
    const singleName = getOverlayLayerName(activeLayers[0], 'zh');
    return [
      `${scopePrefix}${singleName}的分布格局与成因`,
      `结合史料解读当前${singleName}图层的核心节点数据`,
    ];
  }

  const polityLabelZh = activePolityLabel || '当前政权';
  return hasSelection
    ? ['概括该选区在当前时间段的核心历史事件', `分析该选区在「${polityLabelZh}」疆域体系中的政治与海陆地位`]
    : [`概括当前年份「${polityLabelZh}」阶段特征与疆域态势`, '当前时间点有哪些关键历史转折事件？'];
}

export const RegionOverviewChatSidebar: React.FC<RegionOverviewChatSidebarProps> = ({
  language,
  isOpen,
  onToggleOpen,
  overview,
  selectedRegion,
  drawToolMode,
  currentYear,
  selectedRange,
  activeLayers,
  aiConfig,
  onOpenAiConfig,
  onSetDrawToolMode,
  onClearRegion,
}) => {
  const ui = UI_TEXT[language];
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputText, setInputText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [chatExpanded, setChatExpanded] = useState(false);
  const [spatialDossier, setSpatialDossier] = useState<SpatialDossierResponse | null>(null);
  const messageEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    messageEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, isSending]);

  useEffect(() => {
    if (!isOpen) return;
    const controller = new AbortController();
    fetch('/api/spatial-dossier', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        language,
        currentYear,
        selectedRange,
        activeLayers,
        selectedRegion,
      }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: SpatialDossierResponse | null) => {
        if (!controller.signal.aborted && data && Array.isArray(data.sovereigntyBreakdown)) {
          setSpatialDossier(data);
        }
      })
      .catch(() => {
        // Ignore aborted or offline dossier fetch
      });
    return () => controller.abort();
  }, [isOpen, language, currentYear, selectedRange, activeLayers, selectedRegion]);

  const overlaidFocusLabel = useMemo(() => {
    if (activeLayers.length === 0) return getShortPolityLayerName(language);
    return activeLayers.map((id) => getOverlayLayerName(id, language)).join(' + ');
  }, [activeLayers, language]);

  const quickPrompts = useMemo(
    () =>
      buildLayerAwareQuickPrompts(
        overview.hasSelection,
        overview.activePolityNameZh,
        activeLayers,
        language,
      ),
    [overview.hasSelection, overview.activePolityNameZh, activeLayers, language],
  );

  const activeChannelBadgeLabel = useMemo(() => {
    const modelLabel = formatDisplayModelName(aiConfig.model);
    if (aiConfig.mode === 'custom') {
      return `${ui.aiChannelCustomShort} · ${modelLabel}`;
    }
    return modelLabel;
  }, [aiConfig, ui.aiChannelCustomShort]);

  const sendQuestion = async (rawQuestion: string) => {
    const trimmed = rawQuestion.trim();
    if (!trimmed || isSending) return;

    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      text: trimmed,
    };

    const priorHistory = messages
      .filter((m) => !m.isError)
      .slice(-8)
      .map((m) => ({ role: m.role, text: m.text }));

    setMessages((prev) => [...prev, userMsg]);
    setInputText('');
    setIsSending(true);

    const streamMsgId = `m_${Date.now()}`;

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: trimmed,
          language,
          stream: true,
          history: priorHistory,
          aiConfig:
            aiConfig.mode === 'custom'
              ? {
                  mode: 'custom',
                  apiKey: aiConfig.apiKey,
                  baseUrl: aiConfig.baseUrl,
                  model: aiConfig.model,
                }
              : { mode: 'default' },
          mapState: {
            currentYear,
            selectedRange,
            activeLayers,
            selectedRegion,
            language,
          },
        }),
      });

      const contentType = res.headers.get('content-type') || '';
      if (!res.ok || !contentType.includes('text/event-stream') || !res.body) {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data?.error || `HTTP ${res.status}`);
        }

        const layerSummary = String(data.activeLayerSummaryZh || overlaidFocusLabel);
        const regionSummary =
          data.contextMode === 'region'
            ? `${String(data.regionTitleZh || overview.regionTitleZh)} · ${layerSummary}`
            : `${ui.globalTimelineBadge} · ${layerSummary}`;

        const modelMsg: ChatMessage = {
          id: streamMsgId,
          role: 'model',
          text: String(data.reply || ''),
          contextMode: data.contextMode === 'region' ? 'region' : 'global',
          regionLabel: regionSummary,
          modelUsed: typeof data.modelUsed === 'string' ? data.modelUsed : undefined,
        };
        setMessages((prev) => [...prev, modelMsg]);
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let sseBuffer = '';
      let insertedBubble = false;

      const ensureOrUpdateStreamBubble = (
        updater: (existing: ChatMessage) => ChatMessage,
      ) => {
        setMessages((prev) => {
          const idx = prev.findIndex((m) => m.id === streamMsgId);
          if (idx === -1) {
            insertedBubble = true;
            return [
              ...prev,
              updater({
                id: streamMsgId,
                role: 'model',
                text: '',
                contextMode: overview.hasSelection ? 'region' : 'global',
                regionLabel: `${
                  overview.hasSelection ? overview.regionTitleZh : ui.globalTimelineBadge
                } · ${overlaidFocusLabel}`,
              }),
            ];
          }
          const next = [...prev];
          next[idx] = updater(next[idx]);
          return next;
        });
      };

      const handleSsePayload = (payload: any) => {
        if (!payload || typeof payload !== 'object') return;
        if (payload.type === 'meta') {
          const layerSummary = String(payload.activeLayerSummaryZh || overlaidFocusLabel);
          const regionSummary =
            payload.contextMode === 'region'
              ? `${String(payload.regionTitleZh || overview.regionTitleZh)} · ${layerSummary}`
              : `${ui.globalTimelineBadge} · ${layerSummary}`;
          ensureOrUpdateStreamBubble((curr) => ({
            ...curr,
            contextMode: payload.contextMode === 'region' ? 'region' : 'global',
            regionLabel: regionSummary,
            modelUsed: typeof payload.modelUsed === 'string' ? payload.modelUsed : curr.modelUsed,
          }));
        } else if (payload.type === 'delta' && typeof payload.text === 'string') {
          ensureOrUpdateStreamBubble((curr) => ({
            ...curr,
            text: curr.text + payload.text,
          }));
        } else if (payload.type === 'done' && typeof payload.reply === 'string') {
          ensureOrUpdateStreamBubble((curr) => ({
            ...curr,
            text: curr.text || payload.reply,
          }));
        } else if (payload.type === 'error') {
          throw new Error(String(payload.error || ui.networkError));
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        sseBuffer += decoder.decode(value, { stream: true });
        const events = sseBuffer.split('\n\n');
        sseBuffer = events.pop() ?? '';
        for (const rawEv of events) {
          for (const line of rawEv.split('\n')) {
            const trimmedLine = line.trim();
            if (!trimmedLine.startsWith('data:')) continue;
            const jsonStr = trimmedLine.slice(5).trim();
            if (!jsonStr) continue;
            handleSsePayload(JSON.parse(jsonStr));
          }
        }
      }

      if (!insertedBubble) {
        ensureOrUpdateStreamBubble((curr) => curr);
      }
    } catch (err: any) {
      setMessages((prev) => {
        const filtered = prev.filter((m) => !(m.id === streamMsgId && !m.text.trim()));
        return [
          ...filtered,
          {
            id: `e_${Date.now()}`,
            role: 'model',
            text: err?.message || ui.networkError,
            isError: true,
          },
        ];
      });
    } finally {
      setIsSending(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendQuestion(inputText);
  };

  const expandChatAria =
    language === 'zh'
      ? chatExpanded
        ? '恢复分栏视图'
        : '展开 AI 对话区域'
      : language === 'de'
        ? chatExpanded
          ? 'Geteilte Ansicht wiederherstellen'
          : 'KI-Chatbereich erweitern'
        : chatExpanded
          ? 'Restore split view'
          : 'Expand AI analyst pane';

  return (
    <>
      {/* Collapsed Expand Trigger */}
      <AnimatePresence>
        {!isOpen && (
          <motion.div
            key="sidebar-collapsed-trigger"
            initial={{ opacity: 0, x: 14 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 14 }}
            transition={{ duration: 0.18, ease: DRAWER_EASE }}
            className="pointer-events-auto fixed top-16 right-3 sm:right-4 z-25 flex items-center"
          >
            <button
              type="button"
              onClick={onToggleOpen}
              className="flex items-center gap-2 h-9 px-3.5 rounded-xl atlas-chassis atlas-surface-rim text-xs font-medium text-slate-200 hover:text-white hover:border-sky-400/45 transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0 atlas-focus"
              aria-label={ui.expandSidebarAria}
            >
              <PanelRightOpen className="w-4 h-4 text-sky-400" />
              <span>{ui.expandSidebarBtn}</span>
              {overview.hasSelection && (
                <>
                  <span className="text-slate-600" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-sky-300 max-w-[104px] truncate">
                    {overview.regionTitleZh}
                  </span>
                </>
              )}
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Right Enterprise Spatial Dossier & AI Intelligence Drawer */}
      <AnimatePresence initial={false}>
        {isOpen && (
          <motion.aside
            key="region-overview-chat-sidebar"
            initial={{ opacity: 0, x: 24 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 24 }}
            transition={{ duration: 0.22, ease: DRAWER_EASE }}
            aria-label={ui.sidebarAria}
            className="pointer-events-auto fixed top-16 bottom-3 right-3 sm:right-4 z-25 w-[364px] max-w-[calc(100vw-1.5rem)] flex flex-col rounded-2xl atlas-chassis atlas-surface-rim overflow-hidden"
          >
            {/* Top Spatial Selection Toolbar */}
            <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-white/[0.08] shrink-0">
              <h2 className="font-display text-xs font-semibold text-slate-100 tracking-tight whitespace-nowrap">
                {ui.sidebarHeading}
              </h2>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => onSetDrawToolMode(drawToolMode === 'box' ? 'none' : 'box')}
                  aria-pressed={drawToolMode === 'box'}
                  aria-label={ui.boxSelectAria}
                  className={`flex items-center gap-1 h-7 px-2 rounded-lg border text-xs transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0 atlas-focus ${
                    drawToolMode === 'box'
                      ? 'bg-sky-400/[0.16] border-sky-400/50 text-sky-100 font-medium'
                      : 'atlas-well text-slate-300 hover:text-white hover:bg-white/[0.05]'
                  }`}
                >
                  <SquareDashedMousePointer className="w-3.5 h-3.5" />
                  <span>{ui.boxSelectBtn}</span>
                </button>

                <button
                  type="button"
                  onClick={() => onSetDrawToolMode(drawToolMode === 'circle' ? 'none' : 'circle')}
                  aria-pressed={drawToolMode === 'circle'}
                  aria-label={ui.circleSelectAria}
                  className={`flex items-center gap-1 h-7 px-2 rounded-lg border text-xs transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0 atlas-focus ${
                    drawToolMode === 'circle'
                      ? 'bg-sky-400/[0.16] border-sky-400/50 text-sky-100 font-medium'
                      : 'atlas-well text-slate-300 hover:text-white hover:bg-white/[0.05]'
                  }`}
                >
                  <CircleDot className="w-3.5 h-3.5" />
                  <span>{ui.circleSelectBtn}</span>
                </button>

                {selectedRegion && (
                  <button
                    type="button"
                    onClick={onClearRegion}
                    aria-label={ui.clearRegionAria}
                    className="flex items-center gap-0.5 h-7 px-2 rounded-lg atlas-well text-xs text-slate-400 hover:text-white hover:bg-white/[0.05] transition-colors cursor-pointer whitespace-nowrap shrink-0 atlas-focus"
                  >
                    <X className="w-3 h-3" />
                    <span>{ui.clearRegionBtn}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={onToggleOpen}
                  aria-label={ui.collapseSidebarAria}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.07] transition-colors cursor-pointer shrink-0 atlas-focus"
                >
                  <PanelRightClose className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* UPPER ZONE: Spatial Dossier & Synchronized Historical Ledger */}
            <section
              aria-label={ui.overviewSectionAria}
              className={`${
                chatExpanded ? 'flex-[0.38]' : 'flex-[1.08]'
              } min-h-0 flex flex-col border-b border-white/[0.08] transition-[flex] duration-200 ease-out`}
            >
              {/* Region Identity & Quantitative KPI Strip */}
              <div className="px-4 py-3 border-b border-white/[0.06] shrink-0">
                <div
                  className="font-display text-[15px] font-semibold text-white tracking-tight truncate"
                  data-testid="selected-region-title"
                >
                  {overview.regionTitleZh}
                </div>

                <div className="text-[11px] text-slate-400 font-mono tabular-nums truncate mt-0.5">
                  {overview.coordsSummary}
                </div>

                <div className="flex items-center gap-1.5 text-[11px] text-slate-400 mt-1 min-w-0">
                  <span className="font-mono tabular-nums text-[#E2C08D] shrink-0">
                    {overview.timeLabelZh}
                  </span>
                  <span className="text-slate-600 shrink-0" aria-hidden="true">
                    ·
                  </span>
                  <span className="truncate" data-testid="sidebar-active-layers">
                    {ui.layersPrefix}
                    {overview.activeLayerLabelsZh.join(' / ')}
                  </span>
                </div>

                {/* Hairline-Divided 4-Column Telemetry Metrics */}
                {!chatExpanded && (
                  <>
                    <div className="grid grid-cols-4 divide-x divide-white/[0.08] mt-3 pt-2.5 border-t border-white/[0.07]">
                      <div className="pr-2">
                        <div className="text-[10px] text-slate-400 truncate">
                          {ui.metricTerritories}
                        </div>
                        <div className="text-[13px] font-semibold font-mono tabular-nums text-white mt-0.5">
                          {overview.metrics.matchedTerritoryNames.length}
                          {ui.metricTerritoriesUnit && (
                            <span className="text-[10px] font-normal text-slate-500 ml-0.5">
                              {ui.metricTerritoriesUnit}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="px-2">
                        <div className="text-[10px] text-slate-400 truncate">
                          {ui.metricPeakPop}
                        </div>
                        <div className="text-[13px] font-semibold font-mono tabular-nums text-white mt-0.5">
                          {overview.metrics.peakDensityPerKm2 ?? '—'}
                          {overview.metrics.peakDensityPerKm2 !== null && (
                            <span className="text-[10px] font-normal text-slate-500 ml-0.5">
                              /km²
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="px-2">
                        <div className="text-[10px] text-slate-400 truncate">
                          {activeLayers.includes('night_lights') &&
                          !activeLayers.includes('transport_routes')
                            ? ui.metricPeakLight
                            : ui.metricVoyages}
                        </div>
                        <div className="text-[13px] font-semibold font-mono tabular-nums text-white mt-0.5">
                          {activeLayers.includes('night_lights') &&
                          !activeLayers.includes('transport_routes') ? (
                            overview.metrics.peakNightLightPct !== null ? (
                              <>
                                {overview.metrics.peakNightLightPct}
                                <span className="text-[10px] font-normal text-slate-500 ml-0.5">
                                  %
                                </span>
                              </>
                            ) : (
                              '—'
                            )
                          ) : overview.metrics.totalAnnualVoyages > 0 ? (
                            <>
                              {overview.metrics.totalAnnualVoyages}
                              <span className="text-[10px] font-normal text-slate-500 ml-0.5">
                                {ui.metricVoyagesUnit}
                              </span>
                            </>
                          ) : (
                            '—'
                          )}
                        </div>
                      </div>
                      <div className="pl-2">
                        <div className="text-[10px] text-slate-400 truncate">
                          {ui.metricCasualties}
                        </div>
                        <div className="text-[13px] font-semibold font-mono tabular-nums text-white mt-0.5">
                          {formatCompactCountByLang(overview.metrics.totalEstimatedDeaths, language)}
                        </div>
                      </div>
                    </div>

                    {/* Spatial Sovereignty Share Bar */}
                    {spatialDossier && spatialDossier.sovereigntyBreakdown.length > 0 && (
                      <div
                        className="mt-2.5 pt-2.5 border-t border-white/[0.06]"
                        data-testid="spatial-dossier-strip"
                      >
                        <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-white/[0.07]">
                          {spatialDossier.sovereigntyBreakdown.slice(0, 4).map((item) => (
                            <motion.div
                              key={item.polityId}
                              initial={false}
                              animate={{ width: `${Math.max(4, item.sharePct)}%` }}
                              transition={{ duration: 0.3, ease: DRAWER_EASE }}
                              style={{ backgroundColor: item.representativeColor }}
                              title={`${item.polityName} (${item.sharePct}%)`}
                            />
                          ))}
                        </div>
                        <div className="flex items-center justify-between gap-2 mt-1.5 text-[10px] text-slate-400 font-mono tabular-nums">
                          <span className="truncate text-slate-300">
                            {spatialDossier.sovereigntyBreakdown[0].polityName}{' '}
                            {spatialDossier.sovereigntyBreakdown[0].sharePct}%
                          </span>
                          {spatialDossier.sovereigntyBreakdown.length > 1 && (
                            <span className="shrink-0 text-slate-500">
                              +{spatialDossier.sovereigntyBreakdown.length - 1}
                            </span>
                          )}
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>

              {/* Scrollable Historical Events & Layer Records Ledger */}
              <div className="flex-1 min-h-0 flex flex-col">
                <div className="flex items-center justify-between px-4 py-1.5 bg-white/[0.02] border-b border-white/[0.06] shrink-0">
                  <span className="text-[11px] font-medium text-slate-300">
                    {ui.eventsTableHeading}
                  </span>
                  <span
                    className="text-[11px] font-mono tabular-nums text-slate-400"
                    data-testid="overview-event-count"
                  >
                    {ui.eventsCountLabel(overview.events.length)}
                  </span>
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto atlas-scroll px-4 divide-y divide-white/[0.06]">
                  {overview.events.length === 0 ? (
                    <div className="py-7 text-center text-xs text-slate-500 leading-relaxed">
                      {ui.emptyEventsHint}
                    </div>
                  ) : (
                    overview.events.map((ev) => (
                      <div
                        key={ev.id}
                        className="py-2.5 -mx-1.5 px-1.5 rounded-lg transition-colors duration-150 hover:bg-white/[0.03]"
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <div className="flex items-center gap-1.5 shrink-0 whitespace-nowrap">
                            <span className="font-mono tabular-nums text-sky-300">
                              {ev.yearLabel}
                            </span>
                            <span className="text-slate-600" aria-hidden="true">
                              ·
                            </span>
                            <span className="text-slate-400">{ev.categoryLabelZh}</span>
                          </div>
                          {ev.metricLabel && (
                            <span className="font-mono tabular-nums text-[#E2C08D] min-w-0 truncate text-right">
                              {ev.metricLabel}
                            </span>
                          )}
                        </div>
                        <div className="text-xs font-medium text-slate-100 mt-0.5 truncate">
                          {ev.titleZh}
                        </div>
                        <p className="text-[11px] text-slate-400 leading-relaxed line-clamp-2 mt-0.5">
                          {ev.summaryZh}
                        </p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </section>

            {/* LOWER ZONE: Streaming Historical AI Analyst */}
            <section
              aria-label={ui.chatSectionAria}
              className={`${
                chatExpanded ? 'flex-[1.62]' : 'flex-1'
              } min-h-0 flex flex-col transition-[flex] duration-200 ease-out`}
            >
              <div className="flex items-center justify-between gap-2 px-4 py-2 border-b border-white/[0.06] shrink-0">
                <div className="flex items-center gap-1.5 text-[11px] min-w-0">
                  <span className="font-display font-semibold text-slate-100 shrink-0">
                    {ui.chatHeading}
                  </span>
                  <span className="text-slate-600 shrink-0" aria-hidden="true">
                    ·
                  </span>
                  <span
                    className="text-slate-400 truncate"
                    data-testid="chat-context-indicator"
                  >
                    {overview.hasSelection ? ui.scopeRegionShort : ui.scopeGlobalShort} ·{' '}
                    {overlaidFocusLabel}
                  </span>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={onOpenAiConfig}
                    aria-label={ui.aiChannelAria}
                    data-testid="ai-config-trigger"
                    className={`flex items-center gap-1.5 h-6 px-2 rounded-md border text-[11px] font-mono transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0 atlas-focus ${
                      aiConfig.mode === 'custom'
                        ? 'bg-sky-400/[0.15] border-sky-400/45 text-sky-200'
                        : 'atlas-well text-slate-300 hover:text-white hover:border-sky-400/40'
                    }`}
                  >
                    <SlidersHorizontal className="w-3 h-3 text-sky-400 shrink-0" />
                    <span className="max-w-[116px] truncate" data-testid="ai-active-model-label">
                      {activeChannelBadgeLabel}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setChatExpanded((prev) => !prev)}
                    aria-label={expandChatAria}
                    title={expandChatAria}
                    className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-white/[0.07] transition-colors cursor-pointer shrink-0 atlas-focus"
                  >
                    {chatExpanded ? (
                      <Minimize2 className="w-3.5 h-3.5" />
                    ) : (
                      <Maximize2 className="w-3.5 h-3.5" />
                    )}
                  </button>

                  {messages.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setMessages([])}
                      aria-label={ui.clearChatAria}
                      className="p-1 rounded-md text-slate-400 hover:text-slate-100 hover:bg-white/[0.07] transition-colors cursor-pointer shrink-0 atlas-focus"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div
                role="log"
                aria-label={ui.chatLogAria}
                aria-live="polite"
                className="flex-1 min-h-0 overflow-y-auto atlas-scroll px-4 py-3 space-y-3"
              >
                {messages.length === 0 ? (
                  <div className="space-y-2.5">
                    <p className="text-xs text-slate-400 leading-relaxed">
                      {overview.hasSelection
                        ? ui.chatEmptyRegionHint(
                            overview.regionTitleZh,
                            overview.timeLabelZh,
                            overlaidFocusLabel,
                          )
                        : ui.chatEmptyGlobalHint(overview.timeLabelZh, overlaidFocusLabel)}
                    </p>
                    <div className="flex flex-col gap-1.5 pt-0.5">
                      {quickPrompts.map((prompt) => (
                        <button
                          key={prompt}
                          type="button"
                          onClick={() => void sendQuestion(prompt)}
                          className="group flex items-start justify-between gap-2.5 text-left px-3 py-2 rounded-xl atlas-well hover:border-sky-400/40 hover:bg-white/[0.03] text-xs text-slate-300 hover:text-white transition-all duration-150 cursor-pointer atlas-focus"
                        >
                          <span className="line-clamp-2 leading-[1.4]">{prompt}</span>
                          <ArrowUpRight className="w-3.5 h-3.5 mt-0.5 text-slate-500 group-hover:text-sky-400 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 shrink-0 transition-all duration-150" />
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  messages.map((msg) => (
                    <motion.div
                      key={msg.id}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.16, ease: DRAWER_EASE }}
                      className={`flex flex-col ${
                        msg.role === 'user' ? 'items-end' : 'items-start'
                      }`}
                    >
                      <div
                        data-testid={msg.role === 'model' ? 'chat-model-reply' : 'chat-user-msg'}
                        className={`max-w-[94%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                          msg.role === 'user'
                            ? 'bg-sky-400/[0.15] border border-sky-400/35 text-slate-100'
                            : msg.isError
                              ? 'bg-rose-950/45 border border-rose-500/35 text-rose-200'
                              : 'atlas-well text-slate-200'
                        }`}
                      >
                        {renderFormattedChatText(msg.text)}
                      </div>
                      {msg.role === 'model' && !msg.isError && msg.regionLabel && (
                        <span className="text-[10px] text-slate-500 mt-1 px-0.5 truncate max-w-full">
                          {ui.contextBadgePrefix}
                          {msg.regionLabel}
                        </span>
                      )}
                    </motion.div>
                  ))
                )}

                {isSending && (
                  <div className="flex items-center gap-2 text-xs text-slate-400 py-1 font-mono">
                    <span className="inline-block w-1.5 h-3.5 bg-sky-400/80 animate-pulse rounded-[1px]" />
                    <span>{ui.sendingHint}</span>
                  </div>
                )}
                <div ref={messageEndRef} />
              </div>

              {/* Fixed Bottom Command Input Bar */}
              <form
                onSubmit={handleSubmit}
                className="flex items-center gap-2 p-3 border-t border-white/[0.08] bg-[#060911]/95 shrink-0"
              >
                <input
                  type="text"
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  placeholder={
                    overview.hasSelection
                      ? ui.inputPlaceholderRegion(overlaidFocusLabel)
                      : ui.inputPlaceholderGlobal(overlaidFocusLabel)
                  }
                  aria-label={ui.chatInputAria}
                  data-testid="chat-question-input"
                  className="flex-1 min-w-0 h-8 px-3 rounded-lg atlas-well text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400/70 transition-colors"
                />
                <motion.button
                  type="submit"
                  whileTap={{ scale: 0.96 }}
                  disabled={isSending || !inputText.trim()}
                  aria-label={ui.sendAria}
                  data-testid="chat-submit-btn"
                  className="flex items-center gap-1.5 h-8 px-3.5 rounded-lg bg-sky-400 hover:bg-sky-300 disabled:opacity-40 disabled:pointer-events-none text-xs font-semibold text-slate-950 transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0 atlas-focus"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{ui.sendBtn}</span>
                </motion.button>
              </form>
            </section>
          </motion.aside>
        )}
      </AnimatePresence>
    </>
  );
};
