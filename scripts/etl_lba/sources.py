"""Tier 1-3 license gate, fusion weight calculation, and cached/live HTTP source loader."""

from __future__ import annotations

import csv
import gzip
import hashlib
import json
import os
import urllib.request
from datetime import datetime, timezone
from typing import Any

TIER_WEIGHTS: dict[str, float] = {
    "T1": 1.00,
    "T2": 0.95,
    "T3": 0.90,
    "T4": 0.00,
}

UPSTREAM_SOURCES: dict[str, dict[str, Any]] = {
    "seshat_db": {
        "upstreamSourceId": "seshat_db",
        "name": "Seshat Global History Databank (Core Polities & CrisisDB)",
        "upstreamLicense": "CC BY-SA 4.0",
        "upstreamTier": "T1",
        "sourceWeight": 0.92,
        "temporalFit": 1.00,
        "redistributionPolicy": "share-alike",
        "upstreamDoiOrUrl": "https://seshat-db.com/api/ | DOI:10.5281/zenodo.6642229",
    },
    "cliopatria": {
        "upstreamSourceId": "cliopatria",
        "name": "Cliopatria Global Polity Shapefiles (Seshat)",
        "upstreamLicense": "CC BY 4.0",
        "upstreamTier": "T1",
        "sourceWeight": 0.90,
        "temporalFit": 0.96,
        "redistributionPolicy": "open",
        "upstreamDoiOrUrl": "https://doi.org/10.5281/zenodo.13363121",
    },
    "wikidata": {
        "upstreamSourceId": "wikidata",
        "name": "Wikidata Knowledge Graph (Labels, Dates, Coordinates, Events)",
        "upstreamLicense": "CC0 1.0",
        "upstreamTier": "T1",
        "sourceWeight": 0.88,
        "temporalFit": 0.95,
        "redistributionPolicy": "open",
        "upstreamDoiOrUrl": "https://www.wikidata.org/w/api.php",
    },
    "pleiades": {
        "upstreamSourceId": "pleiades",
        "name": "Pleiades Gazetteer of the Ancient World",
        "upstreamLicense": "CC BY 3.0",
        "upstreamTier": "T1",
        "sourceWeight": 0.86,
        "temporalFit": 0.96,
        "redistributionPolicy": "open",
        "upstreamDoiOrUrl": "https://pleiades.stoa.org/downloads",
    },
    "historical_basemaps": {
        "upstreamSourceId": "historical_basemaps",
        "name": "aourednik/historical-basemaps (1500/1000/700 BCE Snapshots)",
        "upstreamLicense": "GPL-3.0",
        "upstreamTier": "T1",
        "sourceWeight": 0.72,
        "temporalFit": 0.90,
        "redistributionPolicy": "share-alike",
        "upstreamDoiOrUrl": "https://github.com/aourednik/historical-basemaps",
    },
    "reba_2016": {
        "upstreamSourceId": "reba_2016",
        "name": "Reba, Reitsma & Seto (2016) Modelski & Chandler Urban Populations",
        "upstreamLicense": "CC BY 4.0",
        "upstreamTier": "T1",
        "sourceWeight": 0.90,
        "temporalFit": 0.98,
        "redistributionPolicy": "open",
        "upstreamDoiOrUrl": "https://doi.org/10.1038/sdata.2016.34",
    },
    "smithsonian_gvp": {
        "upstreamSourceId": "smithsonian_gvp",
        "name": "Smithsonian Institution Global Volcanism Program (VOTW WFS)",
        "upstreamLicense": "CC0 / Open Scientific Data (Attribution Required)",
        "upstreamTier": "T1",
        "sourceWeight": 0.95,
        "temporalFit": 0.94,
        "redistributionPolicy": "open",
        "upstreamDoiOrUrl": "https://webservices.volcano.si.edu/geoserver/GVP-VOTW/ows",
    },
    "awmc_geodata": {
        "upstreamSourceId": "awmc_geodata",
        "name": "Ancient World Mapping Center (AWMC Geodata Roads)",
        "upstreamLicense": "ODbL 1.0",
        "upstreamTier": "T1",
        "sourceWeight": 0.93,
        "temporalFit": 0.85,
        "redistributionPolicy": "share-alike",
        "upstreamDoiOrUrl": "https://github.com/AWMC/geodata",
    },
    "whg_owtrad": {
        "upstreamSourceId": "whg_owtrad",
        "name": "World Historical Gazetteer / Old World Trade Routes (OWTRAD)",
        "upstreamLicense": "CC BY-NC 2.5 (OWTRAD) / CC BY 4.0 (WHG Index)",
        "upstreamTier": "T2",
        "sourceWeight": 0.94,
        "temporalFit": 0.92,
        "redistributionPolicy": "non-commercial-only",
        "upstreamDoiOrUrl": "https://whgazetteer.org/api/index/?dataset=owtrad",
    },
    "openalex": {
        "upstreamSourceId": "openalex",
        "name": "OpenAlex Scholarly Works Catalog (Books & Paleoclimate DOIs)",
        "upstreamLicense": "CC0 1.0",
        "upstreamTier": "T1",
        "sourceWeight": 0.95,
        "temporalFit": 1.00,
        "redistributionPolicy": "open",
        "upstreamDoiOrUrl": "https://api.openalex.org/works",
    },
    "openlibrary": {
        "upstreamSourceId": "openlibrary",
        "name": "Internet Archive Open Library Catalog",
        "upstreamLicense": "CC0 1.0",
        "upstreamTier": "T1",
        "sourceWeight": 0.84,
        "temporalFit": 1.00,
        "redistributionPolicy": "open",
        "upstreamDoiOrUrl": "https://openlibrary.org/search.json",
    },
}


def validate_source_tier(source_id: str) -> dict[str, Any]:
    """Reject Tier 4 or unknown sources; return validated metadata."""
    meta = UPSTREAM_SOURCES.get(source_id)
    if not meta:
        raise ValueError(f"Unknown upstream source rejected by compliance gate: {source_id}")
    tier = meta["upstreamTier"]
    if tier == "T4" or TIER_WEIGHTS.get(tier, 0.0) <= 0.0:
        raise ValueError(f"Tier 4 source forbidden by policy: {source_id}")
    return meta


def effective_weight(source_id: str) -> float:
    """Compute EffectiveWeight = W_authority * W_temporal_fit * W_license_tier."""
    meta = validate_source_tier(source_id)
    w_auth = float(meta["sourceWeight"])
    w_temp = float(meta["temporalFit"])
    w_lic = TIER_WEIGHTS[meta["upstreamTier"]]
    return round(w_auth * w_temp * w_lic, 4)


def deterministic_id(prefix: str, slug_seed: str) -> str:
    """Generate deterministic IDs matching src/shared/dataValidator.ts conventions."""
    slug = "".join(ch if ch.isalnum() else "_" for ch in slug_seed.lower()).strip("_")
    slug = "_".join(part for part in slug.split("_") if part)[:32] or "item"
    digest = hashlib.sha256(slug_seed.encode("utf-8")).hexdigest()[:8]
    return f"{prefix}_{slug}_{digest}"


class CacheFetcher:
    """Reads existing cached upstream payloads across search dirs, fetching live if absent."""

    UA = "ClioAtlasETL/1.0 (https://github.com/clio-atlas; non-profit historical GIS)"

    def __init__(self, cache_dirs: list[str], primary_cache: str) -> None:
        self.cache_dirs = [d for d in cache_dirs if os.path.isdir(d)]
        self.primary_cache = primary_cache
        os.makedirs(self.primary_cache, exist_ok=True)
        self.retrieved_at = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        self.consumed_sources: set[str] = set()

    def resolve_path(self, filename: str) -> str | None:
        for d in [self.primary_cache, *self.cache_dirs]:
            p = os.path.join(d, filename)
            if os.path.isfile(p):
                return p
        return None

    def load_json(self, filename: str, live_url: str | None = None, source_id: str | None = None) -> Any:
        if source_id:
            validate_source_tier(source_id)
        existing = self.resolve_path(filename)
        if existing:
            with open(existing, "r", encoding="utf-8") as fh:
                data = json.load(fh)
            if source_id and data:
                self.consumed_sources.add(source_id)
            return data
        if not live_url:
            raise FileNotFoundError(f"Cached file missing and no live_url given: {filename}")
        req = urllib.request.Request(live_url, headers={"User-Agent": self.UA, "Accept": "application/json"})
        with urllib.request.urlopen(req, timeout=30) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        out = os.path.join(self.primary_cache, filename)
        with open(out, "w", encoding="utf-8") as fh:
            json.dump(data, fh, ensure_ascii=False)
        if source_id and data:
            self.consumed_sources.add(source_id)
        return data

    def load_csv_rows(
        self,
        filename: str,
        encoding: str = "latin-1",
        source_id: str | None = None,
    ) -> list[dict[str, str]]:
        if source_id:
            validate_source_tier(source_id)
        path = self.resolve_path(filename)
        if not path:
            raise FileNotFoundError(f"Missing cached CSV: {filename}")
        if filename.endswith(".gz"):
            with gzip.open(path, "rt", encoding=encoding, errors="replace") as fh:
                rows = list(csv.DictReader(fh))
        else:
            with open(path, "r", encoding=encoding, errors="replace") as fh:
                rows = list(csv.DictReader(fh))
        if source_id and rows:
            self.consumed_sources.add(source_id)
        return rows

    def load_pleiades_by_ids(self, target_ids: set[str]) -> dict[str, dict[str, str]]:
        validate_source_tier("pleiades")
        path = self.resolve_path("pleiades-places-latest.csv.gz")
        if not path:
            return {}
        out: dict[str, dict[str, str]] = {}
        with gzip.open(path, "rt", encoding="utf-8", errors="replace") as fh:
            for row in csv.DictReader(fh):
                pid = (row.get("id") or "").strip()
                if pid in target_ids:
                    out[pid] = row
                    if len(out) == len(target_ids):
                        break
        if out:
            self.consumed_sources.add("pleiades")
        return out


def build_provenance_ledger(
    retrieved_at: str,
    record_counts: dict[str, int],
    consumed_sources: set[str] | list[str] | None = None,
) -> dict[str, Any]:
    """Emit companion provenance ledger for actually consumed sources per docs/ETL_UPSTREAM_DATA_SOURCES.md."""
    allowed = set(consumed_sources) if consumed_sources is not None else set(UPSTREAM_SOURCES.keys())
    entries = []
    for sid in UPSTREAM_SOURCES:
        if sid not in allowed:
            continue
        meta = validate_source_tier(sid)
        entries.append({
            "upstreamSourceId": meta["upstreamSourceId"],
            "name": meta["name"],
            "upstreamLicense": meta["upstreamLicense"],
            "upstreamTier": meta["upstreamTier"],
            "sourceWeight": meta["sourceWeight"],
            "temporalFit": meta["temporalFit"],
            "licenseTierFactor": TIER_WEIGHTS[meta["upstreamTier"]],
            "EffectiveWeight": effective_weight(sid),
            "redistributionPolicy": meta["redistributionPolicy"],
            "upstreamDoiOrUrl": meta["upstreamDoiOrUrl"],
            "retrievedAt": retrieved_at,
        })
    return {
        "bundlePath": "data/exports/near_east_lba_collapse_1600_600bce.json",
        "schemaVersion": "1.0.0",
        "nonProfitStatus": "Non-Profit Open-Source & Public Humanities (Clio Atlas)",
        "tier4Rejected": True,
        "weightFormula": "EffectiveWeight = W_authority * W_temporal_fit * W_license_tier",
        "retrievedAt": retrieved_at,
        "recordCounts": record_counts,
        "sources": entries,
    }
