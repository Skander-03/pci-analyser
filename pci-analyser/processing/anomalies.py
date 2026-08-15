import pandas as pd
from config import PCI_MODULO


def get_proto(sector_id: str) -> str:
    for part in sector_id.split("_"):
        if part in ("FDD", "TDD", "OTHER"):
            return part
    return ""


def intra_collision_info(group_df) -> tuple[set, set]:
    bad_cells, bad_sectors = set(), set()

    sector_pcis = {
        sid: set(sg["PCI"])
        for sid, sg in group_df.groupby("_sector_id")
        if get_proto(sid) != "OTHER"
    }

    sids = list(sector_pcis.keys())
    for i in range(len(sids)):
        for j in range(i + 1, len(sids)):
            if get_proto(sids[i]) != get_proto(sids[j]):
                continue
            shared = sector_pcis[sids[i]] & sector_pcis[sids[j]]
            if shared:
                bad_sectors.update([sids[i], sids[j]])
                for sid, pci_set in [(sids[i], shared), (sids[j], shared)]:
                    mask = (group_df["_sector_id"] == sid) & (group_df["PCI"].isin(pci_set))
                    bad_cells.update(group_df.loc[mask, "CellName"].tolist())

    return bad_cells, bad_sectors


def _angular_dist(az1: float, az2: float) -> float:
    """Distance angulaire minimale entre deux azimuths (0-180°)."""
    d = abs(az1 - az2) % 360
    return min(d, 360 - d)


def _sectors_overlap(az1, az2, opening_deg: float) -> bool:
    """
    Retourne True si deux secteurs se chevauchent physiquement.
    Chaque secteur couvre un arc de opening_deg centré sur son azimuth.
    Deux secteurs se chevauchent si la distance angulaire entre leurs axes < opening_deg.
    Si un azimuth est inconnu (None) → suppose le chevauchement (conservateur).
    """
    if az1 is None or az2 is None:
        return True
    return _angular_dist(az1, az2) < opening_deg


def _is_directly_adjacent(az_a, az_b, other_azimuths: list) -> bool:
    """
    Retourne True si aucun autre secteur ne se trouve angulièrement entre az_a et az_b
    sur le plus court arc.

    Principe : az_c est "entre" az_a et az_b si d(az_a,az_c) + d(az_b,az_c) ≈ d(az_a,az_b).
    Si az_a ou az_b est None → True conservateur.
    """
    if az_a is None or az_b is None:
        return True
    dist_ab = _angular_dist(az_a, az_b)
    for az_c in other_azimuths:
        if az_c is None:
            continue
        if _angular_dist(az_a, az_c) + _angular_dist(az_b, az_c) <= dist_ab + 1.0:
            return False   # az_c est entre az_a et az_b → ils ne sont pas directement adjacents
    return True


def modulo_conflict_info(group_df, opening_deg: float = 75.0) -> tuple[set, list]:
    """
    Détecte les conflits de modulo PCI entre secteurs d'un même site.

    Règles (même protocole, même génération) :

    1. Chevauchement physique : distance angulaire < opening_deg × 2 (≈ 150° pour 75°).
       Secteurs quasi-opposés (ex. 150°/330°) → pas de conflit.
       Azimuth inconnu → chevauchement supposé (conservateur).

    2. Adjacence directe : aucun autre secteur ne doit se trouver angulièrement entre
       les deux sur le plus court arc. Si un secteur "C" est entre A et B, C est leur
       voisin réel — A et B ne se voient pas directement → pas de conflit entre A et B.
       (Ex. S3(350°)/S4(220°) non adjacents car S2(280°) est entre eux.)

    3. Bande de fréquence (SSB) : si les deux secteurs ont des SSB fréquences connues
       et DIFFÉRENTES → spectres distincts → pas de conflit.

    Note : la comparaison est toujours intra-génération et intra-protocole.

    Retourne :
    - bad_sectors : set[sector_id]
    - conflicts   : list[{sector_a, sector_b, modulo, az_a, az_b}]
    """
    bad_sectors: set  = set()
    conflicts:   list = []

    sector_info: dict = {}
    for sid, sg in group_df.groupby("_sector_id"):
        sid = str(sid)
        if get_proto(sid) == "OTHER":
            continue
        az_vals  = pd.to_numeric(sg["azimuth"], errors="coerce").dropna() if "azimuth" in sg.columns else pd.Series(dtype=float)
        azimuth  = float(az_vals.iloc[0]) if len(az_vals) > 0 else None
        pci_vals = pd.to_numeric(sg["PCI"], errors="coerce").dropna()
        modulos  = set(int(p) % PCI_MODULO for p in pci_vals)

        ssb_set: set = set()
        if "_ssb_freq" in sg.columns:
            ssb_vals = pd.to_numeric(sg["_ssb_freq"], errors="coerce").dropna()
            ssb_set  = set(int(v) for v in ssb_vals)

        sector_info[sid] = {"azimuth": azimuth, "modulos": modulos, "ssb": ssb_set}

    if len(sector_info) < 2:
        return bad_sectors, conflicts

    sids              = list(sector_info.keys())
    overlap_threshold = opening_deg * 2   # 150° pour opening=75°

    for i in range(len(sids)):
        for j in range(i + 1, len(sids)):
            if get_proto(sids[i]) != get_proto(sids[j]):
                continue
            si, sj      = sector_info[sids[i]], sector_info[sids[j]]
            shared_mods = si["modulos"] & sj["modulos"]
            if not shared_mods:
                continue

            # 1) Les cônes doivent se chevaucher physiquement
            if not _sectors_overlap(si["azimuth"], sj["azimuth"], overlap_threshold):
                continue

            # 2) Adjacence directe : aucun autre secteur entre les deux sur le plus court arc
            other_azs = [sector_info[k]["azimuth"] for k in sids if k != sids[i] and k != sids[j]]
            if not _is_directly_adjacent(si["azimuth"], sj["azimuth"], other_azs):
                continue

            # 3) Même bande de fréquence requise : SSB différentes → spectres distincts
            if si["ssb"] and sj["ssb"] and si["ssb"].isdisjoint(sj["ssb"]):
                continue

            for mod in shared_mods:
                conflicts.append({
                    "sector_a": sids[i],
                    "sector_b": sids[j],
                    "modulo":   mod,
                    "az_a":     si["azimuth"],
                    "az_b":     sj["azimuth"],
                })
            bad_sectors.update([sids[i], sids[j]])

    return bad_sectors, conflicts
