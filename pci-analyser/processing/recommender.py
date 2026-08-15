from collections import defaultdict
import numpy as np
from config import PCI_MAX_LTE as MAX_PCI, TOP_RECOMMENDATIONS as TOP_N, EARTH_RADIUS_M, PCI_MODULO


def _haversine_batch(lat: float, lon: float,
                     lats: np.ndarray, lons: np.ndarray) -> np.ndarray:
    """Haversine vectorisé : distances en mètres de (lat,lon) vers N points."""
    R    = EARTH_RADIUS_M
    lat1 = np.radians(lat)
    lat2 = np.radians(lats)
    dlat = lat2 - lat1
    dlon = np.radians(lons - lon)
    a    = np.sin(dlat / 2) ** 2 + np.cos(lat1) * np.cos(lat2) * np.sin(dlon / 2) ** 2
    return R * 2 * np.arctan2(np.sqrt(a), np.sqrt(1.0 - a))


def _build_indexes(sites_data: list) -> tuple:
    """
    Construit les index une seule fois à partir de sites_data.
    Retourne (pci_to_sites, site_sector_pcis, pci_by_mod).
    """
    pci_to_sites     = defaultdict(dict)          # pci → {site_id: (lat, lon)}
    site_sector_pcis = defaultdict(lambda: defaultdict(set))  # site_id → sector_id → set(pcis)
    pci_by_mod       = defaultdict(set)            # modulo → set of pcis présents dans le réseau

    for site in sites_data:
        sid = site.get("site_id") or site.get("name", "")
        if not sid:
            continue
        for sec in site["sectors"]:
            sec_id = sec.get("id") or sec.get("label", "?")
            for cell in sec["cells"]:
                pci = cell.get("pci")
                if pci is None:
                    continue
                pci_to_sites[pci][sid] = (site["lat"], site["lon"])
                site_sector_pcis[sid][sec_id].add(pci)
                pci_by_mod[pci % PCI_MODULO].add(pci)

    return pci_to_sites, site_sector_pcis, pci_by_mod


def get_recommendations_for_conflict(cf: dict, sites_data: list, radius_m: float) -> dict:
    """
    Calcule les recommandations pour UN SEUL conflit (chargement à la demande).
    Retourne {"recs_a": [...], "recs_b": [...]}.
    """
    pci_to_sites, site_sector_pcis, pci_by_mod = _build_indexes(sites_data)

    other_a = {p for s_id, pcis in site_sector_pcis[cf["site_a"]].items()
               if s_id != cf["sector_a"] for p in pcis}
    other_b = {p for s_id, pcis in site_sector_pcis[cf["site_b"]].items()
               if s_id != cf["sector_b"] for p in pcis}

    return {
        "recs_a": _recommend(cf["lat_a"], cf["lon_a"], cf["pci"], cf["site_a"],
                             other_a, pci_to_sites, pci_by_mod, radius_m),
        "recs_b": _recommend(cf["lat_b"], cf["lon_b"], cf["pci"], cf["site_b"],
                             other_b, pci_to_sites, pci_by_mod, radius_m),
    }


def _recommend(lat, lon, current_pci, site_id,
               excluded_pcis, pci_to_sites, pci_by_mod, radius_m):
    mod   = current_pci % PCI_MODULO
    safe  = []
    risky = []

    # Tous les PCIs du même modulo présents dans le réseau + quelques PCIs libres
    dataset_cands = {
        p for p in pci_by_mod.get(mod, set())
        if p != current_pci and p not in excluded_pcis
    }
    free_cands: set = set()
    for p in range(mod, MAX_PCI + 1, 3):
        if len(free_cands) >= TOP_N:
            break
        if p != current_pci and p not in excluded_pcis and p not in dataset_cands:
            free_cands.add(p)

    for p in sorted(dataset_cands | free_cands):
        entries   = pci_to_sites.get(p, {})
        neighbors = {sid: coords for sid, coords in entries.items() if sid != site_id}

        if not neighbors:
            safe.append({"pci": p, "min_dist_km": None, "nearest_site": None, "safe": True})
            continue

        ids    = list(neighbors.keys())
        coords = np.array(list(neighbors.values()), dtype=float)
        dists  = _haversine_batch(lat, lon, coords[:, 0], coords[:, 1])
        idx    = int(np.argmin(dists))
        d      = float(dists[idx])

        rec = {
            "pci":          p,
            "min_dist_km":  round(d / 1000, 2),
            "nearest_site": ids[idx],
            "safe":         d > radius_m,
        }
        (safe if rec["safe"] else risky).append(rec)

    safe.sort(key=lambda r: -(r["min_dist_km"] or float("inf")))
    risky.sort(key=lambda r: -r["min_dist_km"])

    result = safe[:TOP_N]
    if len(result) < TOP_N:
        result += risky[:TOP_N - len(result)]
    return result
