# Clio Atlas · Global Historical Spatio-Temporal GIS

> **Multi-civilization spatio-temporal cartography powered by Two-Tier R2 PMTiles streaming, epoch-sharded lazy data loading, Cloudflare D1 spatial indexing, and a 60 FPS Dual-Rate timeline engine.**  
> **基于双层 R2 PMTiles 切片、纪元分片懒加载、Cloudflare D1 时空索引与 60 FPS 双频时间引擎的多文明连续时空交互系统。**  
> **Kontinuierliche Raum-Zeit-Kartographie mit zweistufigem R2-PMTiles-Streaming, Epochen-Sharding, Cloudflare-D1-Raumzeitindex und 60-FPS-Dual-Rate-Zeitachsen-Engine.**

[English](#english) · [简体中文](#简体中文) · [Deutsch](#deutsch) · [Privacy Policy](#privacy-policy)

---

## English

### Overview

**Clio Atlas** is a full-stack interactive historical GIS platform (`/` for the official overview homepage, `/app` & `/atlas` for the live 3D Atlas, `/privacy` & `/terms` for legal documentation). It unifies multi-civilization historical datasets onto a single-year precision global timeline over an anachronism-free 3D Globe and 2D Map.

### Features

- **3D Globe & 2D World Map**: MapLibre GL JS 3D Globe & Mercator projection over sanitized CARTO Dark Matter vector tiles (modern borders, roads, and modern city labels stripped).
- **Two-Tier PMTiles & Incremental Hot-Reload Overlay**: Seam-dissolved OpenStreetMap administrative relations compiled from both `data/datasets/*.json` and `data/imports/atlas_bundle.json` into `Z0–Z4` macro and configurable/auto-bucketed `Z5–Z9` epoch `.pmtiles` archives (`data/epochs.json`, automatic 500-year bucketing for uncovered eras). Runtime hot-reloads overlay only uncompiled or modified parcels without degrading the PMTiles base.
- **Epoch-Sharded Lazy Business Data (`npm run data:pack`)**: Compiles a compact `< 10 KB` `public/data/index.json` plus content-hashed `public/data/epochs/<epoch_id>.json` shards. The browser bundle embeds **zero** civilization dataset JSON, loading only the active epoch shard on boot and prefetching adjacent epochs on timeline scrub.
- **Multi-Civilization Integrity Guardrails & Locked OSM Archive**: Enforces mandatory `territories[].polityId` foreign keys, `polityGroupId` multi-phase lineage isolation, spatiotemporal OSM occupation conflict detection (`sovereigntyPriority`), deterministic book/event primary keys, confidence-scored OSM resolution with Top-3 human review (`npm run osm:resolve`), and a SHA-256 verified OSM geometry lock store (`data/cache/osm_lock.json` + persistent gzip/R2 archive).
- **Dual-Rate 60 FPS Chronometer**: Single-year timeline zoom (skipping astronomical Year 0) and interval loop playback with zero React globe re-renders during scrubbing.
- **Quantitative Thematic Overlays & Solar System Stage**: Composable population density, pre-industrial night lights, coastline-safe Catmull-Rom sea lanes, classical-source species (`classicalSourceName`), $C^2$ fade-envelope mortality heatmaps, and a Three.js 3D Solar System orbital stage.
- **Cloudflare D1 Spatial Dossier & Streaming Gemini AI**: Box, circle, or parcel selection executes SQL-indexed temporal & bounding-box queries on **Cloudflare D1 (`ATLAS_DB`)** to compute sovereignty shares (`/api/spatial-dossier`), structured exports (`/api/data/export`), and streaming Server-Sent Events (`/api/chat`) via default `gemini-4-hydrogen` or a custom Gemini channel in **Chinese (`zh`)**, **English (`en`)**, and **German (`de`)**.

### System Architecture

1. **Unified Offline Build Pipeline (`npm run tiles:build` / `npm run data:pack`)**: Merges auto-discovered `data/datasets/*.json` (`src/shared/generatedDatasets.ts`) with `data/imports/atlas_bundle.json`, partitions eras via `data/epochs.json` + 500-year auto-bucketing, compiles Two-Tier PMTiles v3 archives + digest-tracked `temporal_manifest.json` (`TILES_CDN_BASE_URL`, default `https://tiles.clioatlas.org`), and packs `public/data/index.json` + `public/data/epochs/*.json`.
2. **Cloudflare R2 HTTP 206 & Epoch Shard Streaming**: Client `pmtiles://` protocol fetches vector tile ranges from **Cloudflare R2 (`https://tiles.clioatlas.org/`)** while `dataShardClient.ts` lazily streams only active + adjacent epoch attribute shards (`?v=<hash>`), transparently falling back to local `/tiles/*` and `/data/*` in dev.
3. **Dual-Rate Client Rendering**: `DualRateTimelineStore` (`useSyncExternalStore`) separates 60 Hz imperative `liveYear` GPU `setFeatureState` transitions ($O(\log K)$ manifest interval lookup) from throttled `settledYear` React sidebar/HUD updates.
4. **Cloudflare D1 Indexed Query & Atomic Upsert Layer**: Stateless Cloudflare Pages Functions query composite `(valid_from, valid_to)` and `(min_lon, max_lon, min_lat, max_lat)` SQLite indexes in **Cloudflare D1 (`ATLAS_DB`)** for `/api/spatial-dossier`, `/api/data/export`, `/api/data/overview-preview`, and `/api/chat`, while `/api/data/import` executes atomic transactional row-level `ON CONFLICT(id) DO UPDATE` upserts (eliminating monolithic KV blob overwrite races).

### Tech Stack & Deployment

**Hosted on Cloudflare Pages / Workers.**

- **Frontend**: React 19, TypeScript, Vite (zero-dataset-JSON browser bundle), Tailwind CSS 4, Motion
- **Spatial Engine**: MapLibre GL JS, `pmtiles` v3, Tippecanoe / native MVT compiler, Three.js, D3-Geo, TopoJSON, OpenStreetMap (`ODbL 1.0`)
- **Edge & Storage**: Cloudflare Pages, Cloudflare Pages Functions (Workers), **Cloudflare D1 (`ATLAS_DB`, Edge SQLite)**, **Cloudflare R2 (`https://tiles.clioatlas.org/`)**, Cloudflare Workers KV (`OSM_CACHE_KV`, legacy `ATLAS_DATA_KV` fallback)
- **AI**: Google Gemini API (`@google/genai`, default `gemini-4-hydrogen` + Custom Channel)
- **Upstream Open Data Research**: See [docs/ETL_UPSTREAM_DATA_SOURCES.md](docs/ETL_UPSTREAM_DATA_SOURCES.md) for the non-profit open-source & academic spatio-temporal ETL source catalog, source weighting matrix, and license governance.

```bash
npm install
# Auto-discover data/datasets/*.json and regenerate static ESM index
npm run datasets:index
# Confidence-scored OSM ID resolver with Top-3 review for low-confidence candidates
npm run osm:resolve -- <dataset.json> [--interactive]
# Validate, preview diff & precipitate into a dedicated topic dataset (or atlas_bundle.json)
npm run data:import -- <dataset.json> [--dataset <id>] [--git-commit] [--hot-reload https://your-domain.org]
# Sync & verify SHA-256 locked OSM geometries (.cache/osm-geometries/ + R2 archive)
npm run osm:lock -- [--strict] [--offline]
# Pack < 10 KB public/data/index.json + per-epoch lazy shards
npm run data:pack
# Build Two-Tier .pmtiles archives, temporal_manifest.json & epoch data shards
TILES_CDN_BASE_URL=https://tiles.clioatlas.org npm run tiles:build
# Apply Cloudflare D1 SQLite migrations & generate idempotent built-in dataset seed SQL
npx wrangler d1 migrations apply clio-atlas-db --local
npm run d1:seed-sql
npm run dev
npm run build
```

### Developer & Contact

- **Email**: [devteamcontact@clioatlas.org](mailto:devteamcontact@clioatlas.org)
- **GitHub**: [https://github.com/shanoa-source](https://github.com/shanoa-source)

---

## 简体中文

### 项目简介

**Clio Atlas（全球历史时空地理平台）** 是一套全栈交互式历史时空 GIS 系统（`/` 为官方主页，`/app` 与 `/atlas` 为三维交互地球，`/privacy` 与 `/terms` 为法律文档），在剥离现代国界与路网干扰的纯净三维地球与二维世界地图上，以 1 年精度统一呈现多文明时空演进。

### 现有功能

- **三维地球与二维地图双模底图**：MapLibre GL JS 球面与平面双投影配合净化版 CARTO Dark Matter 矢量底图，剥离现代国界、路网与现代地名干扰。
- **双层 PMTiles 与增量热更叠加（永不退化）**：构建期统一合流 `data/datasets/*.json` 与 `data/imports/atlas_bundle.json`，结合 `data/epochs.json` 配置与未覆盖时代 500 年自动分桶编译 `Z0–Z4` 宏观包与 `Z5–Z9` 纪元详图包；运行期热更仅将未入切片或被修改的政权/疆域路由至轻量 Overlay 叠加，底座始终保持 PMTiles 高性能渲染。
- **业务属性纪元分片懒加载（`npm run data:pack`）**：离线生成 `< 10 KB` 的 `public/data/index.json` 与带 SHA-256 摘要的 `public/data/epochs/<epoch_id>.json`；前端 JS 主包**零嵌入**文明 JSON 数据，启动仅拉取全局索引与当前年份分片，拖拽时间轴时自动按邻近纪元后台预取。
- **多文明并行完整性护栏与 OSM 锁仓**：强制 `territories[].polityId` 外键校验、`polityGroupId` 同系政权延续隔离、跨数据集 OSM 时空互斥冲突检测与 `sovereigntyPriority` 主权优先级裁决、书目/事件确定性主键；提供带置信度评分与 Top-3 复核的 `osm:resolve` 及 SHA-256 校验的持久化 OSM 几何锁仓（`data/cache/osm_lock.json` + `.cache/osm-geometries/` + R2 归档）。
- **60 FPS 单年精度时间轴与多维定量图层**：支持 1 年/格缩放（自动跳过公元 0 年）、区间循环播放，自由叠加人口密度、前工业夜间光强、防穿陆校验 Catmull-Rom 海运干线、跨文明原典物种（`classicalSourceName`）、$C^2$ 包络伤亡浩劫热力层与 Three.js 太阳系黄道深空舞台。
- **Cloudflare D1 空间索引档案与流式 Gemini AI**：框选、画圈或点选辖区直接命中 **Cloudflare D1（边缘 SQLite，`ATLAS_DB`）** 复合时间与空间 `bbox` 索引，毫秒级返回主权面积占比（`/api/spatial-dossier`）、条件导出（`/api/data/export`）及 `/api/chat` SSE 流式分析（默认 `gemini-4-hydrogen` 或自定义通道，支持**中 / 英 / 德**三语）。

### 系统架构

1. **统一离线编译管线（`npm run tiles:build` / `npm run data:pack`）**：自动发现 `data/datasets/*.json` 并与 `data/imports/atlas_bundle.json` 合流，通过 `data/epochs.json` 与 500 年自动分桶压制双层 PMTiles v3 归档、带内容摘要的 `temporal_manifest.json` 以及 `public/data/index.json` + `epochs/*.json` 业务属性分片。
2. **Cloudflare R2 按需流式分发与分片预取**：前端通过 `pmtiles://` 向 **Cloudflare R2（`https://tiles.clioatlas.org/`）** 发起 HTTP 206 Byte-Range 请求，同时 `dataShardClient.ts` 按当前年份懒加载并预取邻近纪元属性分片（本地开发自动回退 `/tiles/*` 与 `/data/*`）。
3. **双频状态与 GPU 渲染**：`DualRateTimelineStore`（`useSyncExternalStore`）解耦 60Hz `liveYear`（$O(\log K)$ 检索时间清单直驱 MapLibre `setFeatureState`）与节流 `settledYear` UI 更新。
4. **Cloudflare D1 边缘关系查询与事务写入**：无状态 Workers 接口对 **Cloudflare D1（`ATLAS_DB`）** 执行 `(valid_from, valid_to)` 与 `(min_lon, max_lon, min_lat, max_lat)` 复合索引查询；`/api/data/import` 通过原子事务 `db.batch()` 执行行级 `ON CONFLICT(id) DO UPDATE` Upsert，彻底消除并发写覆盖与 KV 单键 25 MiB 限制。

### 技术栈、数据源规划与部署

**Hosted on Cloudflare Pages / Workers.**

- **前端与渲染**：React 19 · TypeScript · Vite（主包零数据集 JSON 解耦）· Tailwind CSS 4 · MapLibre GL JS · `pmtiles` v3 · Tippecanoe · Three.js
- **边缘计算与存储**：Cloudflare Pages & Workers · **Cloudflare D1 (`ATLAS_DB`，边缘 SQLite)** · **Cloudflare R2 (`https://tiles.clioatlas.org/`)** · Workers KV (`OSM_CACHE_KV` · 兼容回退 `ATLAS_DATA_KV`)
- **智能分析**：Google Gemini API (`@google/genai` · 默认 `gemini-4-hydrogen` + 自定义通道)
- **非营利开源与学术上游数据源调研**：详见 [docs/ETL_UPSTREAM_DATA_SOURCES.md](docs/ETL_UPSTREAM_DATA_SOURCES.md)（包含非营利合规分级、多源融合权重体系、学术/开源时空库全景清单与 ETL 映射方案）。

### 开发者与联系方式

- **邮箱**：[devteamcontact@clioatlas.org](mailto:devteamcontact@clioatlas.org)
- **GitHub**：[https://github.com/shanoa-source](https://github.com/shanoa-source)

---

## Deutsch

### Projektübersicht

**Clio Atlas** ist eine interaktive Full-Stack-Plattform für historische Raum-Zeit-Geoinformatik (`/` für die offizielle Startseite, `/app` & `/atlas` für den interaktiven 3D-Atlas, `/privacy` & `/terms` für rechtliche Hinweise) mit einjähriger Zeitauflösung auf einem anachronismusfreien 3D-Globus und einer 2D-Weltkarte.

### Kernfunktionen

- **3D-Globus & 2D-Weltkarte**: MapLibre GL JS 3D-Globus und 2D-Mercator über bereinigten CARTO Dark Matter Vektorkacheln ohne moderne Grenzen, Straßen oder heutige Städtenamen.
- **Zweistufige PMTiles & Inkrementelles Hot-Reload-Overlay**: Einheitliche Build-Pipeline aus `data/datasets/*.json` und `data/imports/atlas_bundle.json` mit konfigurierbaren Epochen (`data/epochs.json`) und automatischem 500-Jahres-Bucketing. Laufzeit-Hot-Reloads überlagern nur neue oder geänderte Parzellen ohne PMTiles-Degradierung.
- **Epochen-Sharding für Geschäftsdaten (`npm run data:pack`)**: Kompakter `< 10 KB` Index (`public/data/index.json`) und hash-versionierte Epochen-Shards (`public/data/epochs/*.json`); das Frontend-JS-Bundle enthält null Datensatz-JSON und lädt Nachbarepochen vorausschauend beim Scrubben.
- **Multi-Zivilisations-Integrität & OSM-Geometrie-Lockfile**: Verbindliche `territories[].polityId`-Fremdschlüssel, `polityGroupId`-Kontinuität, Raum-Zeit-OSM-Konfliktprüfung (`sovereigntyPriority`), deterministische Primärschlüssel, Konfidenz-gestützte OSM-Auflösung (`osm:resolve`) und SHA-256-verifizierter Geometriespeicher (`data/cache/osm_lock.json` + R2-Archiv).
- **Dual-Rate 60-FPS-Chronometer, Themenebenen & Sonnensystem**: 1-Jahres-Zoom (ohne Jahr Null), Bevölkerungsdichte, vorindustrielle Lichtquellen, küstensichere Catmull-Rom-Seerouten, Originalquellen-Arten (`classicalSourceName`), $C^2$-Katastrophen-Wärmekarten und Three.js Sonnensystem-Bühne.
- **Cloudflare-D1-Raumdossier & Gemini-SSE-KI**: SQL-indizierte Zeit- und BBox-Abfragen in **Cloudflare D1 (`ATLAS_DB`)** für Souveränitätsanteile (`/api/spatial-dossier`), Exporte (`/api/data/export`) und SSE-Streaming (`/api/chat`) auf **Chinesisch (`zh`)**, **Englisch (`en`)** und **Deutsch (`de`)**.

### Systemarchitektur & Bereitstellung

**Hosted on Cloudflare Pages / Workers.**

- **Offline-Pipeline (`npm run tiles:build` / `npm run data:pack`)**: Erzeugt zweistufige PMTiles-v3-Archive, `temporal_manifest.json` (`TILES_CDN_BASE_URL`, Standard `https://tiles.clioatlas.org`) sowie `public/data/index.json` + `epochs/*.json`.
- **Edge, D1 & R2-Speicher**: Statische Auslieferung über Cloudflare Pages, HTTP-206-Streaming über **Cloudflare R2 (`https://tiles.clioatlas.org/`)**, strukturierte SQL-Abfragen und transaktionale Zeilen-Upserts über **Cloudflare D1 (`ATLAS_DB`)** sowie `OSM_CACHE_KV` (mit `ATLAS_DATA_KV` als Legacy-Fallback).
- **ETL-Quellenkatalog**: Siehe [docs/ETL_UPSTREAM_DATA_SOURCES.md](docs/ETL_UPSTREAM_DATA_SOURCES.md) für den gemeinnützigen Open-Source- und akademischen Quellenkatalog inkl. Gewichtungsmatrix und Lizenz-Governance.

### Entwicklerkontakt

- **E-Mail**: [devteamcontact@clioatlas.org](mailto:devteamcontact@clioatlas.org)
- **GitHub**: [https://github.com/shanoa-source](https://github.com/shanoa-source)

---

## Privacy Policy

*Effective Date: November 2026 (English Version)*

1. **Data Minimization & No Tracking**: Clio Atlas requires no user accounts and uses no advertising trackers, profiling pixels, or third-party analytics cookies.
2. **Local Browser Storage & Custom API Credentials**: UI preferences and optional user-supplied Gemini API settings (API key, base URL, model ID) are stored exclusively in your browser's `localStorage`. Custom credentials are sent over HTTPS solely to execute your active request and are never logged or persisted in Cloudflare D1, Cloudflare Workers KV, or server storage.
3. **Cartographic & AI Service Requests**: Basemap tiles load from CARTO, historical `.pmtiles` vector archives and epoch-sharded business JSON files stream from Cloudflare R2 / Pages (`tiles.clioatlas.org`), administrative boundaries resolve from OpenStreetMap / Edge cache, structured spatial queries execute on Cloudflare D1 (`ATLAS_DB`), and AI prompts with spatial context are processed via the Google Gemini API.
4. **Contact**: Direct privacy inquiries to [devteamcontact@clioatlas.org](mailto:devteamcontact@clioatlas.org).
