# Clio Atlas · Global Historical Spatio-Temporal GIS

> **Multi-civilization spatio-temporal cartography powered by Two-Tier R2 PMTiles streaming and a 60 FPS Dual-Rate timeline engine.**  
> **基于双层 PMTiles 边缘切片与 60 FPS 双频时间引擎的多文明连续时空交互系统。**  
> **Kontinuierliche Raum-Zeit-Kartographie mit zweistufigem R2-PMTiles-Streaming und 60-FPS-Dual-Rate-Zeitachsen-Engine.**

[English](#english) · [简体中文](#简体中文) · [Deutsch](#deutsch) · [Privacy Policy](#privacy-policy)

---

## English

### Overview

**Clio Atlas** is a full-stack interactive historical GIS platform (`/` for the 3D Atlas, `/intro` for the project overview & privacy policy). It unifies multi-civilization historical datasets onto a single-year precision global timeline over an anachronism-free 3D Globe and 2D Map.

### Features

- **3D Globe & 2D World Map**: MapLibre GL JS 3D Globe & Mercator projection over sanitized CARTO Dark Matter vector tiles (modern borders, roads, and modern city labels stripped).
- **Two-Tier PMTiles & Dissolved OSM Polities**: Seam-dissolved OpenStreetMap administrative relations compiled into `Z0–Z4` macro and `Z5–Z9` epoch `.pmtiles` archives, supporting unbounded Bronze Age horizons and extensible flags (`flagId`, `flagSvg`, `flagAsset`).
- **Dual-Rate 60 FPS Chronometer**: Single-year timeline zoom (skipping astronomical Year 0) and interval loop playback with zero React globe re-renders during scrubbing.
- **Quantitative Thematic Overlays**: Composable population density, pre-industrial night lights, coastline-safe Catmull-Rom sea lanes, classical-source species (`classicalSourceName`), and $C^2$ fade-envelope mortality heatmaps.
- **Solar System Ecliptic Stage**: Seamless zoom-out transition into a Three.js 3D Solar System orbital plane.
- **Spatial Dossier & Streaming Gemini AI**: Box, circle, or parcel selection computes sovereignty shares (`/api/spatial-dossier`) and streams Server-Sent Events (`/api/chat`) via default `gemini-4-hydrogen` or a custom Gemini API key / gateway / model, localized in **Chinese (`zh`)**, **English (`en`)**, and **German (`de`)**.

### System Architecture

1. **Offline Tile Pipeline (`npm run tiles:build`)**: Compiles seam-dissolved OSM geometries via Tippecanoe / native MVT into Two-Tier PMTiles v3 archives (`atlas_macro_z0_z4.pmtiles` + `atlas_detail_*_z5_z9.pmtiles`) and emits `temporal_manifest.json` pointing to `TILES_CDN_BASE_URL` (default `https://tiles.clioatlas.org`).
2. **Cloudflare R2 HTTP 206 Streaming**: Client `pmtiles://` protocol fetches byte-range directory slices on demand from **Cloudflare R2 (`https://tiles.clioatlas.org/`)**, transparently falling back to local `/tiles/*` in offline dev.
3. **Dual-Rate Client Rendering**: `DualRateTimelineStore` (`useSyncExternalStore`) separates 60 Hz imperative `liveYear` GPU `setFeatureState` transitions ($O(\log K)$ manifest interval lookup) from throttled `settledYear` React sidebar/HUD updates.
4. **Edge Spatial & AI Pipeline**: Stateless Cloudflare Workers endpoints compute spatial dossiers (`/api/spatial-dossier`) and stream Gemini responses (`/api/chat` SSE).

### Tech Stack & Deployment

**Hosted on Cloudflare Pages / Workers.**

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS 4, Motion
- **Spatial Engine**: MapLibre GL JS, `pmtiles` v3, Tippecanoe, Three.js, D3-Geo, TopoJSON, OpenStreetMap
- **Edge & Storage**: Cloudflare Pages, Cloudflare Pages Functions (Workers), **Cloudflare R2 (`https://tiles.clioatlas.org/`)**, Cloudflare Workers KV (`ATLAS_DATA_KV`, `OSM_CACHE_KV`)
- **AI**: Google Gemini API (`@google/genai`, default `gemini-4-hydrogen` + Custom Channel)

```bash
npm install
# Validate, preview diff & upsert JSON into data/imports/atlas_bundle.json (optional --git-commit / --hot-reload)
npm run data:import -- <dataset.json> [--git-commit] [--hot-reload https://your-domain.org]
# Build .pmtiles archives & temporal_manifest.json (defaults to https://tiles.clioatlas.org)
TILES_CDN_BASE_URL=https://tiles.clioatlas.org npm run tiles:build
npm run dev
npm run build
```

### Developer & Contact

- **Email**: [devteamcontact@clioatlas.org](mailto:devteamcontact@clioatlas.org)
- **GitHub**: [https://github.com/shanoa-source](https://github.com/shanoa-source)

---

## 简体中文

### 项目简介

**Clio Atlas（全球历史时空地理平台）** 是一套全栈交互式历史时空 GIS 系统（`/` 为三维地球主页，`/intro` 为静态概览与隐私政策页），在纯净暗色三维地球与二维世界地图上以 1 年精度统一呈现多文明时空演进。

### 现有功能

- **三维地球与二维地图双模底图**：MapLibre GL JS 球面与平面双投影配合净化版 CARTO Dark Matter 矢量底图，剥离现代国界、路网与现代地名干扰。
- **双层 PMTiles 与 OSM 政区消缝**：基于真实 OpenStreetMap 行政关系离线消融内部接缝，支持上古无界文明光晕与可扩展历史旗帜（`flagId` / `flagSvg` / `flagAsset`）。
- **60 FPS 单年精度时间轴**：支持 1 年/格缩放（自动跳过公元 0 年）、区间截取与循环播放，高频拖拽零整球重渲染。
- **多维定量图层叠加**：人口密度、前工业夜间光强、防穿陆校验 Catmull-Rom 海运干线、跨文明原典物种（`classicalSourceName`）及 $C^2$ 包络伤亡浩劫热力层。
- **太阳系深空黄道舞台**：向外缩放平滑过渡至 Three.js 太阳系三维公转轨道视图。
- **空间选区档案与流式 Gemini AI**：框选、画圈或点选辖区实时计算主权面积占比（`/api/spatial-dossier`），并通过 `/api/chat` SSE 流式调用默认 `gemini-4-hydrogen` 或自定义 API Key / 网关 / 模型通道，支持**中 / 英 / 德**三语。

### 系统架构

1. **离线切片与清单生成（`npm run tiles:build`）**：调用 Tippecanoe / 原生 MVT 压制双层 PMTiles v3 归档（`Z0–Z4` 全球宏观包 + `Z5–Z9` 分纪元详图包），读取 `TILES_CDN_BASE_URL`（默认 `https://tiles.clioatlas.org`）生成 `temporal_manifest.json`。
2. **Cloudflare R2 按需流式分发**：前端通过 `pmtiles://` 协议向 **Cloudflare R2（`https://tiles.clioatlas.org/`）** 发起 HTTP 206 Byte-Range 请求按视口与纪元拉取切片（本地离线开发自动回退 `/tiles/*`）。
3. **双频状态与 GPU 渲染**：`DualRateTimelineStore`（`useSyncExternalStore`）解耦 60Hz `liveYear`（$O(\log K)$ 检索时间清单并直接调用 MapLibre `setFeatureState`）与节流 `settledYear` UI 更新。
4. **边缘空间聚合与 SSE 对话**：无状态 Workers 接口提供 `/api/spatial-dossier` 空间主权聚合与 `/api/chat` 流式响应。

### 技术栈与部署

**Hosted on Cloudflare Pages / Workers.**

- **前端与渲染**：React 19 · TypeScript · Vite · Tailwind CSS 4 · MapLibre GL JS · `pmtiles` · Tippecanoe · Three.js
- **边缘与存储**：Cloudflare Pages & Workers · **Cloudflare R2 (`https://tiles.clioatlas.org/`)** · Workers KV (`ATLAS_DATA_KV`, `OSM_CACHE_KV`)
- **智能分析**：Google Gemini API (`@google/genai` · 默认 `gemini-4-hydrogen` + 自定义通道)

### 开发者与联系方式

- **邮箱**：[devteamcontact@clioatlas.org](mailto:devteamcontact@clioatlas.org)
- **GitHub**：[https://github.com/shanoa-source](https://github.com/shanoa-source)

---

## Deutsch

### Projektübersicht

**Clio Atlas** ist eine interaktive Full-Stack-Plattform für historische Raum-Zeit-Geoinformatik (`/` für den 3D-Atlas, `/intro` für Projektübersicht & Privacy Policy) mit einjähriger Zeitauflösung auf einem anachronismusfreien 3D-Globus und einer 2D-Weltkarte.

### Kernfunktionen

- **3D-Globus & 2D-Weltkarte**: MapLibre GL JS 3D-Globus und 2D-Mercator über bereinigten CARTO Dark Matter Vektorkacheln ohne moderne Grenzen, Straßen oder heutige Städtenamen.
- **Zweistufige PMTiles & OSM-Gebietsparzellen**: Aufgelöste OpenStreetMap-Relationen in `Z0–Z4`-Makro- und `Z5–Z9`-Epochenarchiven, inklusive Bronzezeit-Horizonten und Flaggen (`flagId`, `flagSvg`, `flagAsset`).
- **Dual-Rate 60-FPS-Chronometer**: 1-Jahres-Zoom (ohne Jahr Null) und Intervallschleife ohne React-Globus-Neuzeichnen.
- **Quantitative Themenebenen**: Bevölkerungsdichte, vorindustrielle Lichtquellen, Catmull-Rom-Seerouten, Originalquellen-Arten (`classicalSourceName`) und $C^2$-Katastrophen-Wärmekarten.
- **Three.js Sonnensystem-Bühne**: Nahtloser Zoom-Übergang in die 3D-Ekliptikebene.
- **Raumdossier & Gemini-SSE-KI**: Gebietsauswahl mit Souveränitätsanteilen (`/api/spatial-dossier`) und SSE-Streaming (`/api/chat`) über `gemini-4-hydrogen` oder eigenen API-Kanal auf **Chinesisch (`zh`)**, **Englisch (`en`)** und **Deutsch (`de`)**.

### Systemarchitektur & Bereitstellung

**Hosted on Cloudflare Pages / Workers.**

- **Offline-Kachelpipeline (`npm run tiles:build`)**: Erzeugt zweistufige PMTiles-v3-Archive und `temporal_manifest.json` mit `TILES_CDN_BASE_URL` (Standard `https://tiles.clioatlas.org`).
- **Edge & R2-Speicher**: Statische Auslieferung über Cloudflare Pages, HTTP-206-Byte-Range-Streaming über **Cloudflare R2 (`https://tiles.clioatlas.org/`)** sowie `/api/*`-Endpunkte auf Cloudflare Workers + Workers KV (`ATLAS_DATA_KV`, `OSM_CACHE_KV`).

### Entwicklerkontakt

- **E-Mail**: [devteamcontact@clioatlas.org](mailto:devteamcontact@clioatlas.org)
- **GitHub**: [https://github.com/shanoa-source](https://github.com/shanoa-source)

---

## Privacy Policy

*Effective Date: November 2026 (English Version)*

1. **Data Minimization & No Tracking**: Clio Atlas requires no user accounts and uses no advertising trackers, profiling pixels, or third-party analytics cookies.
2. **Local Browser Storage & Custom API Credentials**: UI preferences and optional user-supplied Gemini API settings (API key, base URL, model ID) are stored exclusively in your browser's `localStorage`. Custom credentials are sent over HTTPS solely to execute your active request and are never logged or persisted in Cloudflare Workers KV or server storage.
3. **Cartographic & AI Service Requests**: Basemap tiles load from CARTO, historical `.pmtiles` archives stream from Cloudflare R2 (`tiles.clioatlas.org`), administrative boundaries resolve from OpenStreetMap / Edge cache, and AI prompts with spatial context are processed via the Google Gemini API.
4. **Contact**: Direct privacy inquiries to [devteamcontact@clioatlas.org](mailto:devteamcontact@clioatlas.org).
