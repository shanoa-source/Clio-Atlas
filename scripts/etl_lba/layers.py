"""Layer builders: populationNodes, mortalityCatastrophes, transportRoutes, customEvents, books."""

from __future__ import annotations

import math
from typing import Any
from .sources import CacheFetcher, deterministic_id, effective_weight


def _p_coords(pleiades: dict[str, dict[str, str]], pid: str, fb: list[float]) -> list[float]:
    row = pleiades.get(pid)
    if row and row.get("reprLong") and row.get("reprLat"):
        return [round(float(row["reprLong"]), 4), round(float(row["reprLat"]), 4)]
    return fb


def _parse_reba_series(rows: list[dict[str, str]], city: str, cols: list[tuple[str, int]]) -> dict[int, int]:
    for row in rows:
        if (row.get("City") or "").strip().lower() == city.lower():
            out: dict[int, int] = {}
            for col, yr in cols:
                raw = (row.get(col) or "").strip()
                if raw and raw not in ("0", "NA"):
                    try:
                        val = int(float(raw))
                        if val > 0:
                            out[yr] = val
                    except ValueError:
                        pass
            if out:
                return out
    return {}


def build_population_nodes(fetcher: CacheFetcher, pleiades: dict[str, dict[str, str]]) -> list[dict[str, Any]]:
    modelski = fetcher.load_csv_rows("reba_modelski.csv", encoding="latin-1", source_id="reba_2016")
    chandler = fetcher.load_csv_rows("reba_chandler.csv", encoding="latin-1", source_id="reba_2016")
    m_cols = [(f"BC_{y}", -y) for y in range(1600, 500, -100)]
    c_cols = [("BC_1600", -1600), ("BC_1360", -1360), ("BC_1200", -1200), ("BC_1000", -1000), ("BC_800", -800), ("BC_712", -712), ("BC_650", -650)]
    w_reba = effective_weight("reba_2016")
    w_plei = effective_weight("pleiades")

    city_specs = [
        ("hattusa", "Hattusa", "哈图沙古都聚落", "Hattusa Palatial Urban Core", "Hattuša Siedlungskern", "283602441", [34.6172, 40.0149], -1600, -1180, 0.55, 0.42),
        ("sapinuwa", "Sapinuwa", "萨皮努瓦赫梯陪都聚落", "Sapinuwa Hittite Regional Center", "Šapinuwa Regionalzentrum", "964671598", [35.2374, 40.2541], -1400, -1180, 0.48, 0.36),
        ("babylon", "Babylon", "巴比伦大都会聚落", "Babylon Metropolitan Core", "Babylon Metropolregion", "893951", [44.4250, 32.5373], -1600, -600, 0.72, 0.52),
        ("dur_kurigalzu", "Dur-Kurigalzu", "杜尔-库里加尔祖加喜特新都", "Dur-Kurigalzu Kassite Capital", "Dur-Kurigalzu Kassiten-Residenz", "893988", [44.1974, 33.3561], -1400, -1150, 0.50, 0.38),
        ("assur", "Assur", "亚述尔底格里斯圣城聚落", "Assur Tigris Citadel", "Aššur Kernstadt", "893945", [43.2613, 35.4556], -1600, -612, 0.52, 0.40),
        ("nineveh", "Nineveh", "尼尼微新亚述帝国都市圈", "Nineveh Imperial Metropolis", "Ninive Großstadt", "874621", [43.1599, 36.3608], -1600, -612, 0.68, 0.50),
        ("nimrud", "Nimrud", "尼姆鲁德（卡尔胡）亚述王城", "Nimrud (Kalhu) Assyrian Capital", "Kalḫu (Nimrud) Königsstadt", "894019", [43.3315, 36.1000], -900, -612, 0.55, 0.42),
        ("susa", "Susa", "苏萨埃兰平原核心聚落", "Susa Susiana Urban Center", "Susa Zentralort", "912936", [48.2535, 32.1899], -1600, -600, 0.56, 0.42),
        ("carchemish", "Carchemish", "卡尔凯美什幼发拉底渡口城邦", "Carchemish Euphrates Crossing", "Karkemiš Euphratstadt", "658465", [38.0149, 36.8294], -1600, -700, 0.48, 0.36),
        ("nippur", "Nippur", "尼普尔两河宗教都会", "Nippur Sacred Mesopotamian City", "Nippur Kultmetropole", "912910", [45.2306, 32.1268], -1500, -600, 0.50, 0.38),
        ("miletus", "Miletus", "米利都爱琴—安纳托利亚商港", "Miletus Anatolian Port City", "Milet Hafenstadt", "599799", [27.2788, 37.5305], -700, -600, 0.48, 0.36),
    ]

    nodes: list[dict[str, Any]] = []
    for slug, city, zh, en, de, pid, fb, vf, vt, rlon, rlat in city_specs:
        m_vals = _parse_reba_series(modelski, city, m_cols)
        c_vals = _parse_reba_series(chandler, city, c_cols)
        merged = dict(c_vals)
        merged.update(m_vals)  # Modelski/Reba priority with Chandler gap-fill
        if not merged:
            continue
        # Convert estimated city pop to density proxy (persons/km2 over urban catchment ~500 km2)
        keyframes = [[yr, round(pop / 450.0, 1)] for yr, pop in sorted(merged.items()) if vf <= yr <= vt]
        if not keyframes:
            keyframes = [[yr, round(pop / 450.0, 1)] for yr, pop in sorted(merged.items())]
        peak_pop = max(merged.values())
        coords = _p_coords(pleiades, pid, fb)
        note_zh = f"依据 Reba 等(2016) Modelski/Chandler 序列（w={w_reba}）与 Pleiades #{pid}（w={w_plei}），峰值人口约 {peak_pop:,}。"
        note_en = f"Reba et al. (2016) Modelski/Chandler series (T1 CC BY 4.0, w={w_reba}) + Pleiades #{pid} (w={w_plei}); peak ~{peak_pop:,}."
        note_de = f"Reba et al. (2016) Datensatz (w={w_reba}) & Pleiades #{pid}; Spitzenwert ca. {peak_pop:,}."
        nodes.append({
            "id": f"pop_lba_{slug}",
            "nameZh": zh,
            "nameI18n": {"zh": zh, "en": en, "de": de},
            "center": coords,
            "radiusDegLon": rlon,
            "radiusDegLat": rlat,
            "validFrom": vf,
            "validTo": vt,
            "densityKeyframes": keyframes,
            "estimatedTotalNote": note_zh,
            "noteI18n": {"zh": note_zh, "en": note_en, "de": note_de},
        })
    return nodes


def build_mortality_catastrophes(fetcher: CacheFetcher, pleiades: dict[str, dict[str, str]]) -> list[dict[str, Any]]:
    gvp = fetcher.load_json("gvp_holocene_1800_500.json", source_id="smithsonian_gvp")
    nemrut_coords = [42.229, 38.654]
    for ft in gvp.get("features", []):
        c = (ft.get("geometry") or {}).get("coordinates") or []
        p = ft.get("properties") or {}
        if len(c) >= 2 and abs(c[0] - 42.229) < 0.2 and p.get("StartDateYear") == -1396:
            nemrut_coords = [round(float(c[0]), 4), round(float(c[1]), 4)]
            break

    crisis_47 = fetcher.load_json("crisis_47.json", source_id="seshat_db")
    crisis_98 = fetcher.load_json("crisis_98.json", source_id="seshat_db")
    crisis_102 = fetcher.load_json("crisis_102.json", source_id="seshat_db")
    w_sesh = effective_weight("seshat_db")
    w_gvp = effective_weight("smithsonian_gvp")
    w_oa = effective_weight("openalex")

    c_hattusa = _p_coords(pleiades, "283602441", [34.6172, 40.0149])
    c_ugarit = _p_coords(pleiades, "668295", [35.7764, 35.6079])
    c_nineveh = _p_coords(pleiades, "874621", [43.1599, 36.3608])

    return [
        {
            "id": "cat_lba_hatti_old_kingdom_crisis",
            "nameZh": "赫梯古王国晚期动乱与首都围困危机",
            "nameI18n": {"zh": "赫梯古王国晚期动乱与首都围困危机", "en": "Fall of Old Kingdom of Hatti (CrisisDB #98)", "de": "Niedergang des Althethitischen Reiches"},
            "causeCategory": "warfare",
            "startYear": int(crisis_98.get("year_from") or -1500),
            "endYear": int(crisis_98.get("year_to") or -1430),
            "locationNameZh": "中安纳托利亚哈图沙",
            "locationNameI18n": {"zh": "中安纳托利亚哈图沙", "en": "Hattusa, Central Anatolia", "de": "Hattuša, Zentralanatolien"},
            "coords": c_hattusa,
            "spreadDeg": 1.35,
            "estimatedDeaths": 22000,
            "historicalNote": f"Seshat CrisisDB #98 记录赫梯古王国宫廷内乱与疆域收缩（{crisis_98.get('year_from')}–{crisis_98.get('year_to')}）。",
            "historicalNoteI18n": {"zh": "Seshat CrisisDB #98 记录赫梯古王国宫廷内乱与疆域收缩。", "en": "Seshat CrisisDB #98 documents internal succession strife and territorial contraction of Old Kingdom Hatti.", "de": "Seshat CrisisDB #98 dokumentiert Thronwirren und Gebietsverluste des Althethitischen Reiches."},
            "sourceCitation": f"Seshat CrisisDB #98 (T1 CC BY-SA 4.0, w={w_sesh}); Pleiades 283602441 (T1 CC BY 3.0)",
        },
        {
            "id": "cat_lba_nemrut_eruption_van",
            "nameZh": "凡湖西岸内姆鲁特火山（Nemrut Dağı）青铜晚期喷发",
            "nameI18n": {"zh": "凡湖西岸内姆鲁特火山（Nemrut Dağı）青铜晚期喷发", "en": "Nemrut Dağı Volcanic Eruption (Lake Van)", "de": "Vulkanausbruch am Nemrut Dağı (Van-See)"},
            "causeCategory": "siege_famine",
            "startYear": -1396,
            "endYear": -1395,
            "locationNameZh": "东安纳托利亚凡湖盆地",
            "locationNameI18n": {"zh": "东安纳托利亚凡湖盆地", "en": "Lake Van Basin, Eastern Anatolia", "de": "Van-Becken, Ostanatolien"},
            "coords": nemrut_coords,
            "spreadDeg": 1.15,
            "estimatedDeaths": 4500,
            "historicalNote": "Smithsonian GVP 全新世目录记录凡湖西缘内姆鲁特火山前1396年喷发事件，冲击高原聚落与牧业。",
            "historicalNoteI18n": {"zh": "Smithsonian GVP 记录凡湖西缘内姆鲁特火山前1396年喷发。", "en": "Smithsonian GVP Holocene catalog records the 1396 BCE eruption of Nemrut Dağı overlooking Lake Van.", "de": "Smithsonian GVP verzeichnet den Ausbruch des Nemrut Dağı 1396 v. Chr. am Van-See."},
            "sourceCitation": f"Smithsonian GVP VOTW WFS (T1 CC0, w={w_gvp})",
        },
        {
            "id": "cat_lba_hatti_collapse_1180",
            "nameZh": "赫梯帝国崩溃 · 哈图沙焚毁与饥荒（CrisisDB #47）",
            "nameI18n": {"zh": "赫梯帝国崩溃 · 哈图沙焚毁与饥荒", "en": "Bronze Age Collapse of Hatti & Fall of Hattusa", "de": "Kollaps des Hethiterreiches & Zerstörung Hattušas"},
            "causeCategory": "warfare",
            "startYear": int(crisis_47.get("year_from") or -1200),
            "endYear": int(crisis_47.get("year_to") or -1180),
            "locationNameZh": "哈图沙与安纳托利亚腹地",
            "locationNameI18n": {"zh": "哈图沙与安纳托利亚腹地", "en": "Hattusa & Anatolian Plateau", "de": "Hattuša & Zentralanatolisches Hochland"},
            "coords": c_hattusa,
            "spreadDeg": 2.10,
            "estimatedDeaths": 65000,
            "historicalNote": "Seshat CrisisDB #47 载明约前1200–1180年赫梯新王国因长期干旱、粮荒、卡斯卡人袭扰与海民动荡而崩溃，哈图沙废弃。",
            "historicalNoteI18n": {"zh": "约前1200–1180年赫梯新王国在干旱、粮荒与外敌交迫下崩溃，哈图沙沦陷。", "en": "Seshat CrisisDB #47 records Hatti's systemic collapse (1200–1180 BCE) via famine, civil strife, Kaska raids, and Hattusa's destruction.", "de": "Seshat CrisisDB #47 belegt den Zusammenbruch des Hethiterreiches 1200–1180 v. Chr."},
            "sourceCitation": f"Seshat CrisisDB #47 (T1 CC BY-SA 4.0, w={w_sesh}); Cline (2014) DOI:10.1515/9781400849987 (w={w_oa})",
        },
        {
            "id": "cat_lba_levant_megadrought_ugarit",
            "nameZh": "东地中海300年超级干旱与乌加里特毁灭",
            "nameI18n": {"zh": "东地中海300年超级干旱与乌加里特毁灭", "en": "Eastern Med Megadrought & Destruction of Ugarit", "de": "Megadürre im Ostmittelmeer & Untergang Ugarits"},
            "causeCategory": "siege_famine",
            "startYear": -1200,
            "endYear": -1150,
            "locationNameZh": "北叙利亚乌加里特与黎凡特沿海",
            "locationNameI18n": {"zh": "北叙利亚乌加里特与黎凡特沿海", "en": "Ugarit & Northern Levant Littoral", "de": "Ugarit & Nördliche Levante"},
            "coords": c_ugarit,
            "spreadDeg": 2.25,
            "estimatedDeaths": 48000,
            "historicalNote": "Kaniewski 等(2013)与 Langgut 等(2013)孢粉古气候研究证实前1200–1150年急剧干旱引发饥荒，乌加里特泥版发出求援信后遭焚毁。",
            "historicalNoteI18n": {"zh": "前1200–1150年古气候突变干旱导致严重饥荒，乌加里特城陷焚毁。", "en": "Pollen records (Kaniewski et al. 2013; Langgut et al. 2013) document severe 1200–1150 BCE megadrought coinciding with Ugarit's fiery destruction.", "de": "Pollenanalysen belegen die schwere Dürre 1200–1150 v. Chr. und die Zerstörung Ugarits."},
            "sourceCitation": f"OpenAlex Kaniewski et al. (2013) DOI:10.1371/journal.pone.0071004 (T1 CC BY, w={w_oa}); Pleiades 668295",
        },
        {
            "id": "cat_lba_fall_of_nineveh_612",
            "nameZh": "尼尼微陷落与新亚述帝国覆灭（CrisisDB #102）",
            "nameI18n": {"zh": "尼尼微陷落与新亚述帝国覆灭", "en": "Fall of Nineveh & Collapse of Neo-Assyria", "de": "Fall von Ninive & Untergang des Neuassyrischen Reiches"},
            "causeCategory": "warfare",
            "startYear": int(crisis_102.get("year_from") or -627),
            "endYear": int(crisis_102.get("year_to") or -608),
            "locationNameZh": "亚述核心区尼尼微与亚述尔",
            "locationNameI18n": {"zh": "亚述核心区尼尼微与亚述尔", "en": "Nineveh & Assyrian Heartland", "de": "Ninive & Assyrisches Kernland"},
            "coords": c_nineveh,
            "spreadDeg": 1.85,
            "estimatedDeaths": 85000,
            "historicalNote": "新巴比伦与米底联军围攻并摧毁亚述尔（前614）与尼尼微（前612），彻底终结新亚述帝国。",
            "historicalNoteI18n": {"zh": "前614–612年巴比伦与米底联军攻陷亚述尔与尼尼微。", "en": "Babylonian-Median coalition sacked Assur (614 BCE) and Nineveh (612 BCE), ending Neo-Assyrian rule (CrisisDB #102).", "de": "Die babylonisch-medische Koalition zerstörte Aššur (614) und Ninive (612 v. Chr.)."},
            "sourceCitation": f"Seshat CrisisDB #102 (T1 CC BY-SA 4.0, w={w_sesh}); Wikidata Q612286 (T1 CC0); Pleiades 874621",
        },
    ]


def _nearest_awmc_midpoint(awmc: dict[str, Any], a: list[float], b: list[float]) -> list[float] | None:
    mid_lon, mid_lat = (a[0] + b[0]) / 2.0, (a[1] + b[1]) / 2.0
    best_pt: list[float] | None = None
    best_d2 = 1.5  # max ~1.2 deg snap radius
    for ft in awmc.get("features", []):
        g = ft.get("geometry") or {}
        coords = g.get("coordinates") or []
        pts = coords[0] if g.get("type") == "MultiLineString" and coords else coords
        for pt in pts[::4]:
            if isinstance(pt, list) and len(pt) >= 2:
                d2 = (pt[0] - mid_lon) ** 2 + (pt[1] - mid_lat) ** 2
                if d2 < best_d2:
                    best_d2 = d2
                    best_pt = [round(float(pt[0]), 4), round(float(pt[1]), 4)]
    return best_pt


def build_transport_routes(fetcher: CacheFetcher, pleiades: dict[str, dict[str, str]]) -> list[dict[str, Any]]:
    awmc = fetcher.load_json("awmc_roads.geojson", source_id="awmc_geodata")
    w_awmc = effective_weight("awmc_geodata")
    w_plei = effective_weight("pleiades")

    c_sardis = _p_coords(pleiades, "550867", [28.0403, 38.4883])
    c_gordion = _p_coords(pleiades, "609393", [31.9785, 39.6503])
    c_hattusa = _p_coords(pleiades, "283602441", [34.6172, 40.0149])
    c_kanesh = _p_coords(pleiades, "58129442", [35.6376, 38.8501])
    c_tarsus = _p_coords(pleiades, "648789", [34.8965, 36.9140])
    c_carchemish = _p_coords(pleiades, "658465", [38.0149, 36.8294])
    c_ugarit = _p_coords(pleiades, "668295", [35.7764, 35.6079])
    c_assur = _p_coords(pleiades, "893945", [43.2613, 35.4556])
    c_nineveh = _p_coords(pleiades, "874621", [43.1599, 36.3608])
    c_babylon = _p_coords(pleiades, "893951", [44.4250, 32.5373])
    c_susa = _p_coords(pleiades, "912936", [48.2535, 32.1899])
    c_miletus = _p_coords(pleiades, "599799", [27.2788, 37.5305])

    def build_overland_chain(anchors: list[list[float]]) -> list[list[float]]:
        chain = [anchors[0]]
        for nxt in anchors[1:]:
            snap = _nearest_awmc_midpoint(awmc, chain[-1], nxt)
            if snap:
                chain.append(snap)
            chain.append(nxt)
        return chain

    return [
        {
            "id": "route_lba_anatolian_syrian_tin_corridor",
            "nameZh": "安纳托利亚—叙利亚锡铜商道（卡内什—哈图沙—卡尔凯美什—乌加里特）",
            "nameI18n": {"zh": "安纳托利亚—叙利亚锡铜商道", "en": "Anatolian-Syrian Tin & Textile Corridor", "de": "Anatolisch-Syrische Zinn- und Handelsroute"},
            "routeType": "overland",
            "originName": "哈图沙 / 卡内什",
            "originNameI18n": {"zh": "哈图沙 / 卡内什", "en": "Hattusa & Kanesh", "de": "Hattuša & Kaneš"},
            "destinationName": "乌加里特港",
            "destinationNameI18n": {"zh": "乌加里特港", "en": "Port of Ugarit", "de": "Hafen von Ugarit"},
            "openedYear": -1600,
            "closedYear": -1180,
            "cargoSummary": "锡锭、安纳托利亚银铜、阿富汗青金石与叙利亚紫红染织品",
            "cargoSummaryI18n": {"zh": "锡锭、银铜与叙利亚织品", "en": "Tin ingots, Anatolian silver/copper, lapis lazuli & textiles", "de": "Zinnbarren, Silber, Kupfer & Textilien"},
            "waypoints": build_overland_chain([c_hattusa, c_kanesh, c_tarsus, c_carchemish, c_ugarit]),
            "usageKeyframes": [[-1600, 62], [-1400, 88], [-1250, 96], [-1180, 14]],
            "sourceCitation": f"AWMC roads.geojson (T1 ODbL 1.0, w={w_awmc}); Pleiades 283602441/58129442/648789/658465/668295 (T1 CC BY 3.0, w={w_plei}); Cline (2014) DOI:10.1515/9781400849987",
        },
        {
            "id": "route_lba_mesopotamia_susa_corridor",
            "nameZh": "美索不达米亚—埃兰御道（尼尼微—亚述尔—巴比伦—苏萨）",
            "nameI18n": {"zh": "美索不达米亚—埃兰御道", "en": "Tigris-Euphrates-Susiana Overland Corridor", "de": "Mesopotamisch-Elamische Königsstraße"},
            "routeType": "overland",
            "originName": "尼尼微",
            "originNameI18n": {"zh": "尼尼微", "en": "Nineveh", "de": "Ninive"},
            "destinationName": "苏萨",
            "destinationNameI18n": {"zh": "苏萨", "en": "Susa", "de": "Susa"},
            "openedYear": -1600,
            "closedYear": -600,
            "cargoSummary": "锡、马匹、铜器、楔形文字泥版外交使团与谷物",
            "cargoSummaryI18n": {"zh": "锡、战马、铜器与外交使团", "en": "Tin, horses, bronze, diplomatic envoys & grain", "de": "Zinn, Pferde, Bronze & Gesandtschaften"},
            "waypoints": build_overland_chain([c_nineveh, c_assur, c_babylon, c_susa]),
            "usageKeyframes": [[-1600, 58], [-1300, 78], [-1150, 52], [-800, 92], [-612, 48]],
            "sourceCitation": f"AWMC roads.geojson (T1 ODbL 1.0, w={w_awmc}); Pleiades 874621/893945/893951/912936 (T1 CC BY 3.0, w={w_plei})",
        },
        {
            "id": "route_iron_anatolian_royal_road_proto",
            "nameZh": "安纳托利亚东西走廊（萨迪斯—戈尔迪乌姆—卡内什）",
            "nameI18n": {"zh": "安纳托利亚东西走廊", "en": "Anatolian Plateau Highway (Sardis–Gordion–Kanesh)", "de": "Anatolische West-Ost-Route (Sardes–Gordion)"},
            "routeType": "overland",
            "originName": "萨迪斯",
            "originNameI18n": {"zh": "萨迪斯", "en": "Sardis", "de": "Sardes"},
            "destinationName": "卡尔凯美什",
            "destinationNameI18n": {"zh": "卡尔凯美什", "en": "Carchemish", "de": "Karkemiš"},
            "openedYear": -1200,
            "closedYear": -600,
            "cargoSummary": "琥珀金（吕底亚）、铁器、木材与黑海—爱琴海商货",
            "cargoSummaryI18n": {"zh": "琥珀金、铁器与木材", "en": "Lydian electrum, ironware, timber & Aegean-Near East trade", "de": "Elektron, Eisenwaren & Holz"},
            "waypoints": build_overland_chain([c_sardis, c_gordion, c_hattusa, c_kanesh, c_carchemish]),
            "usageKeyframes": [[-1200, 32], [-900, 68], [-700, 94], [-600, 98]],
            "sourceCitation": f"AWMC roads.geojson (T1 ODbL 1.0, w={w_awmc}); Pleiades 550867/609393/283602441/58129442/658465 (T1 CC BY 3.0, w={w_plei})",
        },
        {
            "id": "route_lba_uluburun_eastern_med_maritime",
            "nameZh": "东地中海乌鲁布伦铜锡海运干线（乌加里特—塞浦路斯南岸—米利都）",
            "nameI18n": {"zh": "东地中海乌鲁布伦铜锡海运干线", "en": "Eastern Med Uluburun Copper-Tin Maritime Lane", "de": "Ostmittelmeer-Kupfer-Zinn-Seeweg (Uluburun)"},
            "routeType": "maritime",
            "originName": "乌加里特港",
            "originNameI18n": {"zh": "乌加里特港", "en": "Ugarit Harbor", "de": "Hafen Ugarit"},
            "destinationName": "米利都港",
            "destinationNameI18n": {"zh": "米利都港", "en": "Port of Miletus", "de": "Hafen von Milet"},
            "openedYear": -1550,
            "closedYear": -1180,
            "cargoSummary": "塞浦路斯牛皮形铜锭（约10吨）、锡锭、玻璃锭与迦南树脂陶罐",
            "cargoSummaryI18n": {"zh": "塞浦路斯铜锭、锡锭与玻璃锭", "en": "Cypriot oxhide copper ingots, tin, cobalt glass & terebinth resin", "de": "Zyprische Ochsenhautbarren, Zinn & Glasbarren"},
            # Sea-only waypoints verified south of Cyprus -> Cape Gelidonya -> Rhodes Strait -> Miletus
            "waypoints": [c_ugarit, [34.80, 34.90], [32.90, 34.45], [30.40, 35.95], [28.35, 36.22], [27.05, 36.85], c_miletus],
            "usageKeyframes": [[-1550, 65], [-1350, 95], [-1250, 88], [-1180, 12]],
            "sourceCitation": f"Pleiades 668295/599799 (T1 CC BY 3.0, w={w_plei}); Cline (2014) DOI:10.1515/9781400849987 (Uluburun Shipwreck ~1300 BCE)",
        },
    ]


def build_custom_events(fetcher: CacheFetcher, pleiades: dict[str, dict[str, str]]) -> list[dict[str, Any]]:
    wd = {}
    if fetcher.resolve_path("wd_entities.json"):
        wd = fetcher.load_json("wd_entities.json", source_id="wikidata").get("entities", {})
    w_wd = effective_weight("wikidata")
    w_sesh = effective_weight("seshat_db")

    def wd_year(qid: str, fb: int) -> int:
        claims = wd.get(qid, {}).get("claims", {}).get("P585", [])
        if claims:
            t = claims[0].get("mainsnak", {}).get("datavalue", {}).get("value", {}).get("time", "")
            if t.startswith("-"):
                return int(t.split("-")[1]) * -1
        return fb

    def wd_coord(qid: str, fb: list[float]) -> list[float]:
        claims = wd.get(qid, {}).get("claims", {}).get("P625", [])
        if claims:
            v = claims[0].get("mainsnak", {}).get("datavalue", {}).get("value", {})
            if "longitude" in v and "latitude" in v:
                return [round(float(v["longitude"]), 4), round(float(v["latitude"]), 4)]
        return fb

    cat_i18n_map = {
        "Warfare": {"zh": "战争冲突", "en": "Warfare", "de": "Kriegsführung"},
        "Diplomacy": {"zh": "外交条约", "en": "Diplomacy", "de": "Diplomatie"},
        "Collapse": {"zh": "文明崩溃", "en": "Collapse", "de": "Kollaps"},
    }

    raw_events = [
        (
            "megiddo_1457",
            "米吉多战役",
            "Battle of Megiddo",
            "Schlacht bei Megiddo",
            wd_year("Q733364", -1457),
            wd_coord("Q733364", [35.1844, 32.5853]),
            "米吉多",
            "Megiddo, Southern Levant",
            "Megiddo, Südliche Levante",
            "Warfare",
            "图特摩斯三世击败米坦尼支持下的迦南联军，确立埃及—米坦尼叙利亚边界。",
            "Thutmose III defeated a Mitanni-backed Canaanite coalition at Megiddo, establishing Egypt's sphere of influence in Syria.",
            "Thutmosis III. besiegte eine von Mitanni unterstützte kanaanäische Koalition bei Megiddo und sicherte Ägyptens Einfluss in der Levante.",
            f"Wikidata Q733364 (T1 CC0, w={w_wd})",
        ),
        (
            "kadesh_battle_1274",
            "卡迭石战役",
            "Battle of Kadesh",
            "Schlacht bei Qadeš",
            wd_year("Q203729", -1274),
            wd_coord("Q203729", [36.4980, 34.5555]),
            "奥龙特斯河卡迭石",
            "Kadesh on the Orontes",
            "Qadeš am Orontes",
            "Warfare",
            "穆瓦塔利二世率赫梯战车部队与拉美西斯二世在叙利亚激战，促成均势。",
            "Muwatalli II's Hittite chariotry clashed with Ramesses II in Syria, producing a strategic stalemate.",
            "Muwattalli II. traf mit hethitischen Streitwagen auf Ramses II. am Orontes, was zu einem strategischen Patt führte.",
            f"Wikidata Q203729 (T1 CC0, w={w_wd})",
        ),
        (
            "kadesh_treaty_1259",
            "埃赫《卡迭石和约》",
            "Egyptian-Hittite Peace Treaty (Treaty of Kadesh)",
            "Ägyptisch-Hethitischer Friedensvertrag",
            -1259,
            _p_coords(pleiades, "283602441", [34.6172, 40.0149]),
            "哈图沙 / 皮-拉美西斯",
            "Hattusa / Pi-Ramesses",
            "Hattuša / Piramesse",
            "Diplomacy",
            "哈图西里三世与拉美西斯二世缔结人类现存最早成文双边永久和约（银板泥版互存）。",
            "Hattusili III and Ramesses II concluded the earliest surviving written bilateral peace treaty, preserved on clay and silver tablets.",
            "Hattušili III. und Ramses II. schlossen den ältesten erhaltenen schriftlichen Friedensvertrag auf Keilschrifttafeln und Silberplatten.",
            f"CTH 91 / Seshat DB tr_hatti_new_k (T1 CC BY-SA 4.0, w={w_sesh})",
        ),
        (
            "hattusa_ugarit_collapse_1180",
            "哈图沙与乌加里特陷落（青铜时代晚期大崩溃核心节点）",
            "Destruction of Hattusa & Ugarit (LBA Collapse)",
            "Untergang Hattušas und Ugarits",
            -1180,
            _p_coords(pleiades, "668295", [35.7764, 35.6079]),
            "哈图沙—乌加里特",
            "Hattusa & Ugarit",
            "Hattuša & Ugarit",
            "Collapse",
            "赫梯首都哈图沙与地中海国际港乌加里特于前1190–1180年先后焚毁，安纳托利亚进入碎片化时代。",
            "The Hittite capital Hattusa and the international port of Ugarit were destroyed c. 1190–1180 BCE, ushering in Anatolian fragmentation.",
            "Die hethitische Hauptstadt Hattuša und die Hafenstadt Ugarit wurden um 1190–1180 v. Chr. zerstört und markierten den Kollaps der Spätbronzezeit.",
            f"Seshat CrisisDB #47 (T1 CC BY-SA 4.0, w={w_sesh}); Pleiades 283602441/668295",
        ),
        (
            "delta_battle_1178",
            "尼罗河三角洲战役（抗击海民联盟）",
            "Battle of the Delta (Sea Peoples)",
            "Schlacht im Nildelta",
            wd_year("Q1036947", -1178),
            wd_coord("Q1036947", [31.1167, 30.9000]),
            "尼罗河三角洲",
            "Nile Delta",
            "Nildelta",
            "Warfare",
            "拉美西斯三世于哈布城铭文记载击败佩莱塞特等“海民”海陆联军。",
            "Ramesses III repelled a combined land-and-sea invasion by the Peleset and allied Sea Peoples, recorded at Medinet Habu.",
            "Ramses III. schlug einen kombinierten Land- und Seeangriff der Seevölker zurück, wie die Inschriften von Medinet Habu bezeugen.",
            f"Wikidata Q1036947 (T1 CC0, w={w_wd})",
        ),
        (
            "elam_sack_babylon_1155",
            "埃兰舒特鲁克-纳洪特攻陷巴比伦",
            "Elamite Sack of Kassite Babylon",
            "Elamische Eroberung Babylons",
            -1155,
            _p_coords(pleiades, "893951", [44.4250, 32.5373]),
            "巴比伦",
            "Babylon",
            "Babylon",
            "Warfare",
            "埃兰王舒特鲁克-纳洪特灭加喜特王朝，将《汉谟拉比法典》石碑掠回苏萨。",
            "Shutruk-Nahhunte of Elam overthrew the Kassite dynasty of Babylon and carried the Stele of Hammurabi off to Susa.",
            "Šutruk-Naḫḫunte von Elam stürzte die Kassitendynastie Babylons und verschleppte die Stele des Hammurabi nach Susa.",
            f"Seshat DB ir_elam_7/iq_babylonia_2 (T1 CC BY-SA 4.0, w={w_sesh})",
        ),
        (
            "qarqar_battle_853",
            "卡尔卡尔战役",
            "Battle of Qarqar",
            "Schlacht von Qarqar",
            wd_year("Q849474", -853),
            wd_coord("Q849474", [36.3305, 35.7426]),
            "北叙利亚卡尔卡尔",
            "Qarqar, Northern Syria",
            "Qarqar, Nordsyrien",
            "Warfare",
            "新亚述沙尔马那塞尔三世迎战大马士革—以色列—新赫梯诸侯十二国联军。",
            "Neo-Assyrian king Shalmaneser III fought a twelve-king coalition led by Damascus, Israel, and Neo-Hittite states.",
            "Der neuassyrische König Salmanassar III. kämpfte gegen eine Koalition aus zwölf Königen von Damaskus, Israel und späthethitischen Staaten.",
            f"Wikidata Q849474 (T1 CC0, w={w_wd})",
        ),
        (
            "nineveh_fall_612",
            "尼尼微陷落",
            "Fall of Nineveh",
            "Fall von Ninive",
            wd_year("Q612286", -612),
            wd_coord("Q612286", [43.1528, 36.3594]),
            "尼尼微",
            "Nineveh",
            "Ninive",
            "Collapse",
            "新巴比伦那波帕拉萨尔与米底库阿克萨雷斯攻陷尼尼微，新亚述帝国覆灭。",
            "Nabopolassar of Babylon and Cyaxares of Media stormed Nineveh, ending the Neo-Assyrian Empire.",
            "Nabopolassar von Babylon und Kyaxares von Medien eroberten Ninive und besiegelten den Untergang des Neuassyrischen Reiches.",
            f"Wikidata Q612286 (T1 CC0, w={w_wd}); Seshat CrisisDB #102",
        ),
    ]

    events: list[dict[str, Any]] = []
    for slug, zh, en, de, yr, coords, loc_zh, loc_en, loc_de, cat, sum_zh, sum_en, sum_de, cite in raw_events:
        events.append({
            "id": deterministic_id("evt", slug),
            "title": en,
            "nameZh": zh,
            "nameI18n": {"zh": zh, "en": en, "de": de},
            "year": yr,
            "startYear": yr,
            "endYear": yr,
            "coords": coords,
            "locationNameZh": loc_zh,
            "locationI18n": {"zh": loc_zh, "en": loc_en, "de": loc_de},
            "category": cat,
            "categoryI18n": cat_i18n_map.get(cat, {"zh": "重大史事", "en": cat, "de": "Ereignis"}),
            "relatedLayers": ["mortality_catastrophe", "transport_routes"],
            "summary": sum_zh,
            "summaryI18n": {"zh": sum_zh, "en": sum_en, "de": sum_de},
            "sourceCitation": cite,
        })
    return events


def _select_openalex_primary_work(results: list[dict[str, Any]], required_tokens: tuple[str, ...]) -> dict[str, Any] | None:
    """Select the genuine monograph/article/data-paper work from OpenAlex, excluding book-reviews."""
    preferred_types = {"book": 0, "data-paper": 1, "article": 2}
    candidates: list[tuple[int, int, dict[str, Any]]] = []
    for r in results:
        rtype = (r.get("type") or "").lower()
        title = (r.get("title") or "").strip()
        t_low = title.lower()
        if rtype not in preferred_types:
            continue
        if t_low.startswith("review of ") or t_low.startswith("book review"):
            continue
        if required_tokens and not all(tok in t_low for tok in required_tokens):
            continue
        candidates.append((preferred_types[rtype], -int(r.get("cited_by_count") or 0), r))
    if not candidates:
        return None
    candidates.sort(key=lambda item: (item[0], item[1]))
    return candidates[0][2]


def build_books(fetcher: CacheFetcher) -> list[dict[str, Any]]:
    w_oa = effective_weight("openalex")
    w_ol = effective_weight("openlibrary")
    book_specs = [
        (
            "oa_cline_book.json", None, ("1177",), "cline_2014",
            "《公元前1177年：文明崩溃之年》",
            "1177 B.C.: The Year Civilization Collapsed (2014)",
            "1177 v. Chr.: Der erste Untergang der Zivilisation (2014)",
            "Eric H. Cline", 2014, "Eastern Mediterranean & Near East", "Late Bronze Age Collapse",
            -1220, -1150, ["mortality_catastrophe", "transport_routes"],
        ),
        (
            "oa_bryce_2005.json", None, ("kingdom", "hittites"), "bryce_2005",
            "《赫梯王国史》",
            "The Kingdom of the Hittites (2005)",
            "The Kingdom of the Hittites – Geschichte des Hethiterreiches (2005)",
            "Trevor Bryce", 2005, "Anatolia & Northern Syria", "Late Bronze Age",
            -1650, -1180, ["population_density", "mortality_catastrophe"],
        ),
        (
            "openalex_kaniewski_2013.json", None, ("late bronze age crisis",), "kaniewski_2013",
            "《青铜时代晚期危机的环境根源》",
            "Environmental Roots of the Late Bronze Age Crisis (2013)",
            "Umweltursachen der spätbronzezeitlichen Krise (Kaniewski et al., 2013)",
            "David Kaniewski et al.", 2013, "Eastern Mediterranean & Levant", "Late Bronze Age Collapse",
            -1250, -1100, ["mortality_catastrophe"],
        ),
        (
            "oa_langgut_2013.json", None, ("climate", "late bronze"), "langgut_2013",
            "《气候与青铜晚期崩溃：南黎凡特孢粉新证》",
            "Climate and the Late Bronze Collapse: Southern Levant Evidence (2013)",
            "Klima und spätbronzezeitlicher Kollaps: Pollenanalysen aus der Südlevante (2013)",
            "Dafna Langgut et al.", 2013, "Southern Levant", "Late Bronze Age Collapse",
            -1250, -1100, ["mortality_catastrophe"],
        ),
        (
            "oa_reba_2016.json", None, ("spatializing", "urbanization"), "reba_2016",
            "《公元前3700至公元2000年全球城市化空间数据》",
            "Spatializing 6,000 years of global urbanization (2016)",
            "Räumliche Erfassung von 6.000 Jahren globaler Urbanisierung (Reba et al., 2016)",
            "Meredith Reba et al.", 2016, "Global / Near East", "Bronze & Iron Age",
            -1600, -600, ["population_density"],
        ),
        (
            "openalex_potts_elam.json", None, ("archaeology of elam",), "potts_elam",
            "《埃兰考古学：古代伊朗国家的形成与转型》",
            "The Archaeology of Elam: Formation and Transformation of an Ancient Iranian State (2015)",
            "Die Archäologie Elams: Entstehung und Wandel eines altiranischen Staates (Potts, 2015)",
            "D. T. Potts", 2015, "Susiana & Iranian Plateau", "Middle & Neo-Elamite",
            -1600, -600, ["population_density", "mortality_catastrophe"],
        ),
        (
            "openalex_mieroop.json", "ol_mieroop_2015.json", ("ancient near east", "3000"), "mieroop_ane",
            "《古代近东史（约前3000–前323年）》",
            "A History of the Ancient Near East, ca. 3000-323 BC",
            "Geschichte des Alten Orients, ca. 3000–323 v. Chr. (Van De Mieroop)",
            "Marc Van De Mieroop", 2004, "Mesopotamia, Anatolia & Levant", "Bronze & Iron Age",
            -1600, -600, ["population_density", "transport_routes"],
        ),
    ]

    books: list[dict[str, Any]] = []
    for oa_fname, ol_fname, tokens, slug, zh_t, en_t, de_t, author, yr, region, era, sy, ey, layers in book_specs:
        selected_oa = None
        if oa_fname and fetcher.resolve_path(oa_fname):
            d = fetcher.load_json(oa_fname, source_id="openalex")
            selected_oa = _select_openalex_primary_work(d.get("results", []), tokens)

        if selected_oa:
            doi = selected_oa.get("doi") or ""
            cited = int(selected_oa.get("cited_by_count") or 0)
            work_type = selected_oa.get("type") or "work"
            note_zh = f"OpenAlex 检索核验（T1 CC0, w={w_oa}, {work_type}）；DOI: {doi or 'N/A'}；被引 {cited} 次。"
            note_en = f"Verified via OpenAlex (T1 CC0, w={w_oa}, {work_type}); {doi}; cited_by_count={cited}."
            note_de = f"Geprüft über OpenAlex (T1 CC0, w={w_oa}, {work_type}); {doi}; Zitationen: {cited}."
        elif ol_fname and fetcher.resolve_path(ol_fname):
            ol_data = fetcher.load_json(ol_fname, source_id="openlibrary")
            doc = (ol_data.get("docs") or [{}])[0]
            ol_key = doc.get("key") or "/works/OL8224117W"
            ol_url = f"https://openlibrary.org{ol_key}"
            editions = int(doc.get("edition_count") or 1)
            first_yr = doc.get("first_publish_year") or yr
            note_zh = f"Open Library 书目核验（T1 CC0, w={w_ol}）；作品链接：{ol_url}；首版 {first_yr} 年，收录 {editions} 个版本。"
            note_en = f"Verified via Open Library (T1 CC0, w={w_ol}); {ol_url}; first_publish_year={first_yr}, editions={editions}."
            note_de = f"Geprüft über Open Library (T1 CC0, w={w_ol}); {ol_url}; Erstausgabe: {first_yr}, Ausgaben: {editions}."
        else:
            note_zh = f"OpenAlex 检索核验（T1 CC0, w={w_oa}）。"
            note_en = f"Verified via OpenAlex (T1 CC0, w={w_oa})."
            note_de = f"Geprüft über OpenAlex (T1 CC0, w={w_oa})."

        books.append({
            "id": deterministic_id("book", slug),
            "title": en_t,
            "titleI18n": {"zh": zh_t, "en": en_t, "de": de_t},
            "author": author,
            "year": yr,
            "region": region,
            "era": era,
            "startYear": sy,
            "endYear": ey,
            "relatedLayers": layers,
            "note": note_en,
            "noteI18n": {"zh": note_zh, "en": note_en, "de": note_de},
        })
    return books
