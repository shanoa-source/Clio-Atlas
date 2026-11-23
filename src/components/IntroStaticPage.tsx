import React from 'react';
import { ArrowUpRight, Globe, Mail } from 'lucide-react';
import { motion } from 'motion/react';
import { SUPPORTED_LANGUAGES } from '../i18n/translations';
import { AppLanguage } from '../types/history';

interface IntroStaticPageProps {
  language: AppLanguage;
  onChangeLanguage: (lang: AppLanguage) => void;
  onLaunchAtlas: () => void;
}

interface IntroLocalizedCopy {
  navOverview: string;
  navFeatures: string;
  navStack: string;
  navDeployment: string;
  navPrivacy: string;
  launchCta: string;
  heroMeta: string;
  projectName: string;
  slogan: string;
  overviewHeading: string;
  overviewParagraphs: string[];
  metrics: Array<{ value: string; unit: string; label: string }>;
  featuresHeading: string;
  featuresSub: string;
  features: Array<{ index: string; title: string; body: string }>;
  stackHeading: string;
  stackSub: string;
  stackRows: Array<{ category: string; items: string }>;
  deploymentHeading: string;
  deploymentTitle: string;
  deploymentBody: string;
  deploymentSpecs: Array<{ label: string; value: string }>;
  contactHeading: string;
  emailLabel: string;
  githubLabel: string;
  footerReturnCta: string;
}

const INTRO_COPY: Record<AppLanguage, IntroLocalizedCopy> = {
  zh: {
    navOverview: '项目简介',
    navFeatures: '核心能力',
    navStack: '系统架构',
    navDeployment: '边缘部署',
    navPrivacy: 'Privacy Policy',
    launchCta: '进入三维地图',
    heroMeta: 'Hosted on Cloudflare Pages & Workers · R2 Vector Tile CDN',
    projectName: 'Clio-Atlas · 全球历史时空地理平台',
    slogan: '基于双层 PMTiles 边缘切片与 60 FPS 双频时间引擎的多文明连续时空交互系统。',
    overviewHeading: '项目与架构概览',
    overviewParagraphs: [
      'Clio Atlas 是一套面向历史地理与数字人文的全栈交互时空 GIS 平台，在剥离现代国界与路网干扰的纯净三维地球/二维地图上，以 1 年精度同步呈现政权疆域、历史旗帜、人口密度、夜间光强、公海航道、原典物种、伤亡浩劫与太阳系深空轨道。',
      '系统采用「离线拓扑消缝切片 + 边缘按需流式读取 + GPU 状态驱动」架构：OpenStreetMap 真实政区经离线消缝压制为双层 PMTiles 归档（Z0–Z4 全球宏观包 + Z5–Z9 分纪元详图包），托管于 Cloudflare R2（tiles.clioatlas.org）并通过 HTTP 206 Range 按需拉取；前端由双频 TimelineStore 与 MapLibre GPU setFeatureState 驱动，时间轴高频滑动零组件重绘。',
    ],
    metrics: [
      { value: '1', unit: 'yr / tick', label: '单年精度连续时间轴（自动跳过公元 0 年）' },
      { value: 'Z0–Z9', unit: 'PMTiles', label: 'Cloudflare R2 双层时空矢量切片金字塔' },
      { value: '60', unit: 'FPS', label: '双频 TimelineStore + GPU 驱动，零整球重渲染' },
      { value: '3', unit: 'languages', label: '中 / 英 / 德三语界面与流式 Gemini 空间分析' },
    ],
    featuresHeading: '核心时空交互能力',
    featuresSub: '平台已上线的核心时空交互、定量图层与流式智能分析能力',
    features: [
      {
        index: '01.',
        title: '三维地球与二维地图纯净底图',
        body: '基于 MapLibre GL JS 球面与墨卡托双投影及净化版 CARTO Dark Matter 矢量底图，剥离现代国界、公路与现代城市名，仅保留高精度海岸线与水系。',
      },
      {
        index: '02.',
        title: 'R2 双层 PMTiles 与 OSM 政区消缝',
        body: '真实 OpenStreetMap 行政关系离线消融内部接缝，按 Z0–Z4 宏观包与 Z5–Z9 纪元包托管至 Cloudflare R2；支持上古无界聚落光晕及 flagId / flagSvg / flagAsset 历史旗帜。',
      },
      {
        index: '03.',
        title: '双频 60 FPS 时间轴引擎',
        body: 'React 19 useSyncExternalStore 解耦 60Hz 瞬态 liveYear（O(log K) 时间清单检索直驱 GPU 透明度）与节流 settledYear，支持 1 年缩放、区间截取与循环播放。',
      },
      {
        index: '04.',
        title: '多维定量专题图层叠加',
        body: '自由叠加人口密度、前工业夜间光强、经防穿陆校验的 Catmull-Rom 海运航线、跨文明原典物种（classicalSourceName）及 C² 平滑包络浩劫热区。',
      },
      {
        index: '05.',
        title: '太阳系黄道深空舞台',
        body: '开启「月球与深空」图层并向外缩放地球仪，平滑过渡至 Three.js 太阳系黄道面视图，实时解算行星轨道位置与天体近景。',
      },
      {
        index: '06.',
        title: '空间选区档案与 Gemini SSE 流式对话',
        body: '支持框选、画圈或点选辖区，经 /api/spatial-dossier 聚合主权面积占比，并通过 /api/chat SSE 流式调用默认 Gemini 4 Hydrogen 或自定义 API / 模型通道。',
      },
    ],
    stackHeading: '系统架构与技术栈',
    stackSub: '围绕 MapLibre GL JS、React 19、Tippecanoe/PMTiles 与 Cloudflare 边缘网络构建',
    stackRows: [
      {
        category: '前端与双频状态层',
        items: 'React 19 · Dual-Rate TimelineStore (useSyncExternalStore) · TypeScript · Vite · Tailwind CSS 4 · Motion',
      },
      {
        category: '时空渲染与矢量切片',
        items: 'MapLibre GL JS (3D Globe & GPU setFeatureState) · PMTiles v3 (pmtiles:// HTTP 206) · Tippecanoe · Three.js · OpenStreetMap',
      },
      {
        category: '边缘计算与 R2 存储',
        items: 'Cloudflare R2 (tiles.clioatlas.org) · Cloudflare Pages & Workers · Workers KV (ATLAS_DATA_KV · OSM_CACHE_KV)',
      },
      {
        category: '空间聚合与流式 AI',
        items: 'Google Gemini API (@google/genai · SSE /api/chat · /api/spatial-dossier · Default gemini-4-hydrogen + Custom Channel)',
      },
    ],
    deploymentHeading: '边缘部署架构',
    deploymentTitle: 'Hosted on Cloudflare Pages / Workers',
    deploymentBody:
      '前端静态资源托管于 Cloudflare Pages，双层 .pmtiles 矢量归档由 Cloudflare R2（https://tiles.clioatlas.org/）提供全球 HTTP 206 字节范围分发；/api/* 接口运行于 Cloudflare Pages Functions（Workers V8 隔离环境）并绑定 Workers KV 缓存。',
    deploymentSpecs: [
      { label: '应用与函数托管', value: 'Hosted on Cloudflare Pages / Workers' },
      { label: '矢量切片对象存储', value: 'Cloudflare R2 (https://tiles.clioatlas.org/)' },
      { label: '边缘键值缓存', value: 'Cloudflare Workers KV (ATLAS_DATA_KV · OSM_CACHE_KV)' },
      { label: '前端路由', value: '/ 三维时空地球仪 · /intro 项目概览与隐私政策' },
    ],
    contactHeading: '开发者与开源仓库',
    emailLabel: '开发者联系邮箱',
    githubLabel: '开发者 GitHub',
    footerReturnCta: '立即启动三维历史时空地图',
  },
  en: {
    navOverview: 'Overview',
    navFeatures: 'Features',
    navStack: 'Architecture',
    navDeployment: 'Deployment',
    navPrivacy: 'Privacy Policy',
    launchCta: 'Launch 3D Atlas',
    heroMeta: 'Hosted on Cloudflare Pages & Workers · R2 Vector Tile CDN',
    projectName: 'Clio-Atlas · Global Historical Spatio-Temporal GIS',
    slogan:
      'Multi-civilization spatio-temporal cartography powered by Two-Tier R2 PMTiles streaming and a 60 FPS Dual-Rate timeline engine.',
    overviewHeading: 'Overview & Architecture',
    overviewParagraphs: [
      'Clio Atlas is a full-stack historical GIS platform charting polity territories, extensible flags, population density, pre-industrial night lights, land-safe sea lanes, primary-source species, mortality catastrophes, and Solar System orbits across an anachronism-free 3D Globe and 2D Map at 1-year precision.',
      'Built on a Two-Tier PMTiles v3 pipeline, seam-dissolved OpenStreetMap geometries are compiled into a Z0–Z4 global macro archive and Z5–Z9 epoch detail archives served via HTTP 206 Byte-Range requests from Cloudflare R2 (tiles.clioatlas.org). On the client, a React 19 Dual-Rate TimelineStore drives MapLibre GPU setFeatureState transitions at 60 FPS without re-rendering the globe.',
    ],
    metrics: [
      { value: '1', unit: 'yr / tick', label: 'Single-year timeline resolution (skips astronomical Year 0)' },
      { value: 'Z0–Z9', unit: 'PMTiles', label: 'Two-Tier vector tile pyramid on Cloudflare R2' },
      { value: '60', unit: 'FPS', label: 'Dual-Rate TimelineStore + GPU setFeatureState scrubbing' },
      { value: '3', unit: 'languages', label: 'Native Chinese, English & German UI + SSE Gemini AI' },
    ],
    featuresHeading: 'Platform Capabilities',
    featuresSub: 'Core cartographic, quantitative thematic, and edge-streaming intelligence capabilities',
    features: [
      {
        index: '01.',
        title: 'Anachronism-Free 3D Globe & 2D Map',
        body: 'MapLibre GL JS 3D Globe and 2D Mercator views over sanitized CARTO Dark Matter vector tiles stripped of modern national borders, roads, and modern city labels.',
      },
      {
        index: '02.',
        title: 'Two-Tier R2 PMTiles & Dissolved OSM Polities',
        body: 'Canonical OpenStreetMap relations are seam-dissolved offline into Z0–Z4 macro and Z5–Z9 epoch archives on Cloudflare R2, supporting unbounded Bronze Age horizons and flagId / flagSvg / flagAsset banners.',
      },
      {
        index: '03.',
        title: 'Dual-Rate 60 FPS Chronometer',
        body: 'React 19 useSyncExternalStore decouples 60 Hz imperative liveYear GPU updates (O(log K) manifest lookup) from throttled settledYear UI panels, with 1-year zoom and interval loop playback.',
      },
      {
        index: '04.',
        title: 'Quantitative Thematic Overlays',
        body: 'Stack population density, pre-industrial night lights, coastline-verified Catmull-Rom maritime routes, classical-source species (classicalSourceName), and C² fade-envelope mortality heatmaps.',
      },
      {
        index: '05.',
        title: 'Three.js Solar System Ecliptic Stage',
        body: 'Zooming out with Moon & Deep Space active transitions smoothly from the terrestrial globe into 3D Keplerian planetary orbits and body inspection.',
      },
      {
        index: '06.',
        title: 'Spatial Dossier & Streaming Gemini AI',
        body: 'Box, circle, or territory selection computes sovereignty shares via /api/spatial-dossier and streams SSE responses via /api/chat using Gemini 4 Hydrogen or a custom API key, gateway, and model.',
      },
    ],
    stackHeading: 'Architecture & Stack',
    stackSub: 'Built around MapLibre GL JS, React 19, Tippecanoe/PMTiles, and Cloudflare Edge',
    stackRows: [
      {
        category: 'Frontend & Dual-Rate State',
        items: 'React 19 · Dual-Rate TimelineStore (useSyncExternalStore) · TypeScript · Vite · Tailwind CSS 4 · Motion',
      },
      {
        category: 'Spatial & Vector Tile Engine',
        items: 'MapLibre GL JS (3D Globe & GPU setFeatureState) · PMTiles v3 (pmtiles:// HTTP 206) · Tippecanoe · Three.js · OpenStreetMap',
      },
      {
        category: 'Edge Compute & R2 CDN',
        items: 'Cloudflare R2 (tiles.clioatlas.org) · Cloudflare Pages & Workers · Workers KV (ATLAS_DATA_KV · OSM_CACHE_KV)',
      },
      {
        category: 'Spatial Dossier & AI',
        items: 'Google Gemini API (@google/genai · SSE /api/chat · /api/spatial-dossier · Default gemini-4-hydrogen + Custom Channel)',
      },
    ],
    deploymentHeading: 'Edge Deployment',
    deploymentTitle: 'Hosted on Cloudflare Pages / Workers',
    deploymentBody:
      'Static assets run on Cloudflare Pages, Two-Tier .pmtiles archives stream via HTTP 206 Byte-Range requests from Cloudflare R2 (https://tiles.clioatlas.org/), and /api/* endpoints execute in Cloudflare Pages Functions (Workers V8 isolates) backed by Workers KV.',
    deploymentSpecs: [
      { label: 'Edge Compute', value: 'Hosted on Cloudflare Pages / Workers' },
      { label: 'Vector Tile CDN', value: 'Cloudflare R2 (https://tiles.clioatlas.org/)' },
      { label: 'KV State Bindings', value: 'Cloudflare Workers KV (ATLAS_DATA_KV · OSM_CACHE_KV)' },
      { label: 'Application Routes', value: '/ Interactive 3D Globe · /intro Overview & Privacy Policy' },
    ],
    contactHeading: 'Developer & Open Source',
    emailLabel: 'Developer Email',
    githubLabel: 'Developer GitHub',
    footerReturnCta: 'Open Interactive 3D Atlas',
  },
  de: {
    navOverview: 'Überblick',
    navFeatures: 'Funktionen',
    navStack: 'Architektur',
    navDeployment: 'Bereitstellung',
    navPrivacy: 'Privacy Policy',
    launchCta: '3D-Atlas starten',
    heroMeta: 'Hosted on Cloudflare Pages & Workers · R2 Vector Tile CDN',
    projectName: 'Clio-Atlas · Globale Historische Raum-Zeit-GIS-Plattform',
    slogan:
      'Kontinuierliche Raum-Zeit-Kartographie mit zweistufigem R2-PMTiles-Streaming und 60-FPS-Dual-Rate-Zeitachsen-Engine.',
    overviewHeading: 'Projekt- & Architekturüberblick',
    overviewParagraphs: [
      'Clio Atlas ist eine interaktive Full-Stack-GIS-Plattform, die Herrschaftsgebiete, historische Flaggen, Bevölkerungsdichte, vorindustrielle Lichtquellen, küstensichere Seerouten, quellenbasierte Arten, Katastrophen und Sonnensystem-Orbits mit einjähriger Präzision auf einem 3D-Globus und einer 2D-Karte vereint.',
      'Die Architektur kombiniert offline verschmolzene OpenStreetMap-Polygone in zweistufigen PMTiles-Archiven (Z0–Z4 Makro + Z5–Z9 Epochen-Detail) auf Cloudflare R2 (tiles.clioatlas.org, HTTP 206 Byte-Range) mit einem React 19 Dual-Rate TimelineStore und MapLibre GPU setFeatureState für flüssige 60 FPS ohne Globus-Neuzeichnen.',
    ],
    metrics: [
      { value: '1', unit: 'Jahr / Schritt', label: 'Einjährige Zeitauflösung (ohne astronomisches Jahr Null)' },
      { value: 'Z0–Z9', unit: 'PMTiles', label: 'Zweistufige Vektorkachel-Pyramide auf Cloudflare R2' },
      { value: '60', unit: 'FPS', label: 'Dual-Rate TimelineStore + GPU setFeatureState' },
      { value: '3', unit: 'Sprachen', label: 'Chinesisch, Englisch & Deutsch inkl. SSE-Gemini-KI' },
    ],
    featuresHeading: 'Kernfunktionen',
    featuresSub: 'Aktuelle Kartographie-, Themenebenen- und Streaming-KI-Funktionen',
    features: [
      {
        index: '01.',
        title: 'Anachronismusfreier 3D-Globus & 2D-Karte',
        body: 'MapLibre GL JS 3D-Globus und 2D-Mercator mit bereinigten CARTO Dark Matter Vektorkacheln ohne moderne Staatsgrenzen, Straßen oder heutige Städtenamen.',
      },
      {
        index: '02.',
        title: 'Zweistufige R2-PMTiles & OSM-Gebietsparzellen',
        body: 'Aufgelöste OpenStreetMap-Relationen als Z0–Z4-Makro- und Z5–Z9-Epochenarchive auf Cloudflare R2, inklusive unbegrenzter Bronzezeit-Horizonte sowie flagId / flagSvg / flagAsset.',
      },
      {
        index: '03.',
        title: 'Dual-Rate 60-FPS-Chronometer',
        body: 'React 19 useSyncExternalStore trennt 60-Hz-liveYear-GPU-Updates (O(log K) Manifest-Suche) von gedrosselten settledYear-UI-Updates samt 1-Jahres-Zoom und Intervallschleife.',
      },
      {
        index: '04.',
        title: 'Quantitative Themenebenen',
        body: 'Frei kombinierbare Ebenen für Bevölkerungsdichte, vorindustrielle Nachtbeleuchtung, Catmull-Rom-Seerouten, Originalquellen-Arten (classicalSourceName) und C²-Katastrophen-Wärmekarten.',
      },
      {
        index: '05.',
        title: 'Three.js Sonnensystem-Bühne',
        body: 'Nahtloser Übergang beim Herauszoomen vom Erdglobus in die dreidimensionale Ekliptikebene mit Echtzeit-Planetenbahnen.',
      },
      {
        index: '06.',
        title: 'Raumdossier & Gemini-SSE-Streaming',
        body: 'Gebietsauswahl berechnet Souveränitätsanteile über /api/spatial-dossier und streamt KI-Analysen per /api/chat (SSE) über Gemini 4 Hydrogen oder eigenen API-/Modellkanal.',
      },
    ],
    stackHeading: 'Systemarchitektur',
    stackSub: 'Aufgebaut auf MapLibre GL JS, React 19, Tippecanoe/PMTiles und Cloudflare Edge',
    stackRows: [
      {
        category: 'Frontend & Dual-Rate-State',
        items: 'React 19 · Dual-Rate TimelineStore (useSyncExternalStore) · TypeScript · Vite · Tailwind CSS 4 · Motion',
      },
      {
        category: '3D- & Vektorkachel-Engine',
        items: 'MapLibre GL JS (3D Globe & GPU setFeatureState) · PMTiles v3 (pmtiles:// HTTP 206) · Tippecanoe · Three.js · OpenStreetMap',
      },
      {
        category: 'Edge-Laufzeit & R2-CDN',
        items: 'Cloudflare R2 (tiles.clioatlas.org) · Cloudflare Pages & Workers · Workers KV (ATLAS_DATA_KV · OSM_CACHE_KV)',
      },
      {
        category: 'Raumdossier & KI-Streaming',
        items: 'Google Gemini API (@google/genai · SSE /api/chat · /api/spatial-dossier · Standard gemini-4-hydrogen + Eigener Kanal)',
      },
    ],
    deploymentHeading: 'Bereitstellung',
    deploymentTitle: 'Hosted on Cloudflare Pages / Workers',
    deploymentBody:
      'Statische Assets laufen auf Cloudflare Pages, zweistufige .pmtiles-Archive werden per HTTP 206 Byte-Range von Cloudflare R2 (https://tiles.clioatlas.org/) geladen und /api/*-Routen laufen in Cloudflare Pages Functions mit Workers KV.',
    deploymentSpecs: [
      { label: 'Hosting-Plattform', value: 'Hosted on Cloudflare Pages / Workers' },
      { label: 'Vektorkachel-CDN', value: 'Cloudflare R2 (https://tiles.clioatlas.org/)' },
      { label: 'Edge-KV-Bindungen', value: 'Cloudflare Workers KV (ATLAS_DATA_KV · OSM_CACHE_KV)' },
      { label: 'Anwendungsrouten', value: '/ Interaktiver 3D-Globus · /intro Übersicht & Privacy Policy' },
    ],
    contactHeading: 'Entwicklerkontakt & Open Source',
    emailLabel: 'Entwickler-E-Mail',
    githubLabel: 'Entwickler-GitHub',
    footerReturnCta: 'Interaktiven 3D-Atlas öffnen',
  },
};

const INTRO_EASE: [number, number, number, number] = [0.16, 1, 0.3, 1];

export const IntroStaticPage: React.FC<IntroStaticPageProps> = ({
  language,
  onChangeLanguage,
  onLaunchAtlas,
}) => {
  const t = INTRO_COPY[language];

  const handleLaunchClick = (e: React.MouseEvent<HTMLAnchorElement | HTMLButtonElement>) => {
    e.preventDefault();
    onLaunchAtlas();
  };

  return (
    <div
      data-testid="intro-static-page"
      data-lang={language}
      className="fixed inset-0 z-50 overflow-y-auto overscroll-contain bg-[#05070C] text-slate-100 select-text"
    >
      {/* Subtle Top Orbital Field Atmosphere */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 h-[520px] -z-10"
        style={{
          backgroundImage:
            'radial-gradient(ellipse 70% 55% at 50% -10%, rgba(56, 189, 248, 0.11) 0%, rgba(226, 192, 141, 0.04) 45%, rgba(5, 7, 12, 0) 78%), linear-gradient(rgba(226, 232, 240, 0.025) 1px, transparent 1px), linear-gradient(90deg, rgba(226, 232, 240, 0.025) 1px, transparent 1px)',
          backgroundSize: '100% 100%, 72px 72px, 72px 72px',
        }}
      />

      {/* Top Bar Contract: Single Row, 3 Zones (Wordmark | 5 Nav Links | 1 Primary CTA) */}
      <header className="sticky top-0 z-30 border-b border-white/[0.08] bg-[#05070C]/90 backdrop-blur-md">
        <div className="mx-auto max-w-[1140px] px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="/"
            onClick={handleLaunchClick}
            className="font-display text-base font-semibold tracking-tight text-white hover:text-sky-200 transition-colors whitespace-nowrap shrink-0"
          >
            Clio-Atlas
          </a>

          <nav
            aria-label="Intro sections"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-400"
          >
            <a
              href="#overview"
              className="hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              {t.navOverview}
            </a>
            <a
              href="#features"
              className="hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              {t.navFeatures}
            </a>
            <a
              href="#stack"
              className="hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              {t.navStack}
            </a>
            <a
              href="#deployment"
              className="hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              {t.navDeployment}
            </a>
            <a
              href="#privacy"
              className="hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              {t.navPrivacy}
            </a>
          </nav>

          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            onClick={handleLaunchClick}
            data-testid="intro-launch-atlas-btn"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-sky-400 hover:bg-sky-300 text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer atlas-focus"
          >
            <Globe className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{t.launchCta}</span>
          </motion.button>
        </div>
      </header>

      <main className="mx-auto max-w-[1140px] px-6 py-14 sm:py-20 space-y-24">
        {/* Hero & Overview */}
        <motion.section
          id="overview"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, ease: INTRO_EASE }}
          className="scroll-mt-24 space-y-10"
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="text-xs font-mono text-slate-400 tracking-wide">{t.heroMeta}</div>

            {/* Trilingual Switcher with Spring Layout Glide */}
            <div
              role="group"
              aria-label="Language selector"
              data-testid="intro-lang-switcher"
              className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#0A0F1A] border border-white/[0.09]"
            >
              {SUPPORTED_LANGUAGES.map((opt) => {
                const active = opt.code === language;
                return (
                  <button
                    key={opt.code}
                    type="button"
                    data-testid={`intro-lang-${opt.code}`}
                    aria-pressed={active}
                    onClick={() => onChangeLanguage(opt.code)}
                    className={`relative px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer atlas-focus ${
                      active ? 'text-white' : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="intro-lang-active-bg"
                        transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                        className="absolute inset-0 rounded-lg bg-sky-400/[0.16] ring-1 ring-inset ring-sky-400/40"
                        aria-hidden="true"
                      />
                    )}
                    <span className="relative z-10">{opt.nativeLabel}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-4 max-w-3xl">
            <h1
              className="font-display font-semibold tracking-tight text-white text-balance leading-[1.12]"
              style={{ fontSize: 'clamp(2.25rem, 4vw, 3.4rem)' }}
            >
              {t.projectName}
            </h1>
            <p className="text-lg sm:text-xl font-medium text-[#E2C08D] leading-relaxed text-balance">
              {t.slogan}
            </p>
          </div>

          <div className="pt-8 border-t border-white/[0.08] grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-4">
              <h2 className="font-display text-sm font-semibold text-slate-200 tracking-wide">
                {t.overviewHeading}
              </h2>
            </div>
            <div className="lg:col-span-8 space-y-4 text-[15px] text-slate-300 leading-7 max-w-[68ch]">
              {t.overviewParagraphs.map((para, idx) => (
                <p key={idx}>{para}</p>
              ))}
            </div>
          </div>

          {/* 4-Column Quantitative Capability Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 rounded-2xl border border-white/[0.09] bg-[#0A0F1A] divide-y sm:divide-y-0 sm:divide-x divide-white/[0.08] overflow-hidden">
            {t.metrics.map((m, idx) => (
              <div key={idx} className="p-6 space-y-2">
                <div className="flex items-baseline gap-1.5">
                  <span className="text-2xl font-semibold font-mono tabular-nums text-white">
                    {m.value}
                  </span>
                  <span className="text-xs font-mono text-sky-400">{m.unit}</span>
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">{m.label}</p>
              </div>
            ))}
          </div>
        </motion.section>

        {/* Features Grid */}
        <section id="features" className="scroll-mt-24 pt-12 border-t border-white/[0.08] space-y-8">
          <div className="space-y-2 max-w-2xl">
            <h2 className="font-display text-2xl font-semibold tracking-tight text-white">
              {t.featuresHeading}
            </h2>
            <p className="text-sm text-slate-400 leading-relaxed">{t.featuresSub}</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {t.features.map((feat) => (
              <article
                key={feat.index}
                className="p-6 rounded-2xl bg-[#0A0F1A] border border-white/[0.08] hover:border-white/[0.16] transition-colors duration-200 space-y-2.5"
              >
                <div className="flex items-baseline gap-2.5">
                  <span className="text-xs font-mono tabular-nums text-[#E2C08D] font-semibold shrink-0">
                    {feat.index}
                  </span>
                  <h3 className="font-display text-base font-semibold text-white leading-snug">
                    {feat.title}
                  </h3>
                </div>
                <p className="text-sm text-slate-300/90 leading-relaxed">{feat.body}</p>
              </article>
            ))}
          </div>
        </section>

        {/* Architecture & Stack + Deployment */}
        <section id="stack" className="scroll-mt-24 pt-12 border-t border-white/[0.08] space-y-12">
          <div className="space-y-6">
            <div className="space-y-2 max-w-2xl">
              <h2 className="font-display text-2xl font-semibold tracking-tight text-white">
                {t.stackHeading}
              </h2>
              <p className="text-sm text-slate-400 leading-relaxed">{t.stackSub}</p>
            </div>

            <div className="rounded-2xl border border-white/[0.09] bg-[#0A0F1A] divide-y divide-white/[0.08] overflow-hidden">
              {t.stackRows.map((row) => (
                <div
                  key={row.category}
                  className="p-5 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-2 md:gap-6 items-baseline"
                >
                  <div className="md:col-span-4 text-sm font-semibold text-slate-100">
                    {row.category}
                  </div>
                  <div className="md:col-span-8 text-xs sm:text-sm text-slate-300 font-mono leading-relaxed">
                    {row.items}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div
            id="deployment"
            className="scroll-mt-24 grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch"
          >
            <div className="lg:col-span-7 p-6 rounded-2xl bg-[#0A0F1A] border border-white/[0.09] flex flex-col justify-between space-y-6">
              <div className="space-y-2.5">
                <div className="text-xs font-mono text-sky-400">{t.deploymentHeading}</div>
                <h3 className="font-display text-xl font-semibold text-white tracking-tight">
                  {t.deploymentTitle}
                </h3>
                <p className="text-sm text-slate-300 leading-relaxed">{t.deploymentBody}</p>
              </div>

              <dl className="pt-4 border-t border-white/[0.08] space-y-3 text-xs">
                {t.deploymentSpecs.map((spec) => (
                  <div
                    key={spec.label}
                    className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1"
                  >
                    <dt className="text-slate-400">{spec.label}</dt>
                    <dd className="font-mono text-slate-200">{spec.value}</dd>
                  </div>
                ))}
              </dl>
            </div>

            <div className="lg:col-span-5 p-6 rounded-2xl bg-[#0A0F1A] border border-white/[0.09] flex flex-col justify-between space-y-6">
              <div className="space-y-5">
                <h3 className="font-display text-lg font-semibold text-white">
                  {t.contactHeading}
                </h3>

                <div className="space-y-4 text-sm">
                  <div className="space-y-1">
                    <div className="text-xs text-slate-400">{t.emailLabel}</div>
                    <a
                      href="mailto:devteamcontact@clioatlas.org"
                      data-testid="intro-dev-email"
                      className="inline-flex items-center gap-2 font-mono text-sky-300 hover:text-sky-200 hover:underline underline-offset-4 transition-colors"
                    >
                      <Mail className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>devteamcontact@clioatlas.org</span>
                    </a>
                  </div>

                  <div className="space-y-1 pt-3 border-t border-white/[0.07]">
                    <div className="text-xs text-slate-400">{t.githubLabel}</div>
                    <a
                      href="https://github.com/shanoa-source"
                      target="_blank"
                      rel="noopener noreferrer"
                      data-testid="intro-dev-github"
                      className="inline-flex items-center gap-1.5 font-mono text-sky-300 hover:text-sky-200 hover:underline underline-offset-4 transition-colors"
                    >
                      <span>https://github.com/shanoa-source</span>
                      <ArrowUpRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    </a>
                  </div>
                </div>
              </div>

              <motion.button
                type="button"
                whileTap={{ scale: 0.98 }}
                onClick={handleLaunchClick}
                className="w-full py-2.5 px-4 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer atlas-focus"
              >
                {t.footerReturnCta}
              </motion.button>
            </div>
          </div>
        </section>

        {/* Privacy Policy — Strictly English */}
        <section
          id="privacy"
          lang="en"
          data-testid="intro-privacy-policy"
          className="scroll-mt-24 pt-12 border-t border-white/[0.08] space-y-5"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-display text-xl font-semibold tracking-tight text-white">
              Privacy Policy
            </h2>
            <span className="text-xs font-mono text-slate-400">
              Effective Date: November 2026 · English Version Only
            </span>
          </div>

          <div className="p-6 rounded-2xl bg-[#0A0F1A] border border-white/[0.09] space-y-4 text-sm text-slate-300 leading-relaxed">
            <p>
              <strong className="text-slate-100">1. Data Minimization &amp; No Tracking:</strong>{' '}
              Clio Atlas does not require user registration and does not use advertising trackers,
              behavioral profiling pixels, or third-party analytics cookies.
            </p>
            <p>
              <strong className="text-slate-100">
                2. Local Browser Storage &amp; Custom API Credentials:
              </strong>{' '}
              Interface preferences (such as selected language) and optional user-supplied Gemini
              API credentials (custom API key, custom base URL, and selected model identifier) are
              stored exclusively in your browser&apos;s local storage (<code>localStorage</code>).
              When you submit an AI analysis query using a custom channel, your credentials are
              forwarded over HTTPS solely to execute that single request and are never logged,
              cached, or persisted in Cloudflare Workers KV or server storage.
            </p>
            <p>
              <strong className="text-slate-100">
                3. Cartographic &amp; AI Service Requests:
              </strong>{' '}
              Basemap vector tiles are fetched from CARTO, historical <code>.pmtiles</code> vector
              archives stream via HTTP Byte-Range requests from Cloudflare R2 (
              <code>tiles.clioatlas.org</code>), administrative boundary geometries resolve from
              OpenStreetMap / Edge cache, and AI chat prompts containing spatial context are
              processed via the Google Gemini API.
            </p>
            <p>
              <strong className="text-slate-100">4. Contact:</strong> For privacy inquiries or data
              requests, please contact the development team at{' '}
              <a
                href="mailto:devteamcontact@clioatlas.org"
                className="font-mono text-sky-300 hover:text-sky-200 underline underline-offset-4"
              >
                devteamcontact@clioatlas.org
              </a>
              .
            </p>
          </div>
        </section>
      </main>

      <footer className="border-t border-white/[0.08] py-8 px-6 text-xs text-slate-500">
        <div className="mx-auto max-w-[1140px] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="font-display text-slate-400">
            Clio-Atlas · Hosted on Cloudflare Pages / Workers
          </div>
          <div className="flex flex-wrap items-center gap-4 font-mono">
            <a
              href="mailto:devteamcontact@clioatlas.org"
              className="hover:text-slate-300 transition-colors"
            >
              devteamcontact@clioatlas.org
            </a>
            <span aria-hidden="true">·</span>
            <a
              href="https://github.com/shanoa-source"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-slate-300 transition-colors"
            >
              github.com/shanoa-source
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
};
