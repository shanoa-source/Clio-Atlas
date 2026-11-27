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
    heroMeta: 'Hosted on Cloudflare Pages & Workers · R2 PMTiles + D1 Spatial SQL',
    projectName: 'Clio-Atlas · 全球历史时空地理平台',
    slogan: '基于双层 R2 PMTiles 切片、纪元分片懒加载、Cloudflare D1 索引与 60 FPS 双频引擎的多文明时空系统。',
    overviewHeading: '项目与架构概览',
    overviewParagraphs: [
      'Clio Atlas 是一套面向历史地理与数字人文的全栈交互时空 GIS 平台，在剥离现代国界与路网干扰的纯净三维地球/二维地图上，以 1 年精度同步呈现政权疆域、历史旗帜、人口密度、夜间光强、公海航道、原典物种、伤亡浩劫与太阳系深空轨道。',
      '系统采用「离线拓扑消缝切片 + 业务属性纪元分片懒加载 + Cloudflare D1 边缘 SQL 索引 + GPU 状态驱动」架构：OSM 真实政区经 SHA-256 锁定仓与离线消缝压制为双层 PMTiles（Z0–Z4 宏观包 + 可配置/500 年自动分桶 Z5–Z9 纪元包）并托管于 Cloudflare R2；业务属性按纪元打包为 < 10 KB 的 index.json 与 epochs/*.json，前端主包零嵌入历史数据集；热更与空间检索由 Cloudflare D1 复合时间/空间索引与原子行级 Upsert 承载。',
    ],
    metrics: [
      { value: '1', unit: 'yr / tick', label: '单年精度连续时间轴（自动跳过公元 0 年）' },
      { value: '< 10 KB', unit: 'Shard Index', label: '纪元分片懒加载 + R2 双层 Z0–Z9 PMTiles 切片' },
      { value: '60', unit: 'FPS', label: '双频 TimelineStore + GPU 驱动，增量热更零退化' },
      { value: 'D1 SQL', unit: 'Edge Index', label: 'Cloudflare D1 时间+空间复合索引与三语 Gemini SSE' },
    ],
    featuresHeading: '核心时空交互能力',
    featuresSub: '平台已上线的核心时空交互、定量图层、边缘 SQL 索引与流式智能分析能力',
    features: [
      {
        index: '01.',
        title: '三维地球与二维地图纯净底图',
        body: '基于 MapLibre GL JS 球面与墨卡托双投影及净化版 CARTO Dark Matter 矢量底图，剥离现代国界、公路与现代城市名，仅保留高精度海岸线与水系。',
      },
      {
        index: '02.',
        title: 'R2 双层 PMTiles、OSM 锁仓与增量热更',
        body: '构建期统一合流专题库与热更包，支持 data/epochs.json 与 500 年自动分桶；运行期热更仅对增量要素走轻量 Overlay 叠加不降级底座，并配 SHA-256 OSM 锁仓与时空冲突护栏。',
      },
      {
        index: '03.',
        title: '纪元分片懒加载与 60 FPS 双频引擎',
        body: 'data:pack 编译 < 10 KB 全局索引与分纪元 JSON，前端主包零数据集体积增长；启动仅拉取当前纪元并预取邻近分片，双频 TimelineStore 保持 60Hz GPU 平滑渲染。',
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
        title: 'Cloudflare D1 空间档案与 Gemini SSE 对话',
        body: '框选、画圈或点选辖区直连 D1 时间+bbox 复合索引计算主权占比（/api/spatial-dossier）与结构化导出，并经 /api/chat 流式调用默认 Gemini 4 Hydrogen 或自定义模型通道。',
      },
    ],
    stackHeading: '系统架构与技术栈',
    stackSub: '围绕 MapLibre GL JS、React 19、PMTiles / 纪元分片与 Cloudflare 边缘栈构建',
    stackRows: [
      {
        category: '前端与双频状态层',
        items: 'React 19 · Dual-Rate TimelineStore · Lazy Epoch Data Shards (index.json + epochs/*.json) · TypeScript · Vite · Tailwind CSS 4',
      },
      {
        category: '时空渲染与矢量切片',
        items: 'MapLibre GL JS (3D Globe & GPU setFeatureState) · PMTiles v3 (HTTP 206 + Incremental Overlay) · Tippecanoe · Three.js · OSM Lock Store',
      },
      {
        category: '边缘计算与结构化存储',
        items: 'Cloudflare Pages & Workers · Cloudflare D1 (ATLAS_DB, Time+BBox SQL Indexes) · Cloudflare R2 (tiles.clioatlas.org) · Workers KV (OSM_CACHE_KV)',
      },
      {
        category: '空间聚合与流式 AI',
        items: 'Google Gemini API (@google/genai · SSE /api/chat · /api/spatial-dossier · Default gemini-4-hydrogen + Custom Channel)',
      },
    ],
    deploymentHeading: '边缘部署架构',
    deploymentTitle: 'Hosted on Cloudflare Pages / Workers',
    deploymentBody:
      '前端静态资源与纪元属性分片托管于 Cloudflare Pages / R2，双层 .pmtiles 矢量归档由 Cloudflare R2（https://tiles.clioatlas.org/）提供 HTTP 206 字节范围分发；/api/* 接口运行于 Cloudflare Pages Functions，绑定 Cloudflare D1（ATLAS_DB）承载索引查询与事务行级 Upsert，并辅以 OSM_CACHE_KV 缓存几何。',
    deploymentSpecs: [
      { label: '应用与函数托管', value: 'Hosted on Cloudflare Pages / Workers' },
      { label: '切片与分片 CDN', value: 'Cloudflare R2 (https://tiles.clioatlas.org/) + /data/index.json' },
      { label: '边缘数据库与缓存', value: 'Cloudflare D1 (ATLAS_DB) · Workers KV (OSM_CACHE_KV)' },
      { label: '前端路由', value: '/ 官方主页 · /app & /atlas 三维地球 · /privacy & /terms' },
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
    heroMeta: 'Hosted on Cloudflare Pages & Workers · R2 PMTiles + D1 Spatial SQL',
    projectName: 'Clio-Atlas · Global Historical Spatio-Temporal GIS',
    slogan:
      'Multi-civilization spatio-temporal cartography powered by Two-Tier R2 PMTiles, epoch-sharded lazy data, Cloudflare D1 indexing, and a 60 FPS Dual-Rate engine.',
    overviewHeading: 'Overview & Architecture',
    overviewParagraphs: [
      'Clio Atlas is a full-stack historical GIS platform charting polity territories, extensible flags, population density, pre-industrial night lights, land-safe sea lanes, primary-source species, mortality catastrophes, and Solar System orbits across an anachronism-free 3D Globe and 2D Map at 1-year precision.',
      'Built on a unified Two-Tier PMTiles v3 and epoch-sharded data pipeline, SHA-256 locked OpenStreetMap geometries compile into Z0–Z4 macro and configurable/500-year auto-bucketed Z5–Z9 epoch archives on Cloudflare R2 (tiles.clioatlas.org), while business attributes stream lazily via < 10 KB index.json + content-hashed epochs/*.json shards (zero dataset JSON in the main JS bundle). Edge queries and hot-reload upserts run on Cloudflare D1 (Edge SQLite) composite temporal & bounding-box indexes.',
    ],
    metrics: [
      { value: '1', unit: 'yr / tick', label: 'Single-year timeline resolution (skips astronomical Year 0)' },
      { value: '< 10 KB', unit: 'Shard Index', label: 'Epoch-sharded lazy data + Two-Tier Z0–Z9 PMTiles on R2' },
      { value: '60', unit: 'FPS', label: 'Dual-Rate GPU scrubbing & non-degrading incremental overlay' },
      { value: 'D1 SQL', unit: 'Edge Index', label: 'Composite time + bbox SQLite queries & 3-language Gemini SSE' },
    ],
    featuresHeading: 'Platform Capabilities',
    featuresSub: 'Core cartographic, lazy-sharded data, edge SQL, and streaming intelligence capabilities',
    features: [
      {
        index: '01.',
        title: 'Anachronism-Free 3D Globe & 2D Map',
        body: 'MapLibre GL JS 3D Globe and 2D Mercator views over sanitized CARTO Dark Matter vector tiles stripped of modern national borders, roads, and modern city labels.',
      },
      {
        index: '02.',
        title: 'Two-Tier R2 PMTiles, OSM Lock Store & Incremental Overlay',
        body: 'Unified builds merge topic datasets and runtime imports across configurable/500-year auto-bucketed epochs, backed by SHA-256 locked OSM archives, multi-civilization conflict guardrails, and non-degrading hot-reload overlays.',
      },
      {
        index: '03.',
        title: 'Epoch-Sharded Lazy Data & Dual-Rate 60 FPS Chronometer',
        body: 'data:pack decouples browser bundle size from dataset scale via < 10 KB index.json + adjacent epoch prefetching, paired with a React 19 useSyncExternalStore chronometer driving 60 Hz GPU setFeatureState updates.',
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
        title: 'Cloudflare D1 Spatial Dossier & Streaming Gemini AI',
        body: 'Box, circle, or territory selection executes composite temporal + bbox SQL queries on Cloudflare D1 for /api/spatial-dossier and /api/data/export, streaming SSE responses via /api/chat with Gemini 4 Hydrogen or a custom channel.',
      },
    ],
    stackHeading: 'Architecture & Stack',
    stackSub: 'Built around MapLibre GL JS, React 19, PMTiles/Epoch Shards, and Cloudflare Edge',
    stackRows: [
      {
        category: 'Frontend & Dual-Rate State',
        items: 'React 19 · Dual-Rate TimelineStore · Lazy Epoch Shards (index.json + epochs/*.json) · TypeScript · Vite · Tailwind CSS 4',
      },
      {
        category: 'Spatial & Vector Tile Engine',
        items: 'MapLibre GL JS (3D Globe & GPU setFeatureState) · PMTiles v3 (HTTP 206 + Incremental Overlay) · Tippecanoe · Three.js · OSM Lock Store',
      },
      {
        category: 'Edge Compute, D1 & R2 CDN',
        items: 'Cloudflare Pages & Workers · Cloudflare D1 (ATLAS_DB, Time+BBox Indexes) · Cloudflare R2 (tiles.clioatlas.org) · Workers KV (OSM_CACHE_KV)',
      },
      {
        category: 'Spatial Dossier & AI',
        items: 'Google Gemini API (@google/genai · SSE /api/chat · /api/spatial-dossier · Default gemini-4-hydrogen + Custom Channel)',
      },
    ],
    deploymentHeading: 'Edge Deployment',
    deploymentTitle: 'Hosted on Cloudflare Pages / Workers',
    deploymentBody:
      'Static assets and epoch-sharded JSON payloads deploy to Cloudflare Pages / R2, Two-Tier .pmtiles archives stream via HTTP 206 Byte-Range requests from Cloudflare R2 (https://tiles.clioatlas.org/), and /api/* endpoints execute in Cloudflare Pages Functions backed by Cloudflare D1 (ATLAS_DB) for indexed SQL queries and atomic row-level upserts.',
    deploymentSpecs: [
      { label: 'Edge Compute', value: 'Hosted on Cloudflare Pages / Workers' },
      { label: 'Tiles & Data Shards CDN', value: 'Cloudflare R2 (https://tiles.clioatlas.org/) + /data/index.json' },
      { label: 'Edge SQL & KV Bindings', value: 'Cloudflare D1 (ATLAS_DB) · Workers KV (OSM_CACHE_KV)' },
      { label: 'Application Routes', value: '/ Official Home · /app & /atlas 3D Globe · /privacy & /terms' },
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
    heroMeta: 'Hosted on Cloudflare Pages & Workers · R2 PMTiles + D1 Spatial SQL',
    projectName: 'Clio-Atlas · Globale Historische Raum-Zeit-GIS-Plattform',
    slogan:
      'Kontinuierliche Raum-Zeit-Kartographie mit zweistufigem R2-PMTiles-Streaming, Epochen-Sharding, Cloudflare D1 und 60-FPS-Dual-Rate-Engine.',
    overviewHeading: 'Projekt- & Architekturüberblick',
    overviewParagraphs: [
      'Clio Atlas ist eine interaktive Full-Stack-GIS-Plattform, die Herrschaftsgebiete, historische Flaggen, Bevölkerungsdichte, vorindustrielle Lichtquellen, küstensichere Seerouten, quellenbasierte Arten, Katastrophen und Sonnensystem-Orbits mit einjähriger Präzision auf einem 3D-Globus und einer 2D-Karte vereint.',
      'Die Architektur verbindet SHA-256-verifizierte OpenStreetMap-Polygone in zweistufigen PMTiles-Archiven (Z0–Z4 Makro + konfigurierbare/500-Jahres-Epochen Z5–Z9 auf Cloudflare R2) mit lazy-geladenen Epochen-Shards (< 10 KB index.json + epochs/*.json ohne Datensatz-JSON im JS-Bundle) sowie Cloudflare D1 (Edge SQLite) für indizierte Raum-Zeit-Abfragen und atomare Zeilen-Upserts.',
    ],
    metrics: [
      { value: '1', unit: 'Jahr / Schritt', label: 'Einjährige Zeitauflösung (ohne astronomisches Jahr Null)' },
      { value: '< 10 KB', unit: 'Shard-Index', label: 'Epochen-Sharding + zweistufige Z0–Z9-PMTiles auf R2' },
      { value: '60', unit: 'FPS', label: 'Dual-Rate-GPU-Scrubbing & inkrementelles Hot-Reload-Overlay' },
      { value: 'D1 SQL', unit: 'Edge-Index', label: 'Cloudflare-D1-Zeit-/BBox-Indizes & 3-sprachige Gemini-SSE-KI' },
    ],
    featuresHeading: 'Kernfunktionen',
    featuresSub: 'Aktuelle Kartographie-, Sharding-, Edge-SQL- und Streaming-KI-Funktionen',
    features: [
      {
        index: '01.',
        title: 'Anachronismusfreier 3D-Globus & 2D-Karte',
        body: 'MapLibre GL JS 3D-Globus und 2D-Mercator mit bereinigten CARTO Dark Matter Vektorkacheln ohne moderne Staatsgrenzen, Straßen oder heutige Städtenamen.',
      },
      {
        index: '02.',
        title: 'R2-PMTiles, OSM-Lockfile & Inkrementelles Overlay',
        body: 'Einheitliche Build-Pipeline mit data/epochs.json, 500-Jahres-Bucketing, SHA-256-OSM-Archiv und Raum-Zeit-Konfliktprüfung; Hot-Reloads überlagern nur neue Parzellen ohne PMTiles-Degradierung.',
      },
      {
        index: '03.',
        title: 'Epochen-Sharding & Dual-Rate 60-FPS-Chronometer',
        body: 'data:pack entkoppelt die JS-Bundle-Größe dauerhaft vom Datenvolumen (< 10 KB index.json + Nachbar-Prefetch), kombiniert mit 60-Hz-GPU-Updates via React 19 useSyncExternalStore.',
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
        title: 'Cloudflare-D1-Raumdossier & Gemini-SSE-Streaming',
        body: 'Gebietsauswahl nutzt zusammengesetzte Zeit- und BBox-Indizes in Cloudflare D1 für /api/spatial-dossier und /api/data/export sowie SSE-Streaming via /api/chat.',
      },
    ],
    stackHeading: 'Systemarchitektur',
    stackSub: 'Aufgebaut auf MapLibre GL JS, React 19, PMTiles/Epochen-Shards und Cloudflare Edge',
    stackRows: [
      {
        category: 'Frontend & Dual-Rate-State',
        items: 'React 19 · Dual-Rate TimelineStore · Lazy Epoch Shards (index.json + epochs/*.json) · TypeScript · Vite · Tailwind CSS 4',
      },
      {
        category: '3D- & Vektorkachel-Engine',
        items: 'MapLibre GL JS (3D Globe & GPU setFeatureState) · PMTiles v3 (HTTP 206 + Incremental Overlay) · Tippecanoe · Three.js · OSM Lock Store',
      },
      {
        category: 'Edge-Laufzeit, D1 & R2-CDN',
        items: 'Cloudflare Pages & Workers · Cloudflare D1 (ATLAS_DB, Zeit-+BBox-Indizes) · Cloudflare R2 (tiles.clioatlas.org) · Workers KV (OSM_CACHE_KV)',
      },
      {
        category: 'Raumdossier & KI-Streaming',
        items: 'Google Gemini API (@google/genai · SSE /api/chat · /api/spatial-dossier · Standard gemini-4-hydrogen + Eigener Kanal)',
      },
    ],
    deploymentHeading: 'Bereitstellung',
    deploymentTitle: 'Hosted on Cloudflare Pages / Workers',
    deploymentBody:
      'Statische Assets und Epochen-JSON-Shards laufen auf Cloudflare Pages / R2, zweistufige .pmtiles-Archive werden per HTTP 206 Byte-Range von Cloudflare R2 (https://tiles.clioatlas.org/) geladen und /api/*-Routen laufen in Cloudflare Pages Functions mit Cloudflare D1 (ATLAS_DB) und OSM_CACHE_KV.',
    deploymentSpecs: [
      { label: 'Hosting-Plattform', value: 'Hosted on Cloudflare Pages / Workers' },
      { label: 'Kachel- & Daten-CDN', value: 'Cloudflare R2 (https://tiles.clioatlas.org/) + /data/index.json' },
      { label: 'Edge-SQL & KV-Bindungen', value: 'Cloudflare D1 (ATLAS_DB) · Workers KV (OSM_CACHE_KV)' },
      { label: 'Anwendungsrouten', value: '/ Startseite · /app & /atlas 3D-Globus · /privacy & /terms' },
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
              cached, or persisted in Cloudflare D1, Cloudflare Workers KV, or server storage.
            </p>
            <p>
              <strong className="text-slate-100">
                3. Cartographic &amp; AI Service Requests:
              </strong>{' '}
              Basemap vector tiles are fetched from CARTO, historical <code>.pmtiles</code> vector
              archives and epoch-sharded business JSON files stream from Cloudflare R2 / Pages (
              <code>tiles.clioatlas.org</code>), administrative boundary geometries resolve from
              OpenStreetMap / Edge cache, indexed spatial queries run on Cloudflare D1 (
              <code>ATLAS_DB</code>), and AI chat prompts containing spatial context are processed
              via the Google Gemini API.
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
