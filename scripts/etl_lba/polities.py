"""Builders for the 7 target Near East & Anatolian polities (1600-600 BCE)."""

from __future__ import annotations

from typing import Any
from .sources import CacheFetcher, effective_weight


def _ring_stats(coords: list[list[float]]) -> tuple[float, float, float, float]:
    lons = [pt[0] for pt in coords]
    lats = [pt[1] for pt in coords]
    cx = sum(lons) / len(lons)
    cy = sum(lats) / len(lats)
    rx = max(0.45, min(4.2, (max(lons) - min(lons)) * 0.36))
    ry = max(0.35, min(2.8, (max(lats) - min(lats)) * 0.36))
    return round(cx, 4), round(cy, 4), round(rx, 2), round(ry, 2)


def _extract_polygon_zones(geom: dict[str, Any] | None, max_lobes: int = 3) -> list[dict[str, Any]]:
    """Derive ThermalSubZone lobes directly from Cliopatria / historical-basemaps GeoJSON."""
    if not geom or not isinstance(geom, dict):
        return []
    gtype = geom.get("type")
    rings: list[list[list[float]]] = []
    if gtype == "Polygon" and geom.get("coordinates"):
        rings.append(geom["coordinates"][0])
    elif gtype == "MultiPolygon" and geom.get("coordinates"):
        for poly in geom["coordinates"]:
            if poly and poly[0]:
                rings.append(poly[0])
    scored: list[tuple[int, tuple[float, float, float, float]]] = []
    for ring in rings:
        if len(ring) >= 4:
            scored.append((len(ring), _ring_stats(ring)))
    scored.sort(key=lambda item: item[0], reverse=True)
    zones: list[dict[str, Any]] = []
    for idx, (_, (cx, cy, rx, ry)) in enumerate(scored[:max_lobes]):
        zones.append({
            "coords": [cx, cy],
            "radiusLon": rx,
            "radiusLat": ry,
            "weightFactor": round(max(0.70, 0.90 - idx * 0.08), 2),
        })
    return zones


def _svg_emblem(bg1: str, bg2: str, stroke: str, motif: str) -> str:
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 64">'
        f'<rect width="96" height="64" rx="4" fill="{bg1}"/>'
        f'<rect x="3" y="3" width="90" height="58" rx="2" fill="{bg2}" stroke="{stroke}" stroke-width="1.6"/>'
        f'{motif}</svg>'
    )


def _seshat_index(fetcher: CacheFetcher) -> dict[str, dict[str, Any]]:
    out: dict[str, dict[str, Any]] = {}
    for page in range(1, 19):
        data = fetcher.load_json(f"seshat_polities_p{page}.json", source_id="seshat_db")
        for row in data.get("results", []):
            name = row.get("name")
            if name:
                out[name] = row
    return out


def _cliopatria_zones(fetcher: CacheFetcher, seshat_ids: list[str]) -> list[dict[str, Any]]:
    best_zones: list[dict[str, Any]] = []
    best_area = -1.0
    for sid in seshat_ids:
        fname = f"cliopatria_{sid}_p1.json"
        if not fetcher.resolve_path(fname):
            continue
        data = fetcher.load_json(fname, source_id="cliopatria")
        for row in data.get("results", []):
            area = float(row.get("area") or 0.0)
            geom = row.get("simplified_geom") or row.get("geom")
            zones = _extract_polygon_zones(geom, max_lobes=3)
            if zones and area >= best_area:
                best_area = area
                best_zones = zones
    return best_zones


def _hb_zones(fetcher: CacheFetcher, snapshot: str, keywords: tuple[str, ...]) -> list[dict[str, Any]]:
    data = fetcher.load_json(snapshot, source_id="historical_basemaps")
    zones: list[dict[str, Any]] = []
    for feat in data.get("features", []):
        name = (feat.get("properties") or {}).get("NAME") or ""
        if any(k in name.lower() for k in keywords):
            zones.extend(_extract_polygon_zones(feat.get("geometry"), max_lobes=2))
    return zones[:4]


def _wd_map(fetcher: CacheFetcher) -> dict[str, dict[str, Any]]:
    merged: dict[str, dict[str, Any]] = {}
    for fname in ("wd_entities.json", "wd_entities_extra.json"):
        if fetcher.resolve_path(fname):
            d = fetcher.load_json(fname, source_id="wikidata")
            merged.update(d.get("entities", {}))
    return merged


def _p_coords(pleiades: dict[str, dict[str, str]], pid: str, fallback: list[float]) -> list[float]:
    row = pleiades.get(pid)
    if row and row.get("reprLong") and row.get("reprLat"):
        return [round(float(row["reprLong"]), 4), round(float(row["reprLat"]), 4)]
    return fallback


_TRAD_TO_SIMP = str.maketrans({
    "亞": "亚", "國": "国", "倫": "伦", "蘭": "兰",
    "烏": "乌", "圖": "图", "呂": "吕", "蘇": "苏",
    "薩": "萨", "戰": "战", "敘": "叙", "羅": "罗",
    "馬": "马", "東": "东", "華": "华", "衛": "卫",
    "爾": "尔",
})


def build_polities(fetcher: CacheFetcher, pleiades: dict[str, dict[str, str]]) -> list[dict[str, Any]]:
    seshat = _seshat_index(fetcher)
    wd = _wd_map(fetcher)
    w_sesh = effective_weight("seshat_db")
    w_clio = effective_weight("cliopatria")
    w_plei = effective_weight("pleiades")
    w_wd = effective_weight("wikidata")
    w_hb = effective_weight("historical_basemaps")

    def wd_lbl(qid: str, lang: str, fb: str) -> str:
        labels = wd.get(qid, {}).get("labels", {})
        if lang == "zh":
            val = (
                labels.get("zh-hans", {}).get("value")
                or labels.get("zh-cn", {}).get("value")
                or labels.get("zh", {}).get("value")
                or fb
            )
            return val.translate(_TRAD_TO_SIMP)
        return labels.get(lang, {}).get("value") or fb

    def s_years(sid: str, fb_start: int, fb_end: int) -> tuple[int, int]:
        row = seshat.get(sid) or {}
        return int(row.get("start_year") or fb_start), int(row.get("end_year") or fb_end)

    c_hattusa = _p_coords(pleiades, "283602441", [34.6172, 40.0149])
    c_sapinuwa = _p_coords(pleiades, "964671598", [35.2374, 40.2541])
    c_kanesh = _p_coords(pleiades, "58129442", [35.6376, 38.8501])
    c_washukanni = [40.0687, 36.8400]
    c_assur = _p_coords(pleiades, "893945", [43.2613, 35.4556])
    c_nineveh = _p_coords(pleiades, "874621", [43.1599, 36.3608])
    c_nimrud = _p_coords(pleiades, "894019", [43.3315, 36.1000])
    c_dur_k = _p_coords(pleiades, "893988", [44.1974, 33.3561])
    c_babylon = _p_coords(pleiades, "893951", [44.4250, 32.5373])
    c_nippur = _p_coords(pleiades, "912910", [45.2306, 32.1268])
    c_uruk = _p_coords(pleiades, "912986", [45.6391, 31.3234])
    c_susa = _p_coords(pleiades, "912936", [48.2535, 32.1899])
    c_chogha = _p_coords(pleiades, "459393126", [48.5218, 32.0084])
    c_tushpa = _p_coords(pleiades, "964673805", [43.3401, 38.5019])
    c_erebuni = _p_coords(pleiades, "863785", [44.5380, 40.1406])
    c_carchemish = _p_coords(pleiades, "658465", [38.0149, 36.8294])
    c_tarsus = _p_coords(pleiades, "648789", [34.8965, 36.9140])
    c_ephesus = _p_coords(pleiades, "599612", [27.3424, 37.9402])
    c_gordion = _p_coords(pleiades, "609393", [31.9785, 39.6503])
    c_sardis = _p_coords(pleiades, "550867", [28.0403, 38.4883])
    c_ugarit = _p_coords(pleiades, "668295", [35.7764, 35.6079])

    h_old_s, h_old_seshat_e = s_years("tr_hatti_old_k", -1650, -1500)
    h_new_s, h_new_e = s_years("tr_hatti_new_k", -1400, -1180)
    # Bridge Seshat tr_hatti_old_k (-1650..-1500) across the Middle Kingdom (-1500..-1401) to tr_hatti_new_k (-1400) per Bryce (2005) & CrisisDB #98
    h_old_e = h_new_s - 1
    mit_s, mit_e = s_years("sy_mitanni_k", -1475, -1275)
    ma_s, ma_e = s_years("iq_middle_assyrian_emp", -1365, -912)
    na_s, na_e = s_years("iq_neo_assyrian_emp", -911, -612)
    kb_s, kb_seshat_e = s_years("iq_babylonia_2", -1595, -1150)
    mb_s = s_years("iq_isin_dynasty2", -1153, -1027)[0]
    # Align Kassite end prior to Isin II start (-1153) matching Elamite sack c. 1155 BCE (Wikidata Q16630263)
    kb_e = min(kb_seshat_e, mb_s - 1)
    mb_e = s_years("iq_dynasty_e", -979, -732)[1]
    nb_s, nb_e = s_years("iq_neo_babylonian_emp", -626, -539)
    me_s = s_years("ir_elam_4", -1700, -1500)[0]
    ne_s = s_years("ir_neo_elam_1", -900, -744)[0]
    me_e = min(s_years("ir_elam_8", -1100, -900)[1], ne_s - 1)
    ne_e = s_years("ir_neo_elam_3", -612, -539)[1]
    ur_s, _ = s_years("tr_urartu_k", -1200, -710)
    ur_e = -590  # Seshat tr_urartu_k (-1200..-710) + Wikidata Q185068 late Urartian span (-590)
    nh_s, _ = s_years("tr_neo_hittite_k", -1180, -900)
    nh_e = s_years("tr_tabal_k", -900, -730)[1]
    ph_s, _ = s_years("tr_phrygian_k", -900, -695)
    ly_e = s_years("tr_lydia_k", -670, -546)[1]

    hb_hitt_zones = [
        {**z, "weightFactor": 0.72}
        for z in _hb_zones(fetcher, "hb_bc1500.geojson", ("hitt",))
    ]

    specs = [
        {
            "id": "hittite_old_kingdom", "group": "hittite_empire",
            "zh": f"{wd_lbl('Q5406','zh','赫梯')}帝国（古王国与中王国时期）",
            "en": "Hittite Empire (Old & Middle Kingdom)", "de": f"{wd_lbl('Q4496560','de','Hethiterreich')} (Altes & Mittleres Reich)",
            "sub_zh": f"无固定国界古文明 · 哈图沙、卡内什与中王国过渡期（{abs(h_old_s)}–{abs(h_old_e)} BCE）",
            "sub_en": f"Unbounded Bronze Age Kingdom · Hattusa & Old-to-Middle Hatti ({abs(h_old_s)}–{abs(h_old_e)} BCE)",
            "sub_de": f"Altes & Mittleres Hethiterreich · Hattuša & Zentralanatolien ({abs(h_old_s)}–{abs(h_old_e)} v. Chr.)",
            "start": h_old_s, "end": h_old_e, "color": "#B45309", "border": "#F59E0B",
            "cap_zh": "哈图沙 (Hattusa)", "cap_en": "Hattusa", "cap_de": "Hattuša", "cap": c_hattusa,
            "flag_label": "Hittite Winged Sun Disk",
            "svg": _svg_emblem("#451a03", "#78350f", "#fbbf24", '<circle cx="48" cy="32" r="10" fill="#fbbf24"/><path d="M18 32 Q33 20 38 32 Q33 44 18 32 Z M78 32 Q63 20 58 32 Q63 44 78 32 Z" fill="#fde68a"/>'),
            "core": [{"coords": c_hattusa, "radiusLon": 0.95, "radiusLat": 0.65, "weightFactor": 1.0}, {"coords": c_kanesh, "radiusLon": 0.80, "radiusLat": 0.55, "weightFactor": 0.88}],
            "inf": _cliopatria_zones(fetcher, ["tr_hatti_old_k"]) or _hb_zones(fetcher, "hb_bc1500.geojson", ("hitt",)),
            "sum_zh": "赫梯古王国由拉巴尔纳一世与哈图西里一世奠基（约前1595年攻陷巴比伦），历经前15世纪中王国动荡转型后无缝衔接至新王国帝国时代。",
            "sum_en": "The Old Kingdom of Hatti unified central Anatolia around Hattusa and sacked Babylon c. 1595 BCE, weathering fifteenth-century Middle Kingdom dynastic crises before the imperial era.",
            "sum_de": "Das Alte und Mittlere Hethiterreich vereinte Zentralanatolien um Hattuša, plünderte Babylon um 1595 v. Chr. und überdauerte die Krisen des 15. Jh. v. Chr.",
            "cite": f"Seshat DB (tr_hatti_old_k {h_old_s}..{h_old_seshat_e} bridged via Middle Kingdom to tr_hatti_new_k {h_new_s} per Bryce 2005 & CrisisDB #98, T1 CC BY-SA 4.0, w={w_sesh}); Cliopatria (T1 CC BY 4.0, w={w_clio}); Pleiades 283602441/58129442 (T1 CC BY 3.0, w={w_plei}); Wikidata Q5406 (T1 CC0, w={w_wd})",
        },
        {
            "id": "hittite_new_kingdom", "group": "hittite_empire",
            "zh": f"{wd_lbl('Q5406','zh','赫梯')}帝国（新王国/帝国极盛与崩溃）",
            "en": "Hittite Empire (New Kingdom & Collapse)", "de": f"{wd_lbl('Q4496560','de','Hethiterreich')} (Großreich)",
            "sub_zh": f"无固定国界大帝国 · 哈图沙、基祖瓦德纳与叙利亚藩属圈（{abs(h_new_s)}–{abs(h_new_e)} BCE）",
            "sub_en": f"Unbounded Imperial Core · Hattusa, Kizzuwatna & Syrian Vassals ({abs(h_new_s)}–{abs(h_new_e)} BCE)",
            "sub_de": f"Hethitisches Großreich · Hattuša, Kizzuwatna & Syrische Vasallen ({abs(h_new_s)}–{abs(h_new_e)} v. Chr.)",
            "start": h_new_s, "end": h_new_e, "color": "#C2410C", "border": "#FB923C",
            "cap_zh": "哈图沙 (Hattusa)", "cap_en": "Hattusa", "cap_de": "Hattuša", "cap": c_hattusa,
            "flag_label": "Hittite Imperial Double-Headed Eagle & Sun Disk",
            "svg": _svg_emblem("#7c2d12", "#431407", "#fdba74", '<circle cx="48" cy="24" r="9" fill="#fbbf24"/><path d="M24 24 L38 20 L38 28 Z M72 24 L58 20 L58 28 Z M38 35 L48 52 L58 35 Z" fill="#fed7aa"/>'),
            "core": [{"coords": c_hattusa, "radiusLon": 1.15, "radiusLat": 0.80, "weightFactor": 1.0}, {"coords": c_sapinuwa, "radiusLon": 0.85, "radiusLat": 0.60, "weightFactor": 0.90}, {"coords": c_tarsus, "radiusLon": 0.85, "radiusLat": 0.62, "weightFactor": 0.86}],
            "inf": _cliopatria_zones(fetcher, ["tr_hatti_new_k"]) + [{"coords": c_carchemish, "radiusLon": 1.10, "radiusLat": 0.80, "weightFactor": 0.84}],
            "sum_zh": "赫梯新王国（苏庇路里乌玛一世至苏庇路里乌玛二世）与埃及争夺叙利亚并在卡迭石缔约，约前1180年在干旱、内乱与海民冲击下哈图沙沦陷崩溃。",
            "sum_en": "At its Late Bronze Age zenith, the Hittite Empire ruled Anatolia and northern Syria through Carchemish and Ugarit before collapsing c. 1180 BCE amid drought, famine, and upheaval.",
            "sum_de": "Das Hethitische Großreich beherrschte Anatolien und Nordsyrien, bis Hattuša um 1180 v. Chr. im Spätbronzezeit-Kollaps unterging.",
            "cite": f"Seshat DB (tr_hatti_new_k, T1 CC BY-SA 4.0, w={w_sesh}); Cliopatria (T1 CC BY 4.0, w={w_clio}); Pleiades 283602441/964671598 (T1 CC BY 3.0); Wikidata Q4496560 (T1 CC0)",
        },
        {
            "id": "kingdom_of_mitanni", "group": "kingdom_of_mitanni",
            "zh": f"{wd_lbl('Q178665','zh','米坦尼')}王国",
            "en": wd_lbl("Q178665", "en", "Kingdom of Mitanni"), "de": wd_lbl("Q178665", "de", "Mittani"),
            "sub_zh": f"胡里安人战车贵族联邦 · 瓦舒卡尼与上美索不达米亚（{abs(mit_s)}–{abs(mit_e)} BCE）",
            "sub_en": f"Hurrian Chariot Confederacy · Washukanni & Upper Mesopotamia ({abs(mit_s)}–{abs(mit_e)} BCE)",
            "sub_de": f"Hurritisches Reich · Waššukanni & Obermesopotamien ({abs(mit_s)}–{abs(mit_e)} v. Chr.)",
            "start": mit_s, "end": mit_e, "color": "#0F766E", "border": "#2DD4BF",
            "cap_zh": "瓦舒卡尼 (Washukanni)", "cap_en": "Washukanni", "cap_de": "Waššukanni", "cap": c_washukanni,
            "flag_label": "Mitanni Hurrian Winged Star Emblem",
            "svg": _svg_emblem("#134e4a", "#042f2e", "#5eead4", '<polygon points="48,14 53,26 66,26 56,34 60,46 48,38 36,46 40,34 30,26 43,26" fill="#99f6e4"/>'),
            "core": [{"coords": c_washukanni, "radiusLon": 1.15, "radiusLat": 0.75, "weightFactor": 1.0}, {"coords": c_carchemish, "radiusLon": 0.85, "radiusLat": 0.62, "weightFactor": 0.86}],
            "inf": _cliopatria_zones(fetcher, ["sy_mitanni_k"]) or [{"coords": c_nineveh, "radiusLon": 1.10, "radiusLat": 0.78, "weightFactor": 0.78}],
            "sum_zh": "米坦尼王国以哈布尔河上游瓦舒卡尼为中枢，依托马里亚努双轮战车贵族统治北叙利亚与亚述附庸，后被赫梯与中亚述联合瓦解。",
            "sum_en": "Mitanni united Hurrian polities across the Khabur and Euphrates basin around Washukanni, contesting Syria with Egypt until partitioned by Hatti and Middle Assyria.",
            "sum_de": "Mitanni verband hurritische Fürstentümer um Waššukanni und bildete eine Großmacht der Amarna-Zeit vor der Teilung durch Hatti und Assyrien.",
            "cite": f"Seshat DB (sy_mitanni_k, T1 CC BY-SA 4.0, w={w_sesh}); Cliopatria (T1 CC BY 4.0, w={w_clio}); Wikidata Q178665 (T1 CC0, w={w_wd})",
        },
        {
            "id": "middle_assyrian_empire", "group": "assyrian_civilization",
            "zh": f"亚述文明 · {wd_lbl('Q12642600','zh','中亚述帝国')}",
            "en": "Assyrian Civilization · Middle Assyrian Empire", "de": "Assyrische Zivilisation · Mittelassyrisches Reich",
            "sub_zh": f"底格里斯河核心军事官僚国 · 亚述尔与卡尔-图库尔蒂-尼努尔塔（{abs(ma_s)}–{abs(ma_e)} BCE）",
            "sub_en": f"Tigris Heartland & Bronze-to-Iron Transition · Assur ({abs(ma_s)}–{abs(ma_e)} BCE)",
            "sub_de": f"Kernland am Tigris · Aššur ({abs(ma_s)}–{abs(ma_e)} v. Chr.)",
            "start": ma_s, "end": ma_e, "color": "#1D4ED8", "border": "#60A5FA",
            "cap_zh": "亚述尔 (Assur)", "cap_en": "Assur", "cap_de": "Aššur", "cap": c_assur,
            "flag_label": "Assyrian Winged Disc of Ashur",
            "svg": _svg_emblem("#1e3a8a", "#172554", "#93c5fd", '<circle cx="48" cy="30" r="10" fill="none" stroke="#bfdbfe" stroke-width="2.2"/><path d="M22 30 L38 26 L38 34 Z M74 30 L58 26 L58 34 Z M48 40 L42 52 L54 52 Z" fill="#93c5fd"/>'),
            "core": [{"coords": c_assur, "radiusLon": 0.95, "radiusLat": 0.72, "weightFactor": 1.0}, {"coords": c_nineveh, "radiusLon": 0.85, "radiusLat": 0.65, "weightFactor": 0.92}],
            "inf": _cliopatria_zones(fetcher, ["iq_middle_assyrian_emp"]) or _hb_zones(fetcher, "hb_bc1500.geojson", ("assyria",)),
            "sum_zh": "中亚述帝国脱离米坦尼后向哈布尔河与幼发拉底河推进，虽在约前1200年崩溃潮中一度收缩，但仍保全亚述尔核心并在提格拉特帕拉沙尔一世时期再兴。",
            "sum_en": "Emerging from Mitanni rule, Middle Assyria expanded across Upper Mesopotamia; though strained by the c. 1200 BCE collapse and Aramean migrations, its Assur core endured.",
            "sum_de": "Das Mittelassyrische Reich stieg zur Großmacht in Obermesopotamien auf und überstand den Kollaps um 1200 v. Chr. in seinem Kernland um Aššur.",
            "cite": f"Seshat DB (iq_middle_assyrian_emp, T1 CC BY-SA 4.0, w={w_sesh}); Cliopatria (T1 CC BY 4.0, w={w_clio}); Pleiades 893945/874621 (T1 CC BY 3.0); Wikidata Q12642600 (T1 CC0)",
        },
        {
            "id": "neo_assyrian_empire", "group": "assyrian_civilization",
            "zh": f"亚述文明 · {wd_lbl('Q10914393','zh','新亚述帝国')}",
            "en": "Assyrian Civilization · Neo-Assyrian Empire", "de": "Assyrische Zivilisation · Neuassyrisches Reich",
            "sub_zh": f"铁器时代近东首座跨区帝国 · 尼姆鲁德、尼尼微与行省驿道网（{abs(na_s)}–{abs(na_e)} BCE）",
            "sub_en": f"Iron Age Near Eastern Hegemon · Nimrud & Nineveh ({abs(na_s)}–{abs(na_e)} BCE)",
            "sub_de": f"Eisenzeitliches Großreich · Kalḫu & Ninive ({abs(na_s)}–{abs(na_e)} v. Chr.)",
            "start": na_s, "end": na_e, "color": "#1E40AF", "border": "#3B82F6",
            "cap_zh": "尼尼微 (Nineveh)", "cap_en": "Nineveh", "cap_de": "Ninive", "cap": c_nineveh,
            "flag_label": "Neo-Assyrian Lamassu & Ashur Standard",
            "svg": _svg_emblem("#1e3a8a", "#0f172a", "#60a5fb", '<circle cx="48" cy="24" r="8" fill="#fbbf24"/><path d="M20 26 H76 M34 38 L48 52 L62 38" stroke="#93c5fd" stroke-width="2.5" fill="none"/>'),
            "core": [{"coords": c_nineveh, "radiusLon": 1.15, "radiusLat": 0.85, "weightFactor": 1.0}, {"coords": c_nimrud, "radiusLon": 0.90, "radiusLat": 0.70, "weightFactor": 0.94}, {"coords": c_assur, "radiusLon": 0.85, "radiusLat": 0.65, "weightFactor": 0.90}],
            "inf": _cliopatria_zones(fetcher, ["iq_neo_assyrian_emp"]) or _hb_zones(fetcher, "hb_bc700.geojson", ("assyria",)),
            "sum_zh": "新亚述帝国在铁器时代重组军政行省，征服黎凡特、巴比伦、埃兰与埃及一部，前612年尼尼微被巴比伦—米底联军攻陷而倾覆。",
            "sum_en": "The Neo-Assyrian Empire forged the first pan-Near Eastern iron-age empire from the Zagros to Egypt before Nineveh fell to a Babylonian-Median coalition in 612 BCE.",
            "sum_de": "Das Neuassyrische Reich einte den Alten Orient vom Zagros bis Ägypten, bis Ninive 612 v. Chr. fiel.",
            "cite": f"Seshat DB (iq_neo_assyrian_emp, T1 CC BY-SA 4.0, w={w_sesh}); Cliopatria (T1 CC BY 4.0, w={w_clio}); Pleiades 874621/894019 (T1 CC BY 3.0); Wikidata Q10914393 (T1 CC0)",
        },
        {
            "id": "babylonia_kassite", "group": "babylonia",
            "zh": f"{wd_lbl('Q47690','zh','巴比伦尼亚')} · 加喜特王朝",
            "en": "Babylonia · Kassite Dynasty (Karduniash)", "de": "Babylonien · Kassitendynastie",
            "sub_zh": f"青铜时代晚期南美索不达米亚 · 杜尔-库里加尔祖与巴比伦（{abs(kb_s)}–{abs(kb_e)} BCE）",
            "sub_en": f"Late Bronze Age Karduniash · Dur-Kurigalzu & Babylon ({abs(kb_s)}–{abs(kb_e)} BCE)",
            "sub_de": f"Spätbronzezeitliches Karduniaš · Dur-Kurigalzu & Babylon ({abs(kb_s)}–{abs(kb_e)} v. Chr.)",
            "start": kb_s, "end": kb_e, "color": "#7E22CE", "border": "#C084FC",
            "cap_zh": "杜尔-库里加尔祖 / 巴比伦", "cap_en": "Dur-Kurigalzu & Babylon", "cap_de": "Dur-Kurigalzu & Babylon", "cap": c_dur_k,
            "flag_label": "Kassite Kudurru Crescent & Eight-Pointed Star",
            "svg": _svg_emblem("#581c87", "#3b0764", "#d8b4fe", '<circle cx="48" cy="30" r="11" fill="none" stroke="#facc15" stroke-width="2.4"/><path d="M48 14 V46 M32 30 H64" stroke="#e9d5ff" stroke-width="2"/>'),
            "core": [{"coords": c_babylon, "radiusLon": 1.00, "radiusLat": 0.72, "weightFactor": 1.0}, {"coords": c_dur_k, "radiusLon": 0.85, "radiusLat": 0.65, "weightFactor": 0.94}, {"coords": c_nippur, "radiusLon": 0.85, "radiusLat": 0.65, "weightFactor": 0.88}],
            "inf": _cliopatria_zones(fetcher, ["iq_babylonia_2"]) or _hb_zones(fetcher, "hb_bc1500.geojson", ("babylonia",)),
            "sum_zh": "加喜特巴比伦统治南美索不达米亚逾四百年，是阿马尔纳国际外交体系核心强国，前1155年左右因亚述夹击与埃兰掠夺而亡。",
            "sum_en": "Kassite Babylonia (Karduniash) maintained over four centuries of stability across lower Mesopotamia until Elamite and Assyrian invasions ended the dynasty c. 1155 BCE.",
            "sum_de": "Das kassitische Babylonien (Karduniaš) prägte die Amarna-Diplomatie über vier Jahrhunderte bis zum elamischen Einfall um 1155 v. Chr.",
            "cite": f"Seshat DB (iq_babylonia_2 end aligned to {kb_e} before iq_isin_dynasty2 {mb_s} / Wikidata Q16630263 -1155, T1 CC BY-SA 4.0, w={w_sesh}); Cliopatria (T1 CC BY 4.0, w={w_clio}); Pleiades 893951/893988 (T1 CC BY 3.0); Wikidata Q47690/Q243312 (T1 CC0)",
        },
        {
            "id": "babylonia_iron_age", "group": "babylonia",
            "zh": f"{wd_lbl('Q47690','zh','巴比伦尼亚')} · 伊辛第二至新巴比伦时期",
            "en": "Babylonia · Post-Kassite & Neo-Babylonian Phases", "de": "Babylonien · Nachkassitische & Neubabylonische Zeit",
            "sub_zh": f"铁器早期文化复兴至新巴比伦帝国（{abs(mb_s)}–{abs(nb_e)} BCE）",
            "sub_en": f"Second Dynasty of Isin through Neo-Babylonian Empire ({abs(mb_s)}–{abs(nb_e)} BCE)",
            "sub_de": f"Zweite Dynastie von Isin bis Neubabylonisches Reich ({abs(mb_s)}–{abs(nb_e)} v. Chr.)",
            "start": mb_s, "end": nb_e, "color": "#6B21A8", "border": "#A855F7",
            "cap_zh": "巴比伦 (Babylon)", "cap_en": "Babylon", "cap_de": "Babylon", "cap": c_babylon,
            "flag_label": "Babylonian Mushhushshu & Ishtar Star",
            "svg": _svg_emblem("#4c1d95", "#2e1065", "#c084fc", '<polygon points="48,14 52,27 65,31 52,35 48,48 44,35 31,31 44,27" fill="#fde047"/>'),
            "core": [{"coords": c_babylon, "radiusLon": 1.10, "radiusLat": 0.80, "weightFactor": 1.0}, {"coords": c_nippur, "radiusLon": 0.85, "radiusLat": 0.65, "weightFactor": 0.88}, {"coords": c_uruk, "radiusLon": 0.85, "radiusLat": 0.65, "weightFactor": 0.86}],
            "inf": _cliopatria_zones(fetcher, ["iq_neo_babylonian_emp", "iq_isin_dynasty2", "iq_dynasty_e"]) or _hb_zones(fetcher, "hb_bc1000.geojson", ("babylonia",)),
            "sum_zh": "后加喜特巴比伦尼亚历经尼布甲尼撒一世反击埃兰、阿拉米亚与迦勒底迁徙浪潮，并于前626年建立新巴比伦帝国，重构两河秩序。",
            "sum_en": "Spanning Nebuchadnezzar I's Isin II revival, Iron Age Aramean/Chaldean realignments, and the Neo-Babylonian Empire (626–539 BCE), Babylon remained Mesopotamia's religious anchor.",
            "sum_de": "Von der Isin-II-Dynastie bis zum Neubabylonischen Reich (626–539 v. Chr.) behauptete Babylon seine kulturelle Zentralität in Mesopotamien.",
            "cite": f"Seshat DB (iq_isin_dynasty2/iq_dynasty_e/iq_neo_babylonian_emp, T1 CC BY-SA 4.0, w={w_sesh}); Cliopatria (T1 CC BY 4.0, w={w_clio}); Wikidata Q624887 (T1 CC0)",
        },
        {
            "id": "kingdom_of_elam_middle", "group": "kingdom_of_elam",
            "zh": f"{wd_lbl('Q128904','zh','埃兰')}王国（中埃兰强盛与危机期）",
            "en": "Kingdom of Elam (Middle Elamite Period)", "de": "Reich von Elam (Mittelelamische Zeit)",
            "sub_zh": f"胡齐斯坦平原与法尔斯高地双核 · 苏萨与杜尔-温塔什（{abs(me_s)}–{abs(me_e)} BCE）",
            "sub_en": f"Susiana & Anshan Highlands · Susa & Chogha Zanbil ({abs(me_s)}–{abs(me_e)} BCE)",
            "sub_de": f"Susiana & Hochland von Anšan · Susa ({abs(me_s)}–{abs(me_e)} v. Chr.)",
            "start": me_s, "end": me_e, "color": "#BE123C", "border": "#FB7185",
            "cap_zh": "苏萨 (Susa)", "cap_en": "Susa", "cap_de": "Susa", "cap": c_susa,
            "flag_label": "Elamite Ziggurat of Dur-Untash",
            "svg": _svg_emblem("#881337", "#4c0519", "#fda4af", '<path d="M24 48 H72 V42 H24 Z M30 42 H66 V35 H30 Z M36 35 H60 V28 H36 Z M42 28 H54 V20 H42 Z" fill="#fecdd3"/>'),
            "core": [{"coords": c_susa, "radiusLon": 1.00, "radiusLat": 0.72, "weightFactor": 1.0}, {"coords": c_chogha, "radiusLon": 0.80, "radiusLat": 0.60, "weightFactor": 0.92}],
            "inf": _cliopatria_zones(fetcher, ["ir_elam_6", "ir_elam_7", "ir_elam_5"]) or _hb_zones(fetcher, "hb_bc1500.geojson", ("elam",)),
            "sum_zh": "中埃兰时期（基丁努伊德、伊吉哈勒基德与舒特鲁克王朝）建造乔加赞比尔塔庙，并在前12世纪末远征巴比伦、掠走汉谟拉比法典碑与马尔杜克神像。",
            "sum_en": "Middle Elamite rulers built the Dur-Untash ziggurat at Chogha Zanbil and sacked Kassite Babylon c. 1155 BCE, carrying the Hammurabi Stele to Susa before entering a Dark Age.",
            "sum_de": "Die mittelelamischen Dynastien errichteten Tschogha Zanbil und plünderten um 1155 v. Chr. Babylon, ehe eine Krisenzeit folgte.",
            "cite": f"Seshat DB (ir_elam_4..8, T1 CC BY-SA 4.0, w={w_sesh}); Cliopatria (T1 CC BY 4.0, w={w_clio}); Pleiades 912936/459393126 (T1 CC BY 3.0); Wikidata Q128904 (T1 CC0)",
        },
        {
            "id": "kingdom_of_elam_neo", "group": "kingdom_of_elam",
            "zh": f"{wd_lbl('Q128904','zh','埃兰')}王国（新埃兰时期）",
            "en": "Kingdom of Elam (Neo-Elamite Period)", "de": "Reich von Elam (Neuelamische Zeit)",
            "sub_zh": f"苏萨复兴与抗衡亚述 · 扎格罗斯山麓防线（{abs(ne_s)}–{abs(ne_e)} BCE）",
            "sub_en": f"Neo-Elamite Susa & Zagros Resistance ({abs(ne_s)}–{abs(ne_e)} BCE)",
            "sub_de": f"Neuelamisches Reich um Susa ({abs(ne_s)}–{abs(ne_e)} v. Chr.)",
            "start": ne_s, "end": ne_e, "color": "#9F1239", "border": "#F43F5E",
            "cap_zh": "苏萨 (Susa)", "cap_en": "Susa", "cap_de": "Susa", "cap": c_susa,
            "flag_label": "Neo-Elamite Susiana Standard",
            "svg": _svg_emblem("#9f1239", "#4c0519", "#fb7185", '<circle cx="48" cy="32" r="14" fill="none" stroke="#fecdd3" stroke-width="2"/><path d="M38 32 L48 20 L58 32 L48 44 Z" fill="#fda4af"/>'),
            "core": [{"coords": c_susa, "radiusLon": 0.95, "radiusLat": 0.70, "weightFactor": 1.0}],
            "inf": _cliopatria_zones(fetcher, ["ir_neo_elam_1", "ir_neo_elam_2"]) or _hb_zones(fetcher, "hb_bc700.geojson", ("elam",)),
            "sum_zh": "新埃兰王国屡次联合巴比伦抵抗新亚述帝国，前647年苏萨遭亚述巴尼拔洗劫，残余政权在扎格罗斯山麓延续至波斯阿契美尼德并入。",
            "sum_en": "Neo-Elamite kings repeatedly allied with Babylonia against Neo-Assyria until Ashurbanipal sacked Susa in 647 BCE, leaving successor principalities absorbed by Persia.",
            "sum_de": "Neuelamische Könige verbündeten sich mit Babylon gegen Assyrien bis zur Plünderung Susas 647 v. Chr.",
            "cite": f"Seshat DB (ir_neo_elam_1..3, T1 CC BY-SA 4.0, w={w_sesh}); Cliopatria (T1 CC BY 4.0, w={w_clio}); Wikidata Q128904 (T1 CC0)",
        },
        {
            "id": "kingdom_of_urartu", "group": "kingdom_of_urartu",
            "zh": f"{wd_lbl('Q185068','zh','乌拉尔图')}王国",
            "en": wd_lbl("Q185068", "en", "Kingdom of Urartu"), "de": wd_lbl("Q185068", "de", "Urartäisches Reich"),
            "sub_zh": f"亚美尼亚高原铁器山地强权 · 图什帕与埃雷布尼（{abs(ur_s)}–{abs(ur_e)} BCE）",
            "sub_en": f"Armenian Highlands Fortress Kingdom · Tushpa & Erebuni ({abs(ur_s)}–{abs(ur_e)} BCE)",
            "sub_de": f"Hochlandfestungen um den Van-See · Tušpa ({abs(ur_s)}–{abs(ur_e)} v. Chr.)",
            "start": ur_s, "end": ur_e, "color": "#0284C7", "border": "#38BDF8",
            "cap_zh": "图什帕 (凡城, Tushpa)", "cap_en": "Tushpa (Van)", "cap_de": "Tušpa (Van)", "cap": c_tushpa,
            "flag_label": "Urartian Haldi Spear & Mountain Fortress",
            "svg": _svg_emblem("#075985", "#0c4a6e", "#7dd3fc", '<path d="M22 48 L38 24 L48 36 L60 20 L74 48 Z" fill="#bae6fd"/><path d="M48 14 V50" stroke="#fde047" stroke-width="2.2"/>'),
            "core": [{"coords": c_tushpa, "radiusLon": 1.05, "radiusLat": 0.72, "weightFactor": 1.0}, {"coords": c_erebuni, "radiusLon": 0.85, "radiusLat": 0.60, "weightFactor": 0.88}],
            "inf": _cliopatria_zones(fetcher, ["tr_urartu_k"]) or _hb_zones(fetcher, "hb_bc700.geojson", ("urartu",)),
            "sum_zh": "乌拉尔图（亚述文献称奈里/乌拉尔图）崛起于凡湖周边高原，修建大规模巨石堡垒与灌渠工程，前9–前7世纪长期与新亚述帝国分庭抗礼。",
            "sum_en": "Centered on Lake Van at Tushpa and Erebuni, Urartu rose from LBA Nairi confederacies into an Iron Age highland rival to Assyria renowned for hydraulic engineering and metallurgy.",
            "sum_de": "Von Tušpa am Van-See aus entwickelte sich Urartu zu einer eisenzeitlichen Hochlandmacht und Hauptrivalin Assyriens.",
            "cite": f"Seshat DB (tr_urartu_k, T1 CC BY-SA 4.0, w={w_sesh}); Cliopatria (T1 CC BY 4.0, w={w_clio}); Pleiades 964673805/863785 (T1 CC BY 3.0); Wikidata Q185068 (T1 CC0)",
        },
        {
            "id": "anatolian_arzawa_kizzuwatna", "group": "anatolian_kingdoms",
            "zh": "小亚细亚诸王国 · 阿尔萨瓦与基祖瓦德纳",
            "en": "Anatolian Kingdoms · Arzawa & Kizzuwatna", "de": "Anatolische Königreiche · Arzawa & Kizzuwatna",
            "sub_zh": f"青铜时代晚期安纳托利亚西部与奇里乞亚城邦（1600–1180 BCE）",
            "sub_en": "LBA Western & Cilician Anatolian Polities (1600–1180 BCE)",
            "sub_de": "Spätbronzezeitliche Königreiche West- und Südanatoliens (1600–1180 v. Chr.)",
            "start": -1600, "end": -1180, "color": "#15803D", "border": "#4ADE80",
            "cap_zh": "阿帕萨 (以弗所) / 塔尔苏斯", "cap_en": "Apasa (Ephesus) & Tarsus", "cap_de": "Apaša & Tarsus", "cap": c_ephesus,
            "flag_label": "Luwian-Anatolian Crescent & Peak Emblem",
            "svg": _svg_emblem("#14532d", "#052e16", "#86efac", '<path d="M24 44 L48 18 L72 44 Z" fill="none" stroke="#bbf7d0" stroke-width="2.2"/><circle cx="48" cy="34" r="6" fill="#fde047"/>'),
            "core": [{"coords": c_ephesus, "radiusLon": 0.90, "radiusLat": 0.65, "weightFactor": 1.0}, {"coords": c_tarsus, "radiusLon": 0.85, "radiusLat": 0.60, "weightFactor": 0.90}],
            "inf": [{"coords": [26.2385, 39.9574], "radiusLon": 0.90, "radiusLat": 0.65, "weightFactor": 0.84}, {"coords": [28.0403, 38.4883], "radiusLon": 0.95, "radiusLat": 0.68, "weightFactor": 0.82}] + hb_hitt_zones,
            "sum_zh": "青铜晚期小亚细亚西部以阿帕萨（以弗所）为首的阿尔萨瓦联盟与东南奇里乞亚基祖瓦德纳王国处于赫梯与爱琴世界交汇带，见证了特洛伊至乌鲁布伦的铜锡海陆枢纽。",
            "sum_en": "Luwian-speaking Arzawa (centered at Apasa/Ephesus) and Cilician Kizzuwatna (Tarsus) linked Aegean Ahhiyawa networks to Hittite Anatolia before the c. 1180 BCE upheavals.",
            "sum_de": "Arzawa im Westen und Kizzuwatna in Kilikien verbanden die ägäische Welt mit Zentralanatolien bis zum Umbruch um 1180 v. Chr.",
            "cite": f"Wikidata Q649262/Q1047069 (T1 CC0, w={w_wd}); Pleiades 599612/648789/550595 (T1 CC BY 3.0, w={w_plei}); historical-basemaps (T1 GPL-3.0, w={w_hb})",
        },
        {
            "id": "anatolian_neo_hittite_tabal", "group": "anatolian_kingdoms",
            "zh": "小亚细亚诸王国 · 新赫梯城邦与塔巴尔（卡尔凯美什）",
            "en": "Anatolian Kingdoms · Neo-Hittite States & Tabal", "de": "Anatolische Königreiche · Späthethitische Staaten & Tabal",
            "sub_zh": f"崩溃后卢维语城邦延续带 · 卡尔凯美什与卡帕多西亚（{abs(nh_s)}–{abs(nh_e)} BCE）",
            "sub_en": f"Post-Collapse Syro-Hittite & Tabal Principalities ({abs(nh_s)}–{abs(nh_e)} BCE)",
            "sub_de": f"Späthethitische Fürstentümer · Karkemiš & Tabal ({abs(nh_s)}–{abs(nh_e)} v. Chr.)",
            "start": nh_s, "end": nh_e, "color": "#0D9488", "border": "#5EEAD4",
            "cap_zh": "卡尔凯美什 (Carchemish)", "cap_en": "Carchemish", "cap_de": "Karkemiš", "cap": c_carchemish,
            "flag_label": "Luwian Hieroglyphic Seal of Carchemish",
            "svg": _svg_emblem("#115e59", "#042f2e", "#5eead4", '<circle cx="48" cy="32" r="14" fill="none" stroke="#99f6e4" stroke-width="2"/><path d="M40 32 H56 M48 22 V42" stroke="#fde047" stroke-width="2"/>'),
            "core": [{"coords": c_carchemish, "radiusLon": 0.90, "radiusLat": 0.65, "weightFactor": 1.0}, {"coords": c_kanesh, "radiusLon": 0.85, "radiusLat": 0.62, "weightFactor": 0.88}],
            "inf": [{"coords": c_tarsus, "radiusLon": 0.95, "radiusLat": 0.68, "weightFactor": 0.82}, {"coords": c_ugarit, "radiusLon": 0.80, "radiusLat": 0.58, "weightFactor": 0.72}],
            "sum_zh": "哈图沙焚毁后，卡尔凯美什与塔巴尔（中南安纳托利亚）承续赫梯王室血脉与卢维象形文字碑铭传统，在铁器时代初期维持安纳托利亚—叙利亚廊道。",
            "sum_en": "Following Hattusa's fall, Carchemish and Tabal preserved Hittite royal titles and Luwian hieroglyphic inscriptions across southern Anatolia and northern Syria until Assyrian annexation.",
            "sum_de": "Nach dem Fall Hattušas bewahrten Karkemiš und Tabal hethitische Dynastietraditionen und luwische Hieroglyphen bis zur assyrischen Eroberung.",
            "cite": f"Seshat DB (tr_neo_hittite_k/tr_tabal_k, T1 CC BY-SA 4.0, w={w_sesh}); Pleiades 658465 (T1 CC BY 3.0); Wikidata Q283680/Q727710 (T1 CC0)",
        },
        {
            "id": "anatolian_phrygia_lydia", "group": "anatolian_kingdoms",
            "zh": f"小亚细亚诸王国 · {wd_lbl('Q32579','zh','弗里吉亚')}与{wd_lbl('Q620765','zh','吕底亚')}",
            "en": "Anatolian Kingdoms · Phrygia & Lydia", "de": "Anatolische Königreiche · Phrygien & Lydien",
            "sub_zh": f"铁器时代安纳托利亚中西部强权 · 戈尔迪乌姆与萨迪斯（{abs(ph_s)}–{abs(ly_e)} BCE）",
            "sub_en": f"Iron Age Western & Central Anatolia · Gordion & Sardis ({abs(ph_s)}–{abs(ly_e)} BCE)",
            "sub_de": f"Eisenzeitliches Anatolien · Gordion & Sardes ({abs(ph_s)}–{abs(ly_e)} v. Chr.)",
            "start": ph_s, "end": ly_e, "color": "#CA8A04", "border": "#FACC15",
            "cap_zh": "戈尔迪乌姆 / 萨迪斯", "cap_en": "Gordion & Sardis", "cap_de": "Gordion & Sardes", "cap": c_sardis,
            "flag_label": "Lydian-Phrygian Electrum Lion Emblem",
            "svg": _svg_emblem("#854d0e", "#422006", "#fde047", '<circle cx="48" cy="32" r="13" fill="#eab308" stroke="#fef08a" stroke-width="1.8"/><circle cx="48" cy="32" r="5" fill="#713f12"/>'),
            "core": [{"coords": c_gordion, "radiusLon": 1.00, "radiusLat": 0.72, "weightFactor": 0.96}, {"coords": c_sardis, "radiusLon": 1.00, "radiusLat": 0.72, "weightFactor": 1.0}],
            "inf": _cliopatria_zones(fetcher, ["tr_phrygian_k", "tr_lydia_k"]) or _hb_zones(fetcher, "hb_bc700.geojson", ("phryg", "lyd")),
            "sum_zh": "弗里吉亚（戈尔迪乌姆）在前9–前7世纪填补中安纳托利亚权力真空；随后萨迪斯的吕底亚王国首创琥珀金铸币，成为古典时代前夕爱琴—近东桥梁。",
            "sum_en": "Phrygia (Gordion) consolidated central Anatolia in the Early Iron Age before Lydia (Sardis) pioneered coinage and dominated western Anatolia until 546 BCE.",
            "sum_de": "Phrygien (Gordion) und anschließend Lydien (Sardes, Wiege der Münzprägung) prägten das eisenzeitliche Westanatolien.",
            "cite": f"Seshat DB (tr_phrygian_k/tr_lydia_k, T1 CC BY-SA 4.0, w={w_sesh}); Cliopatria (T1 CC BY 4.0, w={w_clio}); Pleiades 609393/550867 (T1 CC BY 3.0); Wikidata Q32579/Q620765 (T1 CC0)",
        },
    ]

    polities: list[dict[str, Any]] = []
    for s in specs:
        polities.append({
            "id": s["id"],
            "polityGroupId": s["group"],
            "boundaryMode": "unbounded",
            "nameZh": s["zh"],
            "nameEn": s["en"],
            "nameDe": s["de"],
            "eraSubtitle": s["sub_zh"],
            "eraSubtitleI18n": {"zh": s["sub_zh"], "en": s["sub_en"], "de": s["sub_de"]},
            "startYear": s["start"],
            "endYear": s["end"],
            "representativeColor": s["color"],
            "borderColor": s["border"],
            "capitalName": s["cap_zh"],
            "capitalNameI18n": {"zh": s["cap_zh"], "en": s["cap_en"], "de": s["cap_de"]},
            "capitalCoords": s["cap"],
            "flagLabel": s["flag_label"],
            "flagSvg": s["svg"],
            "coreZones": s["core"],
            "influenceZones": s["inf"][:6],
            "historicalSummary": s["sum_zh"],
            "summaryI18n": {"zh": s["sum_zh"], "en": s["sum_en"], "de": s["sum_de"]},
            "sourceCitation": s["cite"],
        })
    return polities
