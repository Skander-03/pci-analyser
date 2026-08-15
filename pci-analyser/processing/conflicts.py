import numpy as np
from collections import defaultdict
from config import CONFLICT_RADIUS_M, EARTH_RADIUS_M


def _haversine_matrix(lats: np.ndarray, lons: np.ndarray) -> np.ndarray:
    """Vectorized haversine: returns N×N distance matrix in metres."""
    R      = EARTH_RADIUS_M
    lats_r = np.radians(lats)
    lons_r = np.radians(lons)
    lat1   = lats_r[:, None]
    lat2   = lats_r[None, :]
    dlat   = lat2 - lat1
    dlon   = np.radians(lons)[None, :] - np.radians(lons)[:, None]
    a      = np.sin(dlat / 2) ** 2 + np.cos(lat1) * np.cos(lat2) * np.sin(dlon / 2) ** 2
    return R * 2 * np.arctan2(np.sqrt(a), np.sqrt(1.0 - a))


def detect_conflicts(sites_data: list, radius_m: float = CONFLICT_RADIUS_M) -> dict:
    pci_index = defaultdict(list)

    for site in sites_data:
        for sec in site["sectors"]:
            proto = sec.get("protocole", "OTHER")
            gen   = sec.get("generation", "LTE")
            if proto == "OTHER":
                continue
            pci_set = {c["pci"] for c in sec["cells"] if c.get("protocole") == proto}
            for pci in pci_set:
                pci_index[(gen, proto, pci)].append({
                    "site_id":   site["site_id"],
                    "sector_id": sec["id"],
                    "label":     sec["label"],
                    "lat":       site["lat"],
                    "lon":       site["lon"],
                    "pci":       pci,
                    "proto":     proto,
                })

    conflicts_by_sector = defaultdict(list)
    conflict_list       = []
    seen_pairs          = set()

    for (gen, proto, pci), sectors in pci_index.items():
        n = len(sectors)
        if n < 2:
            continue

        lats      = np.array([s["lat"]     for s in sectors])
        lons      = np.array([s["lon"]     for s in sectors])
        site_ids  = np.array([s["site_id"] for s in sectors])

        dist_mat  = _haversine_matrix(lats, lons)

        # Upper triangle: within radius and different physical sites
        same_site  = site_ids[:, None] == site_ids[None, :]
        valid_mask = np.triu(dist_mat <= radius_m, k=1) & ~same_site
        ii, jj     = np.where(valid_mask)

        for i, j in zip(ii.tolist(), jj.tolist()):
            s1, s2   = sectors[i], sectors[j]
            pair_key = tuple(sorted([s1["sector_id"], s2["sector_id"]]))
            if pair_key in seen_pairs:
                continue
            seen_pairs.add(pair_key)

            dist_km = round(float(dist_mat[i, j]) / 1000, 2)
            conflicts_by_sector[s1["sector_id"]].append({
                "pci": pci, "proto": proto,
                "site_id": s2["site_id"], "sector_id": s2["sector_id"],
                "label": s2["label"], "distance_km": dist_km,
                "lat": s2["lat"], "lon": s2["lon"],
            })
            conflicts_by_sector[s2["sector_id"]].append({
                "pci": pci, "proto": proto,
                "site_id": s1["site_id"], "sector_id": s1["sector_id"],
                "label": s1["label"], "distance_km": dist_km,
                "lat": s1["lat"], "lon": s1["lon"],
            })
            conflict_list.append({
                "pci": pci, "proto": proto,
                "site_a": s1["site_id"], "sector_a": s1["sector_id"],
                "label_a": s1["label"], "lat_a": s1["lat"], "lon_a": s1["lon"],
                "site_b": s2["site_id"], "sector_b": s2["sector_id"],
                "label_b": s2["label"], "lat_b": s2["lat"], "lon_b": s2["lon"],
                "distance_km": dist_km,
            })

    return {
        "by_sector": dict(conflicts_by_sector),
        "list":      conflict_list,
    }
