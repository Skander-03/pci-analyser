"""
Moteur de recommandations pour les conflits système (Collision / Confusion).

Règles clés :
  Collision (src_pci == cf_pci)
    → Changer PCI d'un des deux sites (pas de suppression voisinage)
    → Choisir le site avec le moins de voisins
    → 1 seule action

  Confusion (src_pci != cf_pci)
    → Source a N sites distincts avec le même cf_pci comme voisins
    → Besoin de N-1 actions pour revenir à 1 seul voisin avec ce PCI
    → Chaque action : supprimer voisinage (si faisable) OU changer PCI
    → Dédupliqué par SITE unique (pas par cellule)

  Root cause : le site qui apparaît dans le plus grand nombre de conflits
               avec ce conflict_pci est identifié comme cause racine.

  Sélection des candidats PCI (dans _recommend_pci) :
    1. Même modulo que le PCI conflictuel.
    2. Constituer excluded_pcis = voisins directs ∪ voisins-des-voisins ∪ réservés.
       - Voisins directs : exclure pour ne pas créer un conflit immédiat.
       - Voisins des voisins (2e niveau) : si le site B voisin de A a déjà
         un voisin C avec le PCI p, affecter p à A ferait voir à B deux voisins
         avec p → nouvelle confusion. On exclut donc p également.
       - Réservés : PCIs déjà affectés par des solutions appliquées côté UI.
    3. Plage primaire = même génération (NR 504–1007 / LTE 0–503).
       Si < TOP_N candidats → déborde sur l'autre plage (dernier recours).
    4. Trier du plus loin au plus proche.
       Un PCI non utilisé nulle part (libre) est traité comme distance infinie.
    5. Chaque candidat porte un champ `reason` (texte explicatif)
       et `from_fallback` (True si hors plage génération primaire).
"""
import math
from collections import defaultdict, Counter
from config import EARTH_RADIUS_M, PCI_MAX_NR, PCI_MODULO

NR_PCI_START        = 504
NR_PCI_MAX          = PCI_MAX_NR
TOP_N_PCI           = 3
MAX_INTERMEDIATE    = 5
DEFAULT_RADIUS_M    = 3_500
DEFAULT_THRESHOLD_M = 8_000
INTERMEDIATE_TOL    = 1.30


# ─────────────────────────── helpers géométrie ────────────────────────────────

def _haversine_m(lat1, lon1, lat2, lon2) -> float:
    R = EARTH_RADIUS_M
    p = math.pi / 180
    a = (math.sin((lat2 - lat1) * p / 2) ** 2
         + math.cos(lat1 * p) * math.cos(lat2 * p)
         * math.sin((lon2 - lon1) * p / 2) ** 2)
    return R * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def _get_site(sites_data: list, canonical_id: str) -> dict | None:
    for s in sites_data:
        if s["site_id"] == canonical_id:
            return s
    return None


# ─────────────────────────── sites intermédiaires ─────────────────────────────

def _intermediate_sites(src_lat, src_lon, dst_lat, dst_lon,
                        sites_data: list) -> list:
    dist_ab = _haversine_m(src_lat, src_lon, dst_lat, dst_lon)
    corridor = []
    for site in sites_data:
        slat, slon = site["lat"], site["lon"]
        if abs(slat - src_lat) < 1e-6 and abs(slon - src_lon) < 1e-6:
            continue
        if abs(slat - dst_lat) < 1e-6 and abs(slon - dst_lon) < 1e-6:
            continue
        dac = _haversine_m(src_lat, src_lon, slat, slon)
        dcb = _haversine_m(slat, slon, dst_lat, dst_lon)
        if dac + dcb <= dist_ab * INTERMEDIATE_TOL:
            corridor.append({
                "site_id":          site.get("site_id") or site.get("name", ""),
                "dist_from_src_km": round(dac / 1000, 1),
            })
    corridor.sort(key=lambda x: x["dist_from_src_km"])
    return corridor[:MAX_INTERMEDIATE]


# ─────────────────────────── candidats PCI ────────────────────────────────────

def _pci_usage(sites_data: list) -> dict:
    usage = defaultdict(list)
    for site in sites_data:
        _sid = site.get("site_id") or site.get("name", "")
        if not _sid:
            continue
        for sec in site["sectors"]:
            for cell in sec["cells"]:
                pci = cell.get("pci")
                if pci is None:
                    continue
                usage[pci].append((site["lat"], site["lon"], _sid))
    return usage


def _get_neighbor_pcis(site_can: str, neighbors_index: dict,
                       sites_data: list) -> set:
    """PCIs utilisés par les voisins directs déclarés de site_can."""
    entry = neighbors_index.get(site_can, {})
    neighbor_cans = {nb["neighbor_canonical_id"]
                     for nb in entry.get("neighbors", [])}
    pcis: set = set()
    for ncan in neighbor_cans:
        site = _get_site(sites_data, ncan)
        if site:
            for sec in site["sectors"]:
                for cell in sec["cells"]:
                    if cell.get("pci") is not None:
                        pcis.add(cell["pci"])
    return pcis


def _get_second_hop_pcis(site_can: str, neighbors_index: dict,
                         sites_data: list) -> set:
    """
    PCIs utilisés par les voisins des voisins de site_can (2e niveau).

    Logique : si le site A prend le PCI p, et qu'un voisin direct B de A
    a déjà un voisin C utilisant p, alors B verra deux voisins (A et C)
    avec le même PCI → nouvelle confusion chez B. On exclut donc p.

    On ignore le site lui-même et ses voisins directs (déjà dans _get_neighbor_pcis).
    """
    entry = neighbors_index.get(site_can, {})
    direct_cans = {nb["neighbor_canonical_id"]
                   for nb in entry.get("neighbors", [])}
    pcis: set = set()
    for ncan in direct_cans:
        nb_entry = neighbors_index.get(ncan, {})
        for nb2 in nb_entry.get("neighbors", []):
            nb2_can = nb2["neighbor_canonical_id"]
            if nb2_can == site_can or nb2_can in direct_cans:
                continue
            nb2_site = _get_site(sites_data, nb2_can)
            if nb2_site:
                for sec in nb2_site["sectors"]:
                    for cell in sec["cells"]:
                        if cell.get("pci") is not None:
                            pcis.add(cell["pci"])
    return pcis


def _recommend_pci(current_pci: int, site_lat: float, site_lon: float,
                   sites_data: list, excluded_pcis: set,
                   force_mod: int | None = None,
                   pci_range: tuple | None = None) -> list:
    """
    Candidats PCI triés du plus loin au plus proche.

    force_mod : si fourni, cherche des candidats de ce modulo (pas celui de current_pci).
                La génération (LTE/NR) reste déterminée par current_pci.
    excluded_pcis : voisins directs + voisins des voisins + réservés.

    Retourne jusqu'à TOP_N_PCI candidats avec : pci, min_dist_km, using_site, reason, from_fallback
    """
    mod       = force_mod if force_mod is not None else current_pci % PCI_MODULO
    is_nr     = current_pci >= NR_PCI_START
    _all_usage = _pci_usage(sites_data)

    # Quand une plage explicite couvre les deux générations, n'utiliser que
    # l'usage de la même génération pour que les PCI LTE (0-503) apparaissent
    # "libres" dans une recommandation NR (et vice-versa).
    if pci_range is not None:
        gen_lo = NR_PCI_START if is_nr else 0
        gen_hi = NR_PCI_MAX   if is_nr else (NR_PCI_START - 1)
        usage  = {p: v for p, v in _all_usage.items() if gen_lo <= p <= gen_hi}
    else:
        usage  = _all_usage

    def _candidates_in_range(pci_start: int, pci_max: int,
                              from_fallback: bool = False) -> list:
        s   = pci_start
        rem = s % PCI_MODULO
        if rem != mod:
            s += (mod - rem) % PCI_MODULO
        result = []
        for p in range(s, pci_max + 1, PCI_MODULO):
            if p == current_pci or p in excluded_pcis:
                continue
            users_full = [
                (la, lo, sid) for la, lo, sid in usage.get(p, [])
                if not (abs(la - site_lat) < 1e-5 and abs(lo - site_lon) < 1e-5)
            ]
            if users_full:
                dists = [(_haversine_m(site_lat, site_lon, la, lo), sid)
                         for la, lo, sid in users_full]
                min_dist_m, nearest_sid = min(dists, key=lambda x: x[0])
            else:
                min_dist_m  = float("inf")
                nearest_sid = None

            # Texte explicatif pour l'UI
            if min_dist_m == float("inf"):
                reason = "Non utilisé dans le réseau"
                if from_fallback:
                    reason += f" (plage {'LTE' if is_nr else 'NR'})"
            else:
                d_km     = round(min_dist_m / 1000, 2)
                site_str = f" par {nearest_sid}" if nearest_sid else ""
                reason   = f"Hors voisinage — utilisé à {d_km} km{site_str}"
                if from_fallback:
                    reason += f" (plage {'LTE' if is_nr else 'NR'})"

            result.append({
                "pci":          p,
                "min_dist_km":  round(min_dist_m / 1000, 2) if min_dist_m != float("inf") else None,
                "using_site":   nearest_sid,
                "reason":       reason,
                "from_fallback": from_fallback,
            })
        # Farthest first — None/libre = infini → meilleur rang
        result.sort(key=lambda c: -(c["min_dist_km"] if c["min_dist_km"] is not None
                                    else float("inf")))
        return result

    if pci_range is not None:
        # Plage forcée par le frontend (ex. 0–1007 quand la règle 504 est désactivée)
        top = _candidates_in_range(pci_range[0], pci_range[1])[:TOP_N_PCI]
    elif is_nr:
        primary_range   = (NR_PCI_START, NR_PCI_MAX)
        secondary_range = (0, NR_PCI_START - 1)
        top = _candidates_in_range(primary_range[0], primary_range[1])[:TOP_N_PCI]
        if len(top) < TOP_N_PCI:
            fallback = _candidates_in_range(secondary_range[0], secondary_range[1],
                                            from_fallback=True)
            top += fallback[:TOP_N_PCI - len(top)]
    else:
        primary_range   = (0, NR_PCI_START - 1)
        secondary_range = (NR_PCI_START, NR_PCI_MAX)
        top = _candidates_in_range(primary_range[0], primary_range[1])[:TOP_N_PCI]
        if len(top) < TOP_N_PCI:
            fallback = _candidates_in_range(secondary_range[0], secondary_range[1],
                                            from_fallback=True)
            top += fallback[:TOP_N_PCI - len(top)]
    return top


def _recommend_pci_all_modulos(current_pci: int, site_lat: float, site_lon: float,
                                sites_data: list, excluded_pcis: set,
                                pci_range: tuple | None = None) -> dict:
    """
    Lance _recommend_pci pour chacun des 3 modulos (0, 1, 2).
    La génération (LTE/NR) et les exclusions restent identiques pour les 3 appels.
    Retourne {0: [...], 1: [...], 2: [...]}.
    """
    return {
        mod: _recommend_pci(current_pci, site_lat, site_lon,
                            sites_data, excluded_pcis, force_mod=mod,
                            pci_range=pci_range)
        for mod in range(PCI_MODULO)
    }


# ─────────────────────────── action unique ────────────────────────────────────

def _make_action(source_can: str, src_site: dict,
                 target_can: str, cf_entries_for_target: list,
                 src_radius_m: float, cf_radius_m: float,
                 sites_data: list, cell_details: dict,
                 neighbors_index: dict,
                 reserved_pcis: frozenset = frozenset(),
                 force_pci_only: bool = False,
                 is_confusion: bool = False,
                 n_total_sources: int = 1,
                 threshold_override_m: float | None = None) -> dict:
    cf_site    = _get_site(sites_data, target_can)
    system_pci = next((cf.get("recommended_pci") for cf in cf_entries_for_target
                       if cf.get("recommended_pci")), None)
    target_pci = next((cf.get("conflict_pci") for cf in cf_entries_for_target), None)

    # ── Option A : supprimer voisinage ─────────────────────────────────────
    if not force_pci_only and cf_site:
        dist_m    = _haversine_m(src_site["lat"], src_site["lon"],
                                 cf_site["lat"],  cf_site["lon"])
        dist_km   = round(dist_m / 1000, 2)
        threshold = threshold_override_m if threshold_override_m is not None \
                    else DEFAULT_THRESHOLD_M
        if dist_m > threshold:
            inter = _intermediate_sites(src_site["lat"], src_site["lon"],
                                        cf_site["lat"],  cf_site["lon"],
                                        sites_data)
            option_remove = {
                "feasible":           len(inter) > 0,
                "distance_km":        dist_km,
                "threshold_km":       round(threshold / 1000, 2),
                "intermediate_sites": inter,
                "reason":             None if inter else "Aucun site intermédiaire trouvé",
            }
        else:
            reasons = [f"Trop proche ({dist_km} km ≤ {threshold/1000:.1f} km)"]
            if n_total_sources > 1:
                reasons.append(
                    f"{n_total_sources} sites sources affectés — "
                    f"la suppression ne résoudrait pas tout le groupe"
                )
            option_remove = {
                "feasible":           False,
                "distance_km":        dist_km,
                "threshold_km":       round(threshold / 1000, 2),
                "intermediate_sites": [],
                "reason":             " · ".join(reasons),
            }
    else:
        option_remove = {
            "feasible":           False,
            "distance_km":        None,
            "threshold_km":       None,
            "intermediate_sites": [],
            "reason":             "Site hors carte" if not cf_site else "Non applicable (collision)",
        }

    # ── Option B : changer PCI ─────────────────────────────────────────────
    src_nb = cell_details.get(source_can, {}).get("total_neighbor_count", 999)
    cf_nb  = cell_details.get(target_can,  {}).get("total_neighbor_count", 999)

    if is_confusion:
        # Confusion : toujours cibler le site porteur du PCI conflictuel,
        # pas le site source (qui est victime, pas cause).
        change_can = target_can
        change_pci = target_pci
        change_lat = cf_site["lat"] if cf_site else None
        change_lon = cf_site["lon"] if cf_site else None
        change_nb  = cf_nb
    elif cf_nb <= src_nb:
        # Collision : changer le site avec le moins de voisins
        change_can = target_can
        change_pci = target_pci
        change_lat = cf_site["lat"] if cf_site else None
        change_lon = cf_site["lon"] if cf_site else None
        change_nb  = cf_nb
    else:
        change_can = source_can
        change_pci = next((cf.get("source_pci") for cf in cf_entries_for_target), target_pci)
        change_lat = src_site["lat"]
        change_lon = src_site["lon"]
        change_nb  = src_nb

    if change_lat is not None and change_pci is not None:
        direct   = _get_neighbor_pcis(change_can, neighbors_index, sites_data)
        second   = _get_second_hop_pcis(change_can, neighbors_index, sites_data)
        excluded = direct | second | reserved_pcis
        pci_all  = _recommend_pci_all_modulos(change_pci, change_lat, change_lon,
                                               sites_data, excluded)
    else:
        pci_all = {0: [], 1: [], 2: []}

    primary_mod = change_pci % PCI_MODULO if change_pci is not None else 0
    option_pci = {
        "target_site":        change_can,
        "target_pci":         change_pci,
        "system_pci":         system_pci,
        "pci_options":        pci_all.get(primary_mod, []),   # compat
        "pci_options_by_mod": {str(k): v for k, v in pci_all.items()},
        "nb_count":           change_nb,
    }

    return {
        "target_site":   target_can,
        "target_pci":    target_pci,
        "option_remove": option_remove,
        "option_pci":    option_pci,
    }


# ─────────────────────────── root cause ───────────────────────────────────────

def _find_root_cause(conflict_pci: int, all_sys_conflicts: list,
                     sites_data: list, cell_details: dict,
                     neighbors_index: dict,
                     reserved_pcis: frozenset = frozenset()) -> dict | None:
    counter = Counter(
        cf["conflict_canonical"]
        for cf in all_sys_conflicts
        if cf.get("conflict_pci") == conflict_pci
        and cf.get("conflict_canonical")
    )
    if not counter:
        return None

    root_can, count = counter.most_common(1)[0]
    if count < 2:
        return None

    root_site = _get_site(sites_data, root_can)
    root_pci  = conflict_pci

    pci_opts = []
    if root_site:
        direct   = _get_neighbor_pcis(root_can, neighbors_index, sites_data)
        second   = _get_second_hop_pcis(root_can, neighbors_index, sites_data)
        excluded = direct | second | reserved_pcis
        pci_opts = _recommend_pci(root_pci, root_site["lat"], root_site["lon"],
                                  sites_data, excluded)

    return {
        "site":           root_can,
        "appearances":    count,
        "current_pci":    root_pci,
        "pci_options":    pci_opts,
        "total_cf_count": len(counter),
    }


# ─────────────────────────── solution globale (confusion) ────────────────────

def get_group_recommendations(conflict_pci: int, all_sys_conflicts: list,
                               sites_data: list, neighbors_index: dict,
                               cell_details: dict,
                               threshold_km: float | None = None,
                               reserved_pcis=None,
                               pci_range: tuple | None = None) -> dict:
    """
    Solution au niveau du GROUPE pour une confusion PCI.
    Cible les sites porteurs du PCI conflictuel (pas les sites sources/victimes).
    Une seule option parmi les proposées suffit à résoudre tous les conflits du groupe.
    """
    _reserved = frozenset(reserved_pcis or [])
    threshold_m = (threshold_km * 1000) if threshold_km else DEFAULT_THRESHOLD_M

    group_conflicts = [cf for cf in all_sys_conflicts
                       if cf.get("conflict_pci") == conflict_pci]
    if not group_conflicts:
        return {}

    # Sites sources (victimes) — comptage uniquement
    source_sites = {cf["source_canonical"] for cf in group_conflicts
                    if cf.get("source_canonical")}
    n_source_sites = len(source_sites)

    # Sites porteurs du PCI conflictuel et leur nb d'apparitions
    cf_counts: dict = {}
    for cf in group_conflicts:
        can = cf.get("conflict_canonical")
        if can:
            cf_counts[can] = cf_counts.get(can, 0) + 1

    conflict_sites_sorted = sorted(cf_counts.items(), key=lambda x: -x[1])
    max_count = conflict_sites_sorted[0][1] if conflict_sites_sorted else 0

    options = []
    for rank, (cf_can, count) in enumerate(conflict_sites_sorted):
        cf_site = _get_site(sites_data, cf_can)
        if not cf_site:
            continue

        # ── Candidats PCI pour ce site conflictuel (3 modulos) ────────────
        direct   = _get_neighbor_pcis(cf_can, neighbors_index, sites_data)
        second   = _get_second_hop_pcis(cf_can, neighbors_index, sites_data)
        excluded = direct | second | _reserved
        pci_all  = _recommend_pci_all_modulos(conflict_pci, cf_site["lat"], cf_site["lon"],
                                               sites_data, excluded, pci_range=pci_range)
        primary_mod = conflict_pci % PCI_MODULO

        # ── Faisabilité suppression voisinage pour CE site conflictuel ─────
        # Vérifier distances avec TOUTES ses sources associées.
        src_cans_for_cf = list(dict.fromkeys(
            cf["source_canonical"] for cf in group_conflicts
            if cf.get("conflict_canonical") == cf_can and cf.get("source_canonical")
        ))
        too_close = []
        max_dist_m, farthest_src = 0.0, None
        for src_can in src_cans_for_cf:
            src_site = _get_site(sites_data, src_can)
            if not src_site:
                continue
            dist_m  = _haversine_m(src_site["lat"], src_site["lon"],
                                    cf_site["lat"], cf_site["lon"])
            dist_km = round(dist_m / 1000, 2)
            if dist_m <= threshold_m:
                too_close.append(f"{src_can} ({dist_km} km ≤ {threshold_m/1000:.1f} km)")
            if dist_m > max_dist_m:
                max_dist_m, farthest_src = dist_m, src_can

        if too_close:
            remove_opt = {
                "feasible": False,
                "reason":   "Trop proche de : " + ", ".join(too_close),
            }
        elif farthest_src:
            fs = _get_site(sites_data, farthest_src)
            inter = _intermediate_sites(fs["lat"], fs["lon"],
                                        cf_site["lat"], cf_site["lon"],
                                        sites_data) if fs else []
            remove_opt = {
                "feasible":           len(inter) > 0,
                "distance_km":        round(max_dist_m / 1000, 2),
                "intermediate_sites": inter,
                "reason":             None if inter else "Aucun site intermédiaire trouvé",
            }
        else:
            remove_opt = {"feasible": False, "reason": "Données insuffisantes"}

        options.append({
            "site":               cf_can,
            "current_pci":        conflict_pci,
            "appearances":        count,
            "is_root_cause":      rank == 0 and count == max_count and count >= 2,
            "pci_options":        pci_all.get(primary_mod, []),   # compat
            "pci_options_by_mod": {str(k): v for k, v in pci_all.items()},
            "remove_option":      remove_opt,
        })

    return {
        "conflict_type":  "confusion",
        "conflict_pci":   conflict_pci,
        "n_source_sites": n_source_sites,
        "source_sites":   list(source_sites),
        "options":        options,
    }


# ─────────────────────────── point d'entrée (collision / fallback) ────────────

def get_sys_recommendations(source_canonical: str, conflict_pci: int,
                             all_sys_conflicts: list, sites_data: list,
                             neighbors_index: dict, cell_details: dict,
                             threshold_km: float | None = None,
                             reserved_pcis=None) -> dict:
    _reserved = frozenset(reserved_pcis or [])

    group = [cf for cf in all_sys_conflicts
             if cf["source_canonical"] == source_canonical
             and cf.get("conflict_pci") == conflict_pci]
    if not group:
        return {}

    source_pci    = group[0].get("source_pci")
    is_collision  = (source_pci is not None and source_pci == conflict_pci)
    conflict_type = "collision" if is_collision else "confusion"

    src_site = _get_site(sites_data, source_canonical)
    if not src_site:
        return {"error": f"Site source {source_canonical} introuvable sur la carte"}

    src_radius = cell_details.get(source_canonical, {}).get("cell_radius", DEFAULT_RADIUS_M)

    seen_sites: dict = {}
    for cf in group:
        can = cf.get("conflict_canonical") or ""
        if can and can != source_canonical:
            seen_sites.setdefault(can, []).append(cf)

    unique_sites = list(seen_sites.keys())

    # Collision : 1 action (changer le site avec le moins de voisins).
    # Confusion  : montrer TOUTES les alternatives (changer n'importe lequel
    #              des sites conflictuels résout le problème — l'utilisateur choisit).
    n_actions = 1 if is_collision else len(unique_sites) if unique_sites else 1

    # Nombre total de sites sources voyant ce conflict_pci (pour la raison Option A)
    n_total_sources = len({
        cf["source_canonical"] for cf in all_sys_conflicts
        if cf.get("conflict_pci") == conflict_pci and cf.get("source_canonical")
    })

    root_cause = _find_root_cause(conflict_pci, all_sys_conflicts,
                                  sites_data, cell_details,
                                  neighbors_index, _reserved)

    def _sort_key(can):
        rc_score = 1 if (root_cause and can == root_cause["site"]) else 0
        s    = _get_site(sites_data, can)
        dist = _haversine_m(src_site["lat"], src_site["lon"],
                            s["lat"], s["lon"]) if s else 0
        return (-rc_score, -dist)

    targets = sorted(unique_sites, key=_sort_key)[:n_actions]

    actions = []
    for target_can in targets:
        cf_entries = seen_sites.get(target_can, [])
        cf_radius  = cell_details.get(target_can, {}).get("cell_radius", DEFAULT_RADIUS_M)
        action = _make_action(
            source_canonical, src_site,
            target_can, cf_entries,
            src_radius, cf_radius,
            sites_data, cell_details,
            neighbors_index,
            _reserved,
            force_pci_only=is_collision,
            is_confusion=not is_collision,
            n_total_sources=n_total_sources,
            threshold_override_m=threshold_km * 1000 if threshold_km else None,
        )
        actions.append(action)

    return {
        "conflict_type":         conflict_type,
        "source_canonical":      source_canonical,
        "source_pci":            source_pci,
        "conflict_pci":          conflict_pci,
        "unique_conflict_sites": unique_sites,
        "actions_needed":        1,  # 1 seule action suffit, les autres sont des alternatives
        "actions":               actions,
        "root_cause":            root_cause,
    }
