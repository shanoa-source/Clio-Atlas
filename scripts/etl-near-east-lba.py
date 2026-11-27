#!/usr/bin/env python3
"""Thin CLI entrypoint for Near East & Anatolia LBA Collapse (1600-600 BCE) ETL."""

from __future__ import annotations

import json
import os
import sys
from datetime import datetime, timezone

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.dirname(SCRIPT_DIR)
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from etl_lba import (  # noqa: E402
    CacheFetcher,
    build_books,
    build_custom_events,
    build_mortality_catastrophes,
    build_polities,
    build_population_nodes,
    build_provenance_ledger,
    build_transport_routes,
)

SHARED_CACHE = "/home/cb/.gemini/antigravity/scratch/teamwork_tmp/47c1adeb-45f8-4e3a-87b8-84d9dc0b4be3/clio_lba_cache"
OWN_CACHE = "/home/cb/.gemini/antigravity/scratch/teamwork_tmp/e0c9ef52-1415-48d1-b449-5c075e450b26/clio_lba_cache"

BUNDLE_OUT = os.path.join(REPO_ROOT, "data/exports/near_east_lba_collapse_1600_600bce.json")
PROV_OUT = os.path.join(REPO_ROOT, "data/exports/near_east_lba_collapse_1600_600bce.provenance.json")

PLEIADES_TARGET_IDS = {
    "283602441", "964671598", "58129442", "893945", "874621", "894019",
    "893988", "893951", "912910", "912986", "912936", "459393126",
    "964673805", "863785", "658465", "648789", "599612", "609393",
    "550867", "668295", "599799",
}


def main() -> None:
    os.makedirs(os.path.dirname(BUNDLE_OUT), exist_ok=True)
    fetcher = CacheFetcher(cache_dirs=[OWN_CACHE, SHARED_CACHE], primary_cache=OWN_CACHE)
    pleiades = fetcher.load_pleiades_by_ids(PLEIADES_TARGET_IDS)

    polities = build_polities(fetcher, pleiades)
    population_nodes = build_population_nodes(fetcher, pleiades)
    mortality_catastrophes = build_mortality_catastrophes(fetcher, pleiades)
    transport_routes = build_transport_routes(fetcher, pleiades)
    custom_events = build_custom_events(fetcher, pleiades)
    books = build_books(fetcher)

    now_utc = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    bundle = {
        "schemaVersion": "1.0.0",
        "updatedAt": now_utc,
        "polities": polities,
        "territories": [],
        "populationNodes": population_nodes,
        "nightLightNodes": [],
        "transportRoutes": transport_routes,
        "speciesDiscoveries": [],
        "mortalityCatastrophes": mortality_catastrophes,
        "spaceMissions": [],
        "books": books,
        "customEvents": custom_events,
    }

    counts = {
        "polities": len(polities),
        "territories": 0,
        "populationNodes": len(population_nodes),
        "transportRoutes": len(transport_routes),
        "mortalityCatastrophes": len(mortality_catastrophes),
        "customEvents": len(custom_events),
        "books": len(books),
    }
    provenance = build_provenance_ledger(now_utc, counts, fetcher.consumed_sources)

    with open(BUNDLE_OUT, "w", encoding="utf-8") as fh:
        json.dump(bundle, fh, ensure_ascii=False, indent=2)
    with open(PROV_OUT, "w", encoding="utf-8") as fh:
        json.dump(provenance, fh, ensure_ascii=False, indent=2)

    print("Wrote bundle:", BUNDLE_OUT)
    print("Wrote provenance:", PROV_OUT)
    print("Counts:", counts)
    print("Consumed sources:", sorted(fetcher.consumed_sources))


if __name__ == "__main__":
    main()
