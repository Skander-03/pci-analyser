"""
Recommandation PCI pour un nouveau site.
Retourne TOP_PER_MODULO PCIs par modulo triés par distance max,
sans logique de secteur-en-face (laissé au technicien).
"""

import math
import numpy as np
from collections import defaultdict
from config import PCI_MAX, PCI_MODULO, TOP_PER_MODULO, TOP_BLOCKS, EARTH_RADIUS_M

TOP_PER_MOD = TOP_PER_MODULO


# ── Haversine ─────────────────────────────────────────────────────────────────

def _haversine_m(lat1, lon1, lat2, lon2):
    R  = EARTH_RADIUS_M
    φ1 = math.radians(lat1)
    φ2 = math.radians(lat2)
    dφ = φ2 - φ1
    dλ = math.radians(lon2 - lon1)
    a  = math.sin(dφ / 2) ** 2 + math.cos(φ1) * math.cos(φ2) * math.sin(dλ / 2) ** 2
    return R * 2 * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))


def _haversine_batch(lat, lon, lats: np.ndarray, lons: np.ndarray) -> np.ndarray:
    R  = EARTH_RADIUS_M
    φ1 = math.radians(lat)
    φ2 = np.radians(lats)
    dφ = φ2 - φ1
    dλ = np.radians(lons - lon)
    a  = np.sin(dφ / 2) ** 2 + math.cos(φ1) * np.cos(φ2) * np.sin(dλ / 2) ** 2
    return R * 2 * np.arctan2(np.sqrt(a), np.sqrt(1.0 - a))


# ── Recommandation PCI ────────────────────────────────────────────────────────

def recommend_pci_for_sector(new_lat, new_lon, azimuth, generation, protocol,
                              sites_data, radius_m, excluded_pcis=None,
                              pci_min=None, pci_max=None):
    """
    Retourne les 2 meilleurs PCIs par modulo (6 au total) pour un secteur du
    nouveau site, en excluant les PCIs déjà affectés aux autres secteurs du
    même site (évite les conflits intra).

    Tri par modulo croissant, puis distance max (le plus loin = le plus safe).

    Retourne :
      {recommendations: [{pci, mod3, min_dist_km, nearest_site, safe}], max_pci}
    """
    gen      = generation if generation in PCI_MAX else "LTE"
    max_pci  = PCI_MAX[gen]
    p_min    = int(pci_min) if pci_min is not None else 0
    p_max    = int(pci_max) if pci_max is not None else max_pci
    p_max    = min(p_max, max_pci)
    excluded = set(excluded_pcis or [])

    # ── Index PCI → {site_id: (lat, lon)} filtré par génération (+protocole pour LTE) ──
    pci_to_sites: dict = defaultdict(dict)
    for site in sites_data:
        _sid = site.get("site_id") or site.get("name", "")
        if not _sid:
            continue
        for sec in site["sectors"]:
            if sec.get("generation", "LTE") != gen:
                continue
            if protocol and gen == "LTE":
                sec_proto = sec.get("protocole") or sec.get("protocol") or ""
                if sec_proto and sec_proto != protocol:
                    continue
            for cell in sec["cells"]:
                pci = cell.get("pci")
                if pci is None or pci > max_pci:
                    continue
                pci_to_sites[pci][_sid] = (site["lat"], site["lon"])

    # ── Calcul de la distance min pour chaque PCI candidat ───────────────────
    safe  = []
    risky = []

    for pci in range(p_min, p_max + 1):
        if pci in excluded:
            continue
        mod3    = pci % PCI_MODULO
        entries = dict(pci_to_sites.get(pci, {}))

        if not entries:
            safe.append({
                "pci":          pci,
                "mod3":         mod3,
                "min_dist_km":  None,
                "nearest_site": None,
                "safe":         True,
            })
            continue

        ids    = list(entries.keys())
        coords = np.array(list(entries.values()), dtype=float)
        dists  = _haversine_batch(new_lat, new_lon, coords[:, 0], coords[:, 1])
        idx    = int(np.argmin(dists))
        d      = float(dists[idx])

        rec = {
            "pci":          pci,
            "mod3":         mod3,
            "min_dist_km":  round(d / 1000, 2),
            "nearest_site": ids[idx],
            "safe":         d > radius_m,
        }
        (safe if rec["safe"] else risky).append(rec)

    # ── Tri par distance décroissante (le plus loin = le meilleur) ───────────
    safe.sort(key=lambda r: -(r["min_dist_km"] or float("inf")))
    risky.sort(key=lambda r: -r["min_dist_km"])

    # ── Sélection : TOP_PER_MOD par modulo (safe en priorité) ────────────────
    by_mod: dict = {m: [] for m in range(PCI_MODULO)}

    for r in safe:
        m = r["mod3"]
        if len(by_mod[m]) < TOP_PER_MOD:
            by_mod[m].append(r)

    for r in risky:
        m = r["mod3"]
        if len(by_mod[m]) < TOP_PER_MOD:
            by_mod[m].append(r)

    result = by_mod[0] + by_mod[1] + by_mod[2]

    return {
        "recommendations": result,
        "max_pci":         max_pci,
    }


# ── Recommandation par bloc de PCIs consécutifs ───────────────────────────────

def recommend_pci_block(new_lat, new_lon, generation, num_sectors,
                         sites_data, radius_m, excluded_pcis=None,
                         pci_min=None, pci_max=None, protocol=None):
    """
    Cherche les top 5 blocs de num_sectors PCIs consécutifs.
    Contrainte naturelle : n, n+1, n+2 ont des modulos 0, 1, 2 différents.
    """
    gen      = generation if generation in PCI_MAX else "LTE"
    max_pci  = PCI_MAX[gen]
    p_min    = int(pci_min) if pci_min is not None else 0
    p_max    = int(pci_max) if pci_max is not None else max_pci
    p_max    = min(p_max, max_pci)
    excluded = set(excluded_pcis or [])

    # ── Précalcul distance min pour chaque PCI ────────────────────────────────
    pci_to_sites: dict = defaultdict(dict)
    for site in sites_data:
        _sid = site.get("site_id") or site.get("name", "")
        if not _sid:
            continue
        for sec in site["sectors"]:
            if sec.get("generation", "LTE") != gen:
                continue
            if protocol and gen == "LTE":
                sec_proto = sec.get("protocole") or sec.get("protocol") or ""
                if sec_proto and sec_proto != protocol:
                    continue
            for cell in sec["cells"]:
                pci = cell.get("pci")
                if pci is None or pci > max_pci:
                    continue
                pci_to_sites[pci][_sid] = (site["lat"], site["lon"])

    pci_cache = {}   # pci → {min_dist_km, nearest_site, safe}  |  None si exclu
    for pci in range(p_min, p_max + 1):
        if pci in excluded:
            pci_cache[pci] = None
            continue
        entries = dict(pci_to_sites.get(pci, {}))
        if not entries:
            pci_cache[pci] = {"min_dist_km": None, "nearest_site": None, "safe": True}
            continue
        ids    = list(entries.keys())
        coords = np.array(list(entries.values()), dtype=float)
        dists  = _haversine_batch(new_lat, new_lon, coords[:, 0], coords[:, 1])
        idx    = int(np.argmin(dists))
        d      = float(dists[idx])
        pci_cache[pci] = {
            "min_dist_km":  round(d / 1000, 2),
            "nearest_site": ids[idx],
            "safe":         d > radius_m,
        }

    # ── Construction des blocs ────────────────────────────────────────────────
    blocks = []
    for p in range(p_min, p_max + 2 - num_sectors):
        block_pcis = list(range(p, p + num_sectors))
        if any(pci_cache.get(pp) is None for pp in block_pcis):
            continue   # contient un PCI exclu

        details = []
        for i, pp in enumerate(block_pcis):
            info = pci_cache[pp]
            details.append({
                "pci":          pp,
                "mod3":         pp % PCI_MODULO,
                "sector_idx":   i,
                "min_dist_km":  info["min_dist_km"],
                "nearest_site": info["nearest_site"],
                "safe":         info["safe"],
            })

        dists_vals = [r["min_dist_km"] for r in details if r["min_dist_km"] is not None]
        min_dist   = min(dists_vals) if dists_vals else None
        all_safe   = all(r["safe"] for r in details)

        blocks.append({
            "start_pci":   p,
            "end_pci":     p + num_sectors - 1,
            "pcis":        details,
            "min_dist_km": min_dist,
            "all_safe":    all_safe,
        })

    # Tri : all_safe en priorité, puis min_dist décroissant
    blocks.sort(key=lambda b: (0 if b["all_safe"] else 1, -(b["min_dist_km"] or float("inf"))))

    return {
        "blocks":      blocks[:TOP_BLOCKS],
        "max_pci":     max_pci,
        "num_sectors": num_sectors,
        "has_safe":    any(b["all_safe"] for b in blocks[:5]),
    }
