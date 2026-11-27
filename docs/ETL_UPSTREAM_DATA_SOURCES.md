# Clio Atlas · 非营利开源与学术时空数据源调研、权重体系与 ETL 映射规范

> **项目属性**：**非营利开源公益与学术研究项目（Non-Profit Open-Source & Public Humanities）**  
> **状态**：架构调研与选型设计阶段（**本阶段尚未执行任何历史数据填充**）  
> **目标**：基于非营利开源定位，全面纳入学术界与开源社区中面向公益/科研开放的历史时空数据库（覆盖 `CC0`、`Public Domain`、`CC BY`、`CC BY-SA`、`ODbL`、`GPL-3.0`、`CC BY-NC`、`CC BY-NC-SA` 及权威大学非商学术库），建立以**学术权威度与时空精度优先**的数据源权重体系，设计直连 Clio Atlas 现有 JSON Schema、OSM 锁定仓、PMTiles + `data:pack` 纪元分片与 Cloudflare D1 的离线 ETL 上游管线。

---

## 1. 非营利开源许可分级与数据源权重体系（Non-Profit License Triage & Source Weighting）

由于 **Clio Atlas 明确为非营利开源项目**，不再受商业闭源分发限制，原本因 `NC`（非商业）或 `GPL`（强开源传染）而被排除的顶尖历史地理学术库（如 **CHGIS、CShapes 2.0、Harvard MAPS/DARMC、ORBIS、OWTRAD、CBDB、Hanson OXREP、`historical-basemaps`、EM-DAT、COW、Perseus** 等）均已正式解锁纳入 ETL 上游目录。

### 1.1 非营利合规分级（4 级许可分层）

| 合规层级 | 允许的协议类型 | 非营利项目接入与分发策略 | 基础合规系数 | 典型代表数据源 |
| :--- | :--- | :--- | :---: | :--- |
| **Tier 1（开放直连层）** | `CC0 1.0` · `Public Domain` · `CC BY 3.0 / 4.0` · `CC BY-SA 3.0 / 4.0` · `ODbL 1.0` · `MIT` · `GPL-3.0` | **无商业/非商障碍，可直接入库并开放开源再分发**；`SA`/`ODbL`/`GPL` 衍生数据须保持对应开源协议传递与完整署名 | `1.00` | Cliopatria (Seshat)、Seshat Equinox & CrisisDB、OpenHistoricalMap (OHM)、`aourednik/historical-basemaps` (`GPL-3.0`)、Wikidata、WHG、OpenStreetMap (`ODbL`)、Pleiades、DARE (`CC BY-SA`)、HYDE 3.3、Reba et al. (2016)、Buringh (2021)、Maddison 2023、Itiner-e (2025)、CLIWOC (`CC0`)、Li et al. NTL、NASA Black Marble、Catalogue of Life、WoRMS、PBDB、NOAA NCEI、Smithsonian GVP、UCDP GED、OpenAlex、GCAT |
| **Tier 2（权威非商/学术直连层）** | `CC BY-NC 2.5 / 3.0 / 4.0` · `CC BY-NC-SA 3.0 / 4.0` · 大学/科研机构非商开放下载 | **非营利项目完全合法直连生产库**；须在元数据与平台署名页显式声明非营利性质、原作者/机构引用，并遵守 `NC`（禁止第三方商用）与 `SA` 协议传递 | `0.95` | **CShapes 2.0 (`CC BY-NC-SA 4.0`)**、**Harvard MAPS / 原 DARMC**、**AWMC (`CC BY-NC 3.0`)**、**Hanson OXREP Roman Cities**、**ORBIS (`CC BY-NC 3.0`)**、**OWTRAD (`CC BY-NC 2.5`)**、**Al-Thurayya**、**HGIS de las Indias**、**Clio Infra**、**SlaveVoyages**、**CBDB 独立发布版 (`CC BY-NC-SA 4.0`)**、**GBIF (`CC BY-NC` 全量放开)**、**POWO (Kew)**、**Perseus Digital Library (`CC BY-NC-SA`)**、**ToposText**、**Brecke Conflict Catalog** |
| **Tier 3（受限非商·仅派生聚合层）** | 非商科研免费，但条款**限制原库原样再分发 / 需免费注册 Token / 禁止用于 AI 训练** | **允许在非营利离线 ETL 中高权重读取并提取派生特征**（如空间叠置映射为 OSM IDs、提取统计关键帧与历史事件摘要）；**严禁原样镜像分发原始数据库或直接暴露原始批量导出 API**，且须严格遵守额外限制（如 ACLED 禁止用于 AI 模型训练） | `0.90` | **CHGIS v6（哈佛/复旦，学术非商、禁原样再分发）**、**EM-DAT（CRED，非商免费注册）**、**Correlates of War (COW)**、**ACLED（非商/公益免费，禁 AI 训练）**、**IUCN Red List API（非商 Token，禁整库再分发）** |
| **Tier 4（禁止接入层）** | 无明确许可爬虫数据 · 专有闭源付费商业图集 · 明确禁止公益衍生的版权库 | **CI 强制阻断**，严禁进入任何生产或离线 ETL 管线 | `0.00` | 未授权商业历史地图集、版权不明抓取数据 |

### 1.2 数据源融合权重与多源冲突仲裁规则（Source Weighting）

在非营利架构下，多源融合不再以“是否商业安全”作为一票否决项，而是以**“区域学术权威度 + 时空分辨率”为主权重、许可传递便利度为次权重**。每条 ETL 记录在入库前计算综合权重：

$$\text{EffectiveWeight} = W_{\text{authority}} \times W_{\text{temporal\_fit}} \times W_{\text{license\_tier}}$$

当同一文明、同一时间窗、同一地理单元命中多个上游源时，按以下**领域权重优先级**执行融合与覆盖（高权重源覆盖低权重源的几何/人口/路径细节，同时保留次高权重源用于缺失时段补全与 `sourceCitation` 交叉引用）：

| 业务图层 | 首选主权重源（Weight `0.92–1.00`） | 区域/专题精修覆盖源（Weight `0.85–0.96`，局部优先于全局通史） | 兜底补全与交叉校验源（Weight `0.65–0.84`） |
| :--- | :--- | :--- | :--- |
| **政权与疆域** | Cliopatria (`0.90` 全球全时段基座) · Seshat Equinox (`0.92` 政权属性) | **CHGIS v6 (`0.98` 中国秦至清)** · **CShapes 2.0 (`0.96` 1886–2019 全球主权)** · **Harvard MAPS / AWMC (`0.94` 古典地中海与中世纪欧亚)** · **HGIS de las Indias (`0.93` 西属美洲)** · **Al-Thurayya (`0.91` 早中期伊斯兰世界)** | OpenHistoricalMap (`0.82`) · Pleiades / DARE (`0.85` 古代城邦/行省锚点) · `aourednik/historical-basemaps` (`0.72` 宏观快照与空白期补全) · Wikidata (`0.88` 三语译名/世系/旗帜) |
| **人口与城市** | Reba et al. (`0.90` 全球历史城市) · HYDE 3.3 (`0.86` 全球连续栅格) | **Hanson OXREP (`0.96` 罗马帝国城市)** · **Buringh 2021 (`0.95` 700–2000 欧洲城市)** · **CHGIS v6 (`0.94` 中国历代治所聚落)** · **Clio Infra / Maddison 2023 (`0.92` 宏观总量校准)** | OWID (`0.85` 宏观汇总注释) |
| **海陆商贸路网** | Itiner-e (`0.98` 罗马陆路) · **OWTRAD (`0.94` 欧亚非传统商路)** | **ORBIS (`0.95` 罗马海陆航运与成本)** · **Al-Thurayya (`0.92` 伊斯兰驿道网)** · **Harvard MAPS (`0.91` 中世纪欧亚水陆网)** · **CLIWOC (`0.93` 1750–1850 帆船实测航迹)** · **SlaveVoyages (`0.90` 大西洋航运)** | OpenHistoricalMap (`0.82` 运河/驿道/铁路) · Pleiades + Natural Earth 海洋 A* 合成 (`0.80`) |
| **夜间光强** | NASA Black Marble (`0.98` 2012+) · Li et al. NTL (`0.95` 1992–2021) | 前工业代理模型（基于 **Hanson OXREP + Buringh + Reba + CHGIS + Pleiades** 多源城市/港口/矿冶权重加权合成，`0.85`） | Wikidata 古港/灯塔/圣所坐标补全 (`0.80`) |
| **物种与自然史** | Catalogue of Life (`0.96` 分类主干) · **GBIF 全量含 NC (`0.95` 模式产地)** · **POWO (`0.94` 植物原生分布)** | **Perseus + ToposText + BHL (`0.95` `<1735` 前林奈原典文献考据)** · PBDB (`0.92` 史前/全新世化石) · WoRMS (`0.92` 海洋物种) | IUCN Red List (`0.86` 灭绝/受威胁状态补充) · Wikidata (`0.84` 三语俗名与古名) |
| **浩劫、瘟疫与战乱** | NOAA NCEI (`0.96` 地震/火山) · Smithsonian GVP (`0.95` 全新世火山) · UCDP GED (`0.95` 1989+ 冲突) | **EM-DAT (`0.94` 1900+ 全球灾害/瘟疫)** · **COW (`0.93` 1816+ 战争)** · **Brecke Conflict Catalog (`0.90` 1400+ 历史战役)** · **EnviDat 鼠疫库 + Harvard MAPS 中世纪瘟疫 (`0.94`)** · **Seshat CrisisDB (`0.92` 古代帝国危机与崩溃)** | ACLED (`0.88` 现代高精冲突，仅可视化禁训模型) · Wikidata + OWID (`0.82` 古代史料战乱饥荒补齐) |
| **事件、书目与深空** | OpenAlex (`0.95` 学术书目) · GCAT / NASA NSSDC (`0.98` 深空任务) | **CBDB 独立版 (`0.95` 7–19 世纪中国史事件与人物轨迹)** · **Perseus / ToposText (`0.93` 古典世界文学与史事坐标)** · **WHG (`0.90` 跨库地名消歧)** | Wikidata (`0.88` 全球战役与三语事件) · Open Library (`0.84`) |

> **关键工程约束**：任何 ETL 抓取器（Extractor）必须在入库前记录 `upstreamSourceId`、`upstreamLicense`、`upstreamTier`（`T1` / `T2` / `T3`）、`sourceWeight`、`redistributionPolicy`（`open` / `share-alike` / `non-commercial-only` / `derived-summary-only`）、`upstreamDoiOrUrl` 与 `retrievedAt`。CI 校验将**放行 Tier 1–3 非营利源**，自动阻断 **Tier 4** 无许可/商业闭源源，并在构建导出接口时自动阻止 `derived-summary-only`（Tier 3）原始数据被原样打包再分发。

---

## 2. 分图层候选数据源全景矩阵（含新增非营利开源/学术库）

### 2.1 政权阶段与历史疆域（`polities[]` · `territories[]`）

| 数据源 | 维护机构 / 社区 | 许可协议 | 合规层级 | 默认权重 | 时空覆盖范围 | 数据格式与获取方式 | 核心优势与接入要点 |
| :--- | :--- | :--- | :---: | :---: | :--- | :--- | :--- |
| **CHGIS v6（中国历史地理信息系统）** 🆕⬆️ | 哈佛大学费正清中心 / 复旦大学史地所 | 学术非商免费（禁商用与原样再分发） | **Tier 3** | **0.98**（东亚优先） | **221 BCE – 1911 CE**，中国秦至清历代政区与治所 | Shapefile / CSV · Harvard Dataverse (`chgis.fas.harvard.edu`) | **东亚古代最高权威基座**：提供逐年连续时间序列多边形与府州县治所；通过空间叠置派生映射为现代 OSM `osmIds` 入库，不原样再分发原始 Shapefile，严格保留哈佛/复旦署名。 |
| **CShapes 2.0** 🆕⬆️ | ETH Zürich (ICR) | `CC BY-NC-SA 4.0` | **Tier 2** | **0.96**（近现代优先） | **1886 – 2019 CE**，全球独立国家与属地动态国界 | Shapefile / GeoJSON / R `cshapes` (`icr.ethz.ch/data/cshapes`) | **近现代全球国界首选**：精确刻画一战、二战、去殖民化与冷战后全部国界变迁及首都，自带 COW / Gleditsch-Ward 国家编码；非营利项目可直接接入并遵循 `BY-NC-SA` 署名传递。 |
| **Harvard MAPS（原 DARMC）** 🆕 | 哈佛大学 SoHP | 学术与公众教育免费开放 | **Tier 2** | **0.94**（古典/中古优先） | 古典罗马至中世纪欧亚与地中海 | Shapefile / GeoDatabase / XLSX (`harvard-cga` / `maps.harvard.edu`) | 提供罗马行省、中世纪教区/王国、铸币厂、修道院、瘟疫与航路等高精度学术专题矢量层，是古典至中世纪欧亚的核心精修源。 |
| **AWMC (Ancient World Mapping Center)** 🆕⬆️ | UNC Chapel Hill | `CC BY-NC 3.0` / 学术开放 | **Tier 2** | **0.93**（古典优先） | 古典希腊、罗马与近东世界 | GeoJSON / Shapefile · GitHub (`AWMC/geodata`) & WHG | 权威古代海岸线、古水域、罗马行省边界与文化区矢量；非营利定位下直接解锁，极大提升古典地中海疆域与地理要素精度。 |
| **HGIS de las Indias** 🆕 | 格拉茨大学 / 耶鲁大学 EGC | 学术开放获取（Linked Open Data） | **Tier 2** | **0.93**（拉美殖民期优先） | **1701 – 1808 CE**，波旁时期西属美洲全境 | Shapefile / GeoJSON / WHG (`hgis-indias.net`) | 填补近代美洲殖民行政区划（总督辖区、听政院、省、聚落）的高精度矢量与地名库空白。 |
| **Seshat Equinox Databank** | Seshat / Complexity Science Hub | `CC BY 4.0` | **Tier 1** | **0.92** | 新石器至近现代，全球 400+ 历史政权 | CSV / JSON · Zenodo / Seshat Portal | 提供结构化政权演进周期、都城、人口量级、货币/官僚体制与学术参考文献，补齐 `polities[]` 的 `historicalSummary` 与 `sourceCitation`。 |
| **Al-Thurayya** 🆕 | 莱比锡大学 / 维也纳大学（M. Romanov 等） | 开源学术项目（GitHub 开放 + 学术署名） | **Tier 2** | **0.91**（伊斯兰世界优先） | **约 600 – 1300 CE**，早中期伊斯兰世界（中东、北非、中亚、安达卢西亚） | GeoJSON / JSON · GitHub (`althurayya/althurayya.github.io`) | 基于 Georgette Cornu 经典地图集构建的早中期伊斯兰地理志与区域拓扑，弥补哈里发国与中亚绿洲政区精细度不足。 |
| **Cliopatria (Seshat)** | Seshat Global History Databank | `CC BY 4.0` | **Tier 1** | **0.90**（全球通史主座） | **3400 BCE – 2024 CE**，全球数千政权 | GeoJSON (`cliopatria.geojson.zip`) · Zenodo DOI `10.5281/zenodo.13363121` | **全球多文明跨时段统一主基座**：自带 `FromYear`/`ToYear`、政权层级与 Seshat ID，与 `polityGroupId` 天然契合；在无 CHGIS/CShapes/MAPS 精修覆盖的地区承担主数据源。 |
| **Wikidata + Wikimedia Commons** | Wikimedia Foundation | `CC0 1.0`（Commons 筛选 `CC0`/`PD`/`CC BY-SA`） | **Tier 1** | **0.88** | 全球全时段 | SPARQL Endpoint / JSON Dump (`wikidata.org`) | 补齐 **中/英/德三语标准译名（`nameI18n`）**、都城坐标（`P36`+`P625`）、前继/后继政权链（`P155`/`P156` -> `polityGroupId`）、历史旗帜矢量（`P41`）。 |
| **Pleiades Gazetteer** | NYU ISAW / UNC AWMC | `CC BY 3.0` / `CC BY-SA` | **Tier 1** | **0.86** | 古代地中海、近东、北非与欧洲（约 3000 BCE – 640 CE） | JSON / GeoJSON / CSV (`pleiades.stoa.org`) | 高精度古代城邦、行省、港口与要塞坐标词表，附古代地名与时间段元数据。 |
| **DARE (Digital Atlas of the Roman Empire)** | Lund Univ. / Univ. of Gothenburg | `CC BY-SA 3.0 / 4.0` | **Tier 1** | **0.85** | 罗马帝国及周边古典世界 | GeoJSON / 矢量服务 | 与 Pleiades 深度互链，非营利开源架构下可直接纳入古典地中海核验与精修。 |
| **World Historical Gazetteer (WHG)** | University of Pittsburgh / 国际合作 | 平台索引 `CC BY 4.0`（单源含 `CC BY` / `CC BY-NC`） | **Tier 1–2** | **0.85** | 全球历史地名与时空聚落 | Linked Places Format (JSON-LD/GeoJSON) / REST API (`whgazetteer.org`) | 跨数据源地名消歧（Reconciliation）与坐标回填中枢；非营利下不再剔除 `CC BY-NC` 学术子集，显著提高历史地名召回率。 |
| **OpenStreetMap (OSM)** | OpenStreetMap Contributors | `ODbL 1.0` | **Tier 1** | **底座必备** | 现代全球行政边界 (`admin_level=2..8`) | Nominatim / Overpass + `data/cache/osm_lock.json` | 承担 Clio Atlas 高精度海岸线消缝与稳定行政单元底座；所有历史多边形均经空间叠置映射到 `osmIds`。 |
| **OpenHistoricalMap (OHM)** | OpenHistoricalMap 社区 | `CC0 1.0` | **Tier 1** | **0.82** | 跨时代全球历史行政区与历史实体 | OSM XML / PBF / Overpass (`openhistoricalmap.org`) | 与 OSM 标签体系同源（`start_date`/`end_date`），适合补充细分历史疆界与近代行政演变。 |
| **`aourednik/historical-basemaps`** 🆕⬆️ | André Ourednik / 开源社区 | `GPL-3.0` | **Tier 1** | **0.72**（宏观快照补全） | **123,000 BCE – 2010 CE**，全球深时文化圈与政权快照 | GeoJSON · GitHub (`aourednik/historical-basemaps`) | 非营利开源项目直接解禁！适合作为史前文化圈（适配 `boundaryMode: "unbounded"`）及 Cliopatria 空白年份的宏观参考快照与兜底补全。 |

---

### 2.2 历史人口密度与城市化（`populationNodes[]`）

| 数据源 | 维护机构 / 论文 | 许可协议 | 合规层级 | 默认权重 | 时空覆盖范围 | 数据格式与获取方式 | ETL 映射要点 |
| :--- | :--- | :--- | :---: | :---: | :--- | :--- | :--- |
| **Hanson (2016) OXREP Roman Cities** 🆕⬆️ | Oxford Roman Economy Project / Harvard MAPS | 学术开放 / MAPS 衍生库 `CC BY-NC-SA` | **Tier 2** | **0.96**（罗马优先） | **约 100 BCE – 300 CE**，罗马帝国 1,388 座城市 | CSV / XLSX (`oxrep.classics.ox.ac.uk` / Harvard MAPS) | **正式解锁**：含城市建成区面积、人口估算、公共建筑与行政等级，直接换算精确 `personsPerKm2` 关键帧，在罗马时期权重高于 HYDE 与 Reba。 |
| **Buringh (2021) European Urban Population** 🆕 | E. Buringh / *Research Data Journal* / DANS | `CC BY 4.0` | **Tier 1** | **0.95**（欧洲中古/近代优先） | **700 – 2000 CE**，欧洲数千座城市百年序列 | CSV / XLSX · DANS / Zenodo | 极高完整度的欧洲中世纪至现代城市人口时间序列，大幅提升欧洲 `populationNodes[]` 在 700–1800 CE 的精度。 |
| **CHGIS v6 历代聚落与人口锚点** 🆕 | 哈佛大学 / 复旦大学 | 学术非商（禁原样再分发） | **Tier 3** | **0.94**（中国历代优先） | **221 BCE – 1911 CE**，中国历代州府县治与人口分布 | CSV / Shapefile · Harvard Dataverse | 结合史志户口数据与治所坐标，生成中国历代都城与区域核心带的多瓣 `thermalSubZones` 派生热力节点。 |
| **Clio Infra + Maddison Project Database 2023** 🆕 | IISH / 格罗宁根大学 GGDC | 开放学术 / `CC BY 4.0` | **Tier 1–2** | **0.92**（宏观总量校准） | **1 CE – 2022 CE**（Clio Infra 侧重近 500 年），全球城市化率与国家人口 | CSV / XLSX (`clio-infra.eu` · `ggdc.net/maddison`) | 用于全球区域人口总量校准、城市化率校验及权威 `estimatedTotalNote` 生成。 |
| **Reba, Reitsma & Seto (2016)** | Yale / *Nature Scientific Data* (DOI `10.1038/sdata.2016.34`) | `CC BY 4.0` | **Tier 1** | **0.90**（全球城市主座） | **3700 BCE – 2000 CE**，全球 6,000 年历史城市人口 | CSV · NASA SEDAC / Figshare / Zenodo | 全球长时段城市点主基座（整合 Chandler & Modelski），在无 OXREP/Buringh 覆盖地区提供核心城市人口序列。 |
| **HYDE 3.3** | PBL Netherlands / Utrecht Univ. | `CC BY 4.0` | **Tier 1** | **0.86**（全球栅格基座） | **10,000 BCE – 2023 CE**，全球 5 弧分（~10 km）栅格 | NetCDF / ASCII Grid (`popd_`, `uopp_`) · DANS / Zenodo | 离线高密度聚类生成乡村与流域人口走廊，与城市点数据融合消除单点孤岛感。 |
| **Our World in Data (OWID) 历史人口** | OWID | `CC BY 4.0` | **Tier 1** | **0.85** | 10,000 BCE – 现今 | CSV / JSON · GitHub (`owid/owid-datasets`) | 辅助宏区域长序列校验与可读注释生成。 |

---

### 2.3 历史海陆交通与商贸网络（`transportRoutes[]`）

| 数据源 | 维护机构 / 论文 | 许可协议 | 合规层级 | 默认权重 | 时空覆盖范围 | 数据格式与获取方式 | ETL 映射要点 |
| :--- | :--- | :--- | :---: | :---: | :--- | :--- | :--- |
| **Itiner-e (Roads of the Roman Empire, 2025)** | Aarhus Univ. / *Nature Scientific Data* | `CC BY 4.0` | **Tier 1** | **0.98**（罗马陆路最高） | 罗马帝国鼎盛期（约 150 CE），近 30 万公里道路 | GeoJSON / GeoPackage · Zenodo DOI `10.5281/zenodo.17122148` | 按主干道级别（Main Roads）做 Douglas-Peucker 抽稀写入 `routeType: "overland"`。 |
| **ORBIS (Stanford Geospatial Network Model)** 🆕⬆️ | 斯坦福大学 (W. Scheidel & E. Meeks) | `CC BY-NC 3.0`（数据/底图）/ MIT（代码） | **Tier 2** | **0.95**（罗马海陆与运量） | 约 200 CE，罗马帝国 632 个枢纽、海陆河航线与季节航行成本 | CSV / GeoJSON / GitHub (`orbis.stanford.edu`) | **正式解锁**：直接提取罗马地中海核心海运主航线（`maritime`）、内河航线与季节性航运频次权重，补齐 Itiner-e 缺少海运与流量估算的短板。 |
| **OWTRAD (Old World Trade Routes)** 🆕⬆️ | T. M. Ciolek / WHG | `CC BY-NC 2.5` | **Tier 2** | **0.94**（欧亚非商路主座） | **10,000 BCE – 1820 CE**，欧亚非丝绸之路、香料之路、撒哈拉商道等 | KML / CSV / JSON-LD (`whgazetteer.org`) | **正式解锁**：欧亚非长时段传统商路最全节点与干线骨架，直接映射陆上商道与驿站节点，并保留 `CC BY-NC 2.5` 署名传递。 |
| **CLIWOC (1750–1850 全球海洋航海日志)** 🆕 | 欧盟项目 / KNMI / PANGAEA | `CC0` / 开放科学数据 | **Tier 1** | **0.93**（大航海实测航道） | **1750 – 1850 CE**，28 万+ 条英/荷/法/西帆船实测航迹 | TSV / GeoPackage / CSV · PANGAEA / HistoricalClimatology | 基于真实船长航海日志聚合出风帆时代跨大西洋、好望角与印度洋真实高频航道及年航次密度（`usageKeyframes`），天然满足防穿陆约束。 |
| **Al-Thurayya 伊斯兰驿道网** 🆕 | 莱比锡大学 / 维也纳大学 | 开源学术项目（GitHub） | **Tier 2** | **0.92**（伊斯兰商路优先） | **约 600 – 1300 CE**，巴格达至中亚/北非/波斯湾古典驿道 | GeoJSON · GitHub (`althurayya`) | 高精度补充阿拔斯、倭马亚及中亚绿洲陆海商贸干线。 |
| **Harvard MAPS 中世纪水陆商路** 🆕 | 哈佛大学 SoHP | 学术与公众教育免费开放 | **Tier 2** | **0.91**（欧洲中世纪优先） | 中世纪欧洲与地中海（汉萨同盟、威尼斯/热那亚航线、朝圣路） | Shapefile · Harvard MAPS | 弥补 500–1500 CE 欧洲内陆商道与地中海/波罗的海航运网络空缺。 |
| **SlaveVoyages（跨大西洋航运档案）** 🆕 | Emory / Rice / Harvard 等高校联盟 | 开放学术数据 / GPL 开源平台 | **Tier 2** | **0.90**（大西洋历史航线） | **1514 – 1866 CE**，3.6 万+ 次跨大西洋与美洲间航次记录 | CSV / REST API (`slavevoyages.org`) | 用于客观呈现近代早期大西洋三角贸易航线与年度航次量级（附严谨历史注释与史料引用）。 |
| **OpenHistoricalMap (OHM) 历史干线** | OHM 社区 | `CC0 1.0` | **Tier 1** | **0.82** | 跨时代全球（大运河、近代铁路、苏伊士/巴拿马运河） | Overpass / PBF | 补充运河水系、近代早期铁路与现代海运干线。 |
| **Pleiades + Natural Earth 海洋 A\* 路由合成** | Pleiades / Natural Earth | `CC BY 3.0` + `PD` | **Tier 1** | **0.80**（防穿陆兜底） | 古代至近代所有海运航线 | 离线寻路管线 | 作为所有外部海运航线的防穿陆校验与公海样条修复器。 |

---

### 2.4 夜间光强与前工业人类照明代理（`nightLightNodes[]`）

| 数据源 | 维护机构 / 论文 | 许可协议 | 合规层级 | 默认权重 | 时空覆盖范围 | 数据格式与获取方式 | ETL 映射要点 |
| :--- | :--- | :--- | :---: | :---: | :--- | :--- | :--- |
| **NASA Black Marble / VIIRS DNB** | NASA Earthdata / NOAA | `Public Domain` | **Tier 1** | **0.98**（2012+ 优先） | **2012 – 现今**，500m 高分辨率全球夜光 | HDF5 / GeoTIFF | 现代高精度城市灯光、工业带与港口光源首选。 |
| **Harmonized Global NTL (Li et al., 2020)** | *Nature Scientific Data* (DOI `10.1038/s41597-020-0510-y`) | `CC BY 4.0` | **Tier 1** | **0.95**（1992–2011 优先） | **1992 – 2021+ CE**，一致化 DMSP-OLS + VIIRS 序列 | GeoTIFF · Figshare | 衔接 1992–2011 卫星夜光序列并生成归一化 `intensityKeyframes` (`0..1`)。 |
| **多源加权前工业照明代理模型** ⬆️ | Clio Atlas 离线确定性模型（融合 **OXREP + Buringh + CHGIS + Reba + Harvard MAPS + Pleiades**） | 继承 Tier 1–3 非商署名 | **Tier 1–3** | **0.85** | **3700 BCE – 1991 CE** | 离线派生脚本 | 依托新增的高精度区域城市、古代灯塔（`harbor_beacon`）、罗马/中国古矿冶中心（`smelting_furnace`）与圣所（`sanctuary_flame`）构建可复现定量代理，并在 `description` 透明标明估算依据。 |

---

### 2.5 物种记述与历史生物多样性（`speciesDiscoveries[]`）

| 数据源 | 维护机构 / 平台 | 许可协议 | 合规层级 | 默认权重 | 时空覆盖范围 | 数据格式与获取方式 | ETL 映射要点 |
| :--- | :--- | :--- | :---: | :---: | :--- | :--- | :--- |
| **Catalogue of Life (CoL)** | Species 2000 / ITIS | `CC BY 4.0` | **Tier 1** | **0.96** | **1735 CE – 现今**，200 万+ 权威物种名录 | ColDP / REST API (`api.checklistbank.org`) | 提供标准学名 `scientificName`、定名者 `discovererEn`、首次发表年份与界门归属。 |
| **GBIF 全量库（放开 `CC BY-NC 4.0`）** ⬆️ | GBIF Secretariat | `CC0` · `CC BY 4.0` · **`CC BY-NC 4.0`** | **Tier 1–2** | **0.95** | 18 世纪至今，全球自然史博物馆历史模式标本 | REST API / DwC-A (`api.gbif.org`) | **放开 `CC BY-NC` 过滤**：大幅提升大量欧美博物馆/植物园历史模式标本（`HOLOTYPE`/`SYNTYPE`）的真实发现地坐标 `coords` 覆盖率。 |
| **Perseus Digital Library + ToposText + BHL** 🆕⬆️ | Tufts Univ. / Aikaterini Laskaridis Foundation / BHL | `CC BY-NC-SA` / 非商开放 / `PD` | **Tier 1–2** | **0.95**（前林奈优先） | **`< 1735 CE`**（古典希腊/罗马/近东/中国典籍） | TEI-XML / JSON / API (`perseus.tufts.edu` · `topostext.org` · `biodiversitylibrary.org`) | **前林奈时代核心考据源**：直接检索《植物志》《自然史》《动物志》等原典文本坐标与希腊/拉丁原文词条，严格满足 `< 1735` 原典作者与成书年份校验规则（`classicalSourceName`）。 |
| **POWO / WCVP (Plants of the World Online)** 🆕 | 英国皇家植物园邱园 (RBG Kew) | 非商科研开放 / WCVP `CC BY 3.0` | **Tier 1–2** | **0.94**（植物分布优先） | 全球维管植物分类、原产地与历史引种 | REST API / CSV (`powo.science.kew.org`) | 精准区分物种原产地与历史扩散区域，服务古代作物（小麦、橄榄、丝桑、玉米、马铃薯）跨文明传播标注。 |
| **Paleobiology Database (PBDB)** | PBDB Consortium | `CC BY 4.0` | **Tier 1** | **0.92** | 地质时代与全新世考古动植物化石 | REST API / CSV (`paleobiodb.org/data1.2`) | 补齐史前与全新世人类互动动物群及已灭绝巨型动物记录。 |
| **WoRMS (World Register of Marine Species)** 🆕 | VLIZ / 国际海洋生物专家网 | 文本 `CC BY` · 图像 `CC BY-NC-SA` | **Tier 1–2** | **0.92**（海洋物种优先） | 全球海洋物种权威分类与首次发表年份 | REST API (`marinespecies.org`) | 补齐历史海洋物种（如地中海骨螺、大西洋鳕鱼、斯特拉大海牛）权威分类与发现记录（按需查询，不整库镜像）。 |
| **IUCN Red List API** 🆕 | 世界自然保护联盟 (IUCN) | 非商科研/保护免费（需 Token，禁整库再分发） | **Tier 3** | **0.86**（状态补充） | 近现代灭绝与极危物种时空状态 | REST API (`api.iucnredlist.org`) | 仅按需补充历史上灭绝物种（如渡渡鸟、旅鸽、袋狼）的灭绝年代与保护状态摘要。 |

---

### 2.6 伤亡浩劫、瘟疫、战乱与自然灾害（`mortalityCatastrophes[]`）

| 数据源 | 维护机构 / 论文 | 许可协议 | 合规层级 | 默认权重 | 时空覆盖范围 | 数据格式与获取方式 | ETL 映射要点 |
| :--- | :--- | :--- | :---: | :---: | :--- | :--- | :--- |
| **NOAA NCEI Significant Earthquakes & Volcanoes** | 美国国家环境信息中心 (NOAA) | `Public Domain` | **Tier 1** | **0.96** | **2150 BCE – 现今**，全球重大地震与火山 | JSON API / TSV (`ngdc.noaa.gov/hazel`) | 精确经纬度、起止年份、估计伤亡与文献出处。 |
| **Smithsonian GVP (Volcanoes of the World)** 🆕 | 史密森学会全球火山项目 | 开放科学数据 / `CC0` 分发（须署名） | **Tier 1** | **0.95** | **全新世（近 11,700 年）**全球火山喷发（含 VEI 指数） | CSV / GeoJSON (`volcano.si.edu`) | 补齐锡拉（圣托里尼）、维苏威、坦博拉等历史重大火山灾难事件与坐标。 |
| **UCDP GED** | Uppsala Univ. | `CC BY 4.0` | **Tier 1** | **0.95**（1989+ 冲突优先） | **1989 – 现今**，全球地理编码武装冲突 | JSON API / GeoJSON (`ucdpapi.pcr.uu.se`) | 现代冲突精确坐标与伤亡估计，聚类生成 `causeCategory: "warfare"`。 |
| **EM-DAT (Emergency Events Database)** 🆕 | CRED (UCLouvain) | 非商/学术免费注册（禁商用与原库再分发） | **Tier 3** | **0.94**（1900+ 灾害/瘟疫优先） | **1900 – 现今**，全球自然灾害、饥荒与流行病 | CSV / XLSX (`public.emdat.be`) | 补齐 20 世纪至今重大饥荒（`siege_famine`）、流感/流行病（`plague`）与极端灾害伤亡；离线聚合为派生摘要节点。 |
| **Digitizing Historical Plague + Harvard MAPS 瘟疫层** ⬆️ | WSL (Büntgen & Ginzler) / 哈佛 MAPS | 开放学术数据 / 非商科研开放 | **Tier 1–2** | **0.94**（历史鼠疫优先） | **541 – 1900s CE**（查士丁尼瘟疫至黑死病及近代鼠疫） | CSV / GeoPackage / Shapefile (`envidat.ch` · `maps.harvard.edu`) | 支撑查士丁尼瘟疫、黑死病与欧亚非鼠疫逐年时空扩散热力聚类及多瓣 `thermalSubZones`。 |
| **Correlates of War (COW)** 🆕 | COW Project | 学术非商开放（禁商用与未授权再分发） | **Tier 3** | **0.93**（1816–1988 战争优先） | **1816 – 现今**，国家间/国内/殖民战争与战死人数 | CSV (`correlatesofwar.org`) | 衔接 19 世纪至冷战末期（如拿破仑战后、克里米亚、南北战争、一战、二战）权威战争伤亡基线。 |
| **Seshat CrisisDB** 🆕 | Seshat / Complexity Science Hub | 开放学术数据 (`CC BY 4.0` 发布集) | **Tier 1** | **0.92**（古代危机与崩溃） | 新石器至近现代，全球主要帝国崩溃、动乱与级联灾变 | CSV / GitHub (`seshatdatabank.info`) | 提供古代王朝崩溃、内战、饥荒与瘟疫级联冲击的结构化史学编年。 |
| **Brecke Conflict Catalog** 🆕 | 佐治亚理工学院 (P. Brecke) | 学术非商开放 | **Tier 2** | **0.90**（1400–1815 战役优先） | **1400 CE – 现今**，全球 3,700+ 场致死 ≥32 人的历史冲突 | CSV / XLSX (`cgeh.nl` / Clio Infra) | 填补 1400–1815 年（三十年战争、明清易代、七年战争、拿破仑战争）的全球定量伤亡空白。 |
| **ACLED** 🆕 | ACLED | 非商/公益免费（EULA 禁商用、**严禁用于 AI 训练**） | **Tier 3** | **0.88**（现代高精补充） | **1997 – 现今**，精细到城镇级政治暴力事件 | API / CSV (`acleddata.com`) | 仅用于地图图层可视化与统计汇总；ETL 强制打标 `noAiTraining: true`，严禁纳入模型微调或原库再分发。 |
| **Wikidata + OWID 古代战乱饥荒编年** | Wikimedia / OWID | `CC0 1.0` / `CC BY 4.0` | **Tier 1** | **0.82** | 1400 CE 之前重大古代战役与大瘟疫 | SPARQL / CSV | 补齐公元前至中世纪史料战役、围城饥荒与安东尼瘟疫等节点。 |

---

### 2.7 历史事件、学术书目与深空任务（`customEvents[]` · `books[]` · `spaceMissions[]`）

| 目标集合 | 数据源 | 许可协议 | 合规层级 | 默认权重 | 覆盖范围与格式 | ETL 映射要点 |
| :--- | :--- | :--- | :---: | :---: | :--- | :--- |
| `customEvents[]` | **CBDB（中国历代人物传记资料库·独立发布版）** 🆕⬆️ | `CC BY-NC-SA 4.0`（仅用独立发布版，不抓超额受限数据） | **Tier 2** | **0.95**（中国史优先） | **7 – 19 世纪（唐至清）**，50 万+ 人物生平、仕途与地理事件 · SQLite / CSV | 聚合历史重大政治/文化人物活动中心与时代事件，配合 CHGIS 坐标生成带史料出处的 `customEvents[]`（遵循 `BY-NC-SA`）。 |
| `customEvents[]` | **Perseus Digital Library + ToposText** 🆕 | `CC BY-NC-SA` / 非商开放 | **Tier 2** | **0.93**（古典世界优先） | 古典希腊、罗马与拜占庭文学/史学地理锚点 · JSON / TEI-XML | 提取希罗多德、修昔底德、塔西佗等经典史著中具明确坐标与年代的历史事件，绑定原典引文。 |
| `customEvents[]` | **Wikidata** (`Q1190554` / `Q178561`) | `CC0 1.0` | **Tier 1** | **0.88**（全球通史主座） | 全球全时段 · SPARQL / JSON Dump | 提取三语标题 `nameI18n`、起止年份、坐标 `coords` 与学术来源，自动生成确定性 `evt_<slug>_<hash8>` 主键。 |
| `books[]` | **OpenAlex** + **Open Library** + **Perseus / CTEXT 文献目录** | `CC0 1.0` / 学术开放 | **Tier 1–2** | **0.95** | 全球学术专著、期刊论文与古典原典目录 · REST API / JSON | 按文明/时代主题检索高引权威专著与原始史料译本，生成 `book_<slug>_<hash8>` 主键与 `startYear`/`endYear` 绑定，服务 AI 侧边栏文献引用。 |
| `spaceMissions[]` | **Jonathan McDowell GCAT** + **NASA NSSDC** | `CC BY` / `Public Domain` | **Tier 1** | **0.98** | **1957 – 现今**，人类全部入轨探测器与深空着陆器 · TSV | 提取发射/抵达年份、`agency`、`targetBodyId` 及月面/火星着陆点 `surfaceBases`。 |

---

## 3. 端到端离线 ETL 接入流水线设计（直连现有架构）

Clio Atlas 已具备完整的多文明护栏、OSM 锁仓、PMTiles + 纪元分片编译与 Cloudflare D1 SQL 索引体系，上游非营利开源与学术数据源按以下确定性流水线沉淀为标准化专题数据集：

```mermaid
flowchart TD
    A["Tier 1–3 非营利开源与学术上游源\n(CHGIS / CShapes / Cliopatria / MAPS / ORBIS / OWTRAD / OXREP / Buringh / HYDE / CBDB / EM-DAT / COW / Wikidata)"] --> B["1. Extract & Non-Profit License Gate\n记录 Tier / 协议 / sourceWeight / redistributionPolicy\n放行 Tier 1–3，阻断 Tier 4；为 Tier 3 标记 derived-summary-only"]
    B --> C["2. Multi-Source Weighted Fusion\n按领域权威权重融合多源冲突\n(如 CHGIS > Cliopatria; OXREP/Buringh > Reba > HYDE; Itiner-e/ORBIS/OWTRAD 互补)"]
    C --> D["3. Transform & Cross-Link\n映射至 atlas_import_bundle.schema.json\n补齐 polityGroupId / 三语 i18n / 确定性 ID / 完整学术署名"]
    D --> E["4. OSM 空间映射与置信度审核\n历史多边形叠置现代 OSM 单元\nnpm run osm:resolve (--interactive / Top-3 复核)"]
    E --> F["5. 零容忍校验与专题沉淀\n外键 polityId + OSM 时空互斥 + sovereigntyPriority\nnpm run data:import -- <file> --dataset <id>"]
    F --> G["6. 持久化几何锁定\nnpm run osm:lock -- --strict\n更新 data/cache/osm_lock.json 与 R2 归档"]
    G --> H["7. 双轨静态产物编译与边缘发布\nnpm run tiles:build (含 data:pack & datasets:index)\nnpm run d1:seed-sql -> Cloudflare D1 & R2/Pages"]
```

### 3.1 历史多边形 -> OSM 行政单元（`osmIds`）双轨映射策略

Clio Atlas 当前的 `territories[]` 严格禁止手写多边形，全部通过规范 `osmIds`（如 `R957707`）做离线消缝编译。将 CHGIS / CShapes / Cliopatria / MAPS / OHM / `historical-basemaps` 的历史多边形接入时，采用**两步自动化映射**：

1. **自动空间覆盖率匹配（Spatial Overlap Matching）**：
   - 将上游政权多边形（按融合权重选定主源）与目标地区的现代 OSM 行政单元（`admin_level=4/5/6`）计算面积交并比（Intersection Area / OSM Unit Area）；
   - 覆盖率 `>= 60%` 的 OSM 行政单元自动归入该历史疆域的 `osmIds`（同时天然实现 Tier 3 数据如 CHGIS 的“派生抽象转换”，不原样暴露原始 Shapefile 几何）；
   - 对无法通过空间网格直接命中的条目，写入 `modernAdminNameEn` + `approxBBox` + `countryCode` + `adminLevel`，交由现有 `npm run osm:resolve -- --interactive` 执行置信度评分与 Top-3 中心点偏差人工复核。
2. **多文明并存与主权冲突治理**：
   - 同一王朝/政权的不同历史阶段统一绑定相同 `polityGroupId`（如 `han_empire`、`roman_principate`、`tang_empire`），确保跨阶段色彩平滑渐变而不串线；
   - 同一时期争议边境或藩属重叠区域（如西域都护府、亚美尼亚缓冲国）若命中相同 `osmId`，在 ETL 阶段根据上游主权层级（`core` / `vassal` / `protectorate`）显式分配不重复的整数 `sovereigntyPriority`（`1..100`），确保通过 `detectOsmSpatiotemporalConflicts` 校验。

### 3.2 非营利合规隔离、防穿陆与多语标准化护栏

- **非营利合规与再分发隔离**：
  - 平台在 `/terms` 与数据集元数据中明确声明 **Non-Profit / Open Educational & Research Use Only**；
  - 凡含 Tier 2（`CC BY-NC` / `CC BY-NC-SA`）来源的数据专题，自动携带对应非商/同协议共享署名清单；
  - 凡含 Tier 3（CHGIS、EM-DAT、COW、ACLED、IUCN）来源的衍生字段，仅以聚合统计/OSM 映射摘要进入渲染与展示层，`/api/data/export` 默认过滤或标记 `derived-summary-only` 限制，且严禁将 ACLED 等受限数据用于 AI 模型训练。
- **海运航线防穿陆**：所有外部导入的 `transportRoutes[routeType="maritime"]`（含 ORBIS、OWTRAD、SlaveVoyages、CLIWOC）须在离线 ETL 阶段通过 Natural Earth 10m 陆地掩膜采样校验，确保 Catmull-Rom 样条 100% 落在公海航道内。
- **三语本地化与主键幂等**：优先从 Wikidata `labels` 自动拉取 `zh` / `en` / `de` 三语字段（仅允许此三语，符合 `dataValidator.ts` 严格约束）；`books[]` 与 `customEvents[]` 缺失 `id` 时由 `parseAndCleanImportJson` 自动生成确定性 `book_<slug>_<hash8>` / `evt_<slug>_<hash8>` 主键，支持反复重跑 ETL 零重复记录。

---

## 4. 后续数据填充路线图（待确认后分批启动）

> **当前节点**：已完成非营利开源数据源权重体系重塑与全量目录更新，**暂不执行任何实际数据导入**。待确认选型与权重后，建议按以下三批节奏推进 ETL 脚本编写与数据沉淀（每批产出独立的 `data/datasets/<id>.json`）：

| 批次 | 文明与时空范围 | 核心上游数据源组合（按权重排序） | 目标验证重点 |
| :--- | :--- | :--- | :--- |
| **Wave 1（欧亚古典并存时代）** | 约 `221 BCE – 220 CE`：秦汉帝国、罗马共和国晚期/元首制（扩充）、安息帝国、贵霜帝国、孔雀/百乘王朝 | **CHGIS v6 (`0.98`)** + **AWMC / Harvard MAPS (`0.94`)** + **Cliopatria (`0.90`)** + **Hanson OXREP (`0.96`)** + **Itiner-e (`0.98`)** + **ORBIS (`0.95`)** + **OWTRAD (`0.94`)** + **Perseus / ToposText (`0.95`)** + Reba / HYDE / Wikidata | 检验东亚 CHGIS + 地中海 OXREP/ORBIS/AWMC 与全球 Cliopatria 的跨源权重融合、跨欧亚丝路连通、`sovereigntyPriority` 边境仲裁及 D1 空间索引性能。 |
| **Wave 2（中古欧亚与伊斯兰/海上网络）** | `500 CE – 1500 CE`：隋唐宋元明早期、拜占庭、倭马亚/阿拔斯哈里发国、蒙古帝国、欧洲中世纪诸王国、印加与阿兹特克 | **CHGIS v6 (`0.98`)** + **Al-Thurayya (`0.91`)** + **Harvard MAPS (`0.94`)** + **Buringh 2021 (`0.95`)** + **CBDB 独立版 (`0.95`)** + **OWTRAD (`0.94`)** + **EnviDat & MAPS 鼠疫库 (`0.94`)** + Cliopatria / Seshat CrisisDB / Brecke (1400+) / OHM | 检验 `data/epochs.json` 500 年自动分桶、多文明中古城邦与伊斯兰驿道融合、CBDB 历史事件联动与黑死病时空热力扩散。 |
| **Wave 3（近代全球化至当代深空）** | `1500 CE – 2026 CE`：大航海时代、西属美洲、近代列强与现代民族国家、工业化人口/夜光与当代深空探索 | **CShapes 2.0 (`0.96`)** + **HGIS de las Indias (`0.93`)** + **CLIWOC (`0.93`)** + **SlaveVoyages (`0.90`)** + **Clio Infra / Maddison 2023 (`0.92`)** + **COW (`0.93`)** + **EM-DAT (`0.94`)** + **GBIF 全量含 NC (`0.95`)** + **POWO (`0.94`)** + Li et al. NTL / NASA Black Marble / UCDP / NOAA / GVP / GCAT | 检验全球高密度数据下 PMTiles 底座 + D1 边缘索引毫秒级响应、Tier 2/3 非营利合规标签与导出隔离护栏，以及 JS 主包恒定体积。 |
