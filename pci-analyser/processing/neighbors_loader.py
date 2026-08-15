"""
neighbors_loader.py
Construit l'index de voisinage cellule-à-cellule.

Clé de jonction universelle entre les trois fichiers :
    (canonical_id, NR Cell ID)

  • base_5G.csv       : gNodeB Name  + NR Cell ID  → canonical + cell_name_base
  • détails.csv       : NE Name      + NR Cell ID  → canonical + cell_name_det + SSB freq + duplex
  • voisinage.csv     : gNodeB Name  + NR Cell ID  (source)
                        gNodeB ID   + Cell ID      (cible, résolu via det_cell_index)

Retourne (index, cell_details, cell_freq_index) :
  index           : {src_canonical → {gnodeb_name, neighbors: [cell-level entries]}}
  cell_details    : {canonical → {cell_radius, total_neighbor_count}}
  cell_freq_index : {"canonical:nr_cell_id" → {cell_name, ssb_frequency, duplex_mode}}
"""
import os
import pandas as pd
from config import CSV_ENCODINGS, NEIGHBOR_CELL_RADIUS_M, NB_REQUIRED_DETAILS, NB_REQUIRED_NEIGHBORS


# ─────────────────────────── utilitaires ──────────────────────────────────────

def _canonical_id(gnodeb_name: str) -> str:
    """'ARI_0003_TC' / 'SOU_0052_LM' → 'ARI_0003' / 'SOU_0052'"""
    parts = str(gnodeb_name).strip().split('_')
    return '_'.join(parts[:2]) if len(parts) >= 2 else str(gnodeb_name).strip()


def _sector_from_cell_id(cell_id) -> int:
    try:
        return int(str(int(cell_id))[-1])
    except (ValueError, TypeError):
        return 0


def _read_csv_auto(path: str) -> pd.DataFrame:
    for encoding in CSV_ENCODINGS:
        try:
            with open(path, "r", encoding=encoding) as f:
                first_line = f.readline()
            sep = ";" if first_line.count(";") > first_line.count(",") else ","
            return pd.read_csv(path, sep=sep, encoding=encoding)
        except UnicodeDecodeError:
            continue
    raise ValueError(f"Impossible de lire : {path}")


def _normalize_cols(df: pd.DataFrame) -> pd.DataFrame:
    df.columns = [str(c).strip().lstrip('*').strip() for c in df.columns]
    return df


def _ssb_int(val):
    try:
        v = int(float(val))
        return v if v > 0 else None
    except (TypeError, ValueError):
        return None


# ─────────────────────────── point d'entrée ───────────────────────────────────

def load_neighbors_data(neighbors_path: str, details_path: str) -> tuple:
    """
    Retourne (index, cell_details, cell_freq_index).

    Chaque entrée neighbors[i] contient les champs cellule-à-cellule :
      source_canonical, source_nr_cell_id,
      source_cell_name (from details), source_ssb_frequency, source_duplex_mode,
      neighbor_canonical_id, neighbor_nr_cell_id,
      neighbor_cell_name (from details), neighbor_ssb_frequency, neighbor_duplex_mode,
      neighbor_sector
    """

    # ── 1. Fichier détails ────────────────────────────────────────────────────
    ext_d = os.path.splitext(details_path)[1].lower()
    if ext_d in ('.xlsx', '.xls'):
        det_df = pd.read_excel(details_path, engine='calamine')
    else:
        det_df = _read_csv_auto(details_path)
    det_df = _normalize_cols(det_df)

    missing_det = NB_REQUIRED_DETAILS - set(det_df.columns)
    if missing_det:
        raise ValueError(f"Fichier détails – colonnes manquantes : {', '.join(sorted(missing_det))}")

    det_df["gNodeB ID"]  = pd.to_numeric(det_df["gNodeB ID"],  errors="coerce")
    det_df["NR Cell ID"] = pd.to_numeric(det_df["NR Cell ID"], errors="coerce")
    det_df = det_df.dropna(subset=["gNodeB ID", "NR Cell ID"]).copy()
    det_df["gNodeB ID"]  = det_df["gNodeB ID"].astype(int)
    det_df["NR Cell ID"] = det_df["NR Cell ID"].astype(int)
    det_df["_canonical"] = det_df["NE Name"].astype(str).map(_canonical_id)

    # Colonnes optionnelles SSB + duplex
    _SSB_COL = "SSB Frequency Position"
    _DUP_COL = "Duplex Mode"
    det_df["_ssb_freq"] = (
        pd.to_numeric(det_df[_SSB_COL], errors="coerce")
        if _SSB_COL in det_df.columns else float("nan")
    )
    det_df["_duplex"] = (
        det_df[_DUP_COL].astype(str).str.upper().str.replace("CELL_", "", regex=False)
        if _DUP_COL in det_df.columns else "UNKNOWN"
    )

    # Rayon + nombre de voisins
    det_df["_radius"] = (
        pd.to_numeric(det_df["Cell radius"], errors="coerce").fillna(NEIGHBOR_CELL_RADIUS_M)
        if "Cell radius" in det_df.columns else NEIGHBOR_CELL_RADIUS_M
    )
    _nr_col  = next((c for c in det_df.columns if "number of nr"     in c.lower()), None)
    _lte_col = next((c for c in det_df.columns if "number of eutran" in c.lower()), None)
    det_df["_nb_nr"]  = pd.to_numeric(det_df[_nr_col],  errors="coerce").fillna(0) if _nr_col  else 0
    det_df["_nb_lte"] = pd.to_numeric(det_df[_lte_col], errors="coerce").fillna(0) if _lte_col else 0

    # ── cell_details par site ────────────────────────────────────────────────
    cell_details: dict = {}
    for can, grp in det_df.groupby("_canonical"):
        cell_details[str(can)] = {
            "cell_radius":          int(grp["_radius"].max()),
            "total_neighbor_count": int((grp["_nb_nr"] + grp["_nb_lte"]).sum()),
        }

    # ── Index (gNodeB ID, NR Cell ID) → info cellule cible, et
    # (canonical_id, NR Cell ID) → info cellule source ──────────────────────
    # Un seul passage sur les lignes de det_df pour construire les deux index
    # (au lieu de deux boucles iterrows() séparées) : to_dict("records") évite
    # la reconstruction d'un objet Series pandas par ligne, et chaque valeur
    # (can, nr_cid, ssb, cell_name, duplex) n'est calculée qu'une seule fois.
    det_cell_index: dict = {}
    det_canonical_cell: dict = {}
    for row in det_df.to_dict("records"):
        can       = str(row["_canonical"])
        nr_cid    = int(row["NR Cell ID"])
        ssb       = _ssb_int(row["_ssb_freq"])
        cell_name = str(row["Cell Name"]).strip()
        duplex    = str(row["_duplex"])
        det_cell_index[(int(row["gNodeB ID"]), nr_cid)] = {
            "canonical_id":  can,
            "cell_name":     cell_name,
            "ssb_frequency": ssb,
            "duplex_mode":   duplex,
        }
        det_canonical_cell[(can, nr_cid)] = {
            "cell_name":     cell_name,
            "ssb_frequency": ssb,
            "duplex_mode":   duplex,
        }

    # ── Index fallback gNodeB ID → site (quand Cell ID absent de det_df) ────
    det_site_index: dict = {}
    for gnb_id, grp in det_df.groupby("gNodeB ID"):
        first = grp.iloc[0]
        det_site_index[int(gnb_id)] = {
            "canonical_id": str(first["_canonical"]),
            "cell_name":    "",
            "ssb_frequency": None,
            "duplex_mode":  "UNKNOWN",
        }

    # ── cell_freq_index : "canonical:nr_cell_id" → détails cellule ──────────
    # Exposé à analysis_service pour enrichir cell_pci_map (PCIs venant du fichier base).
    cell_freq_index: dict = {}
    for (can, nr_cid), info in det_canonical_cell.items():
        cell_freq_index[f"{can}:{nr_cid}"] = {
            "cell_name":     info["cell_name"],
            "ssb_frequency": info["ssb_frequency"],
            "duplex_mode":   info["duplex_mode"],
        }

    # ── 2. Fichier voisinage ─────────────────────────────────────────────────
    ext_n = os.path.splitext(neighbors_path)[1].lower()
    if ext_n in ('.xlsx', '.xls'):
        nb_df = pd.read_excel(neighbors_path, engine='calamine')
    else:
        nb_df = _read_csv_auto(neighbors_path)
    nb_df = _normalize_cols(nb_df)

    missing_nb = NB_REQUIRED_NEIGHBORS - set(nb_df.columns)
    if missing_nb:
        raise ValueError(f"Fichier neighbors – colonnes manquantes : {', '.join(sorted(missing_nb))}")

    nb_df["gNodeB ID"]  = pd.to_numeric(nb_df["gNodeB ID"],  errors="coerce")
    nb_df["Cell ID"]    = pd.to_numeric(nb_df["Cell ID"],    errors="coerce")
    nb_df["NR Cell ID"] = pd.to_numeric(nb_df["NR Cell ID"], errors="coerce")
    nb_df = nb_df.dropna(subset=["gNodeB ID", "Cell ID"]).copy()
    nb_df["gNodeB ID"]  = nb_df["gNodeB ID"].astype(int)
    nb_df["Cell ID"]    = nb_df["Cell ID"].astype(int)
    nb_df["NR Cell ID"] = nb_df["NR Cell ID"].fillna(0).astype(int)
    nb_df["_src_can"]   = nb_df["gNodeB Name"].astype(str).map(_canonical_id)

    # ── 3. Construire l'index ────────────────────────────────────────────────
    # to_dict("records") : voir commentaire plus haut sur det_df, même gain
    # ici (nb_df, le fichier voisinage, est souvent le plus volumineux).
    index: dict = {}

    for row in nb_df.to_dict("records"):
        src_can    = str(row["_src_can"])
        src_name   = str(row["gNodeB Name"]).strip()
        src_cell   = int(row["NR Cell ID"]) if int(row["NR Cell ID"]) != 0 else None
        nb_gnb_id  = int(row["gNodeB ID"])
        nb_cell_id = int(row["Cell ID"])

        # ── Info cellule cible (depuis det_cell_index, clé gNodeB ID + Cell ID) ──
        cell_key = (nb_gnb_id, nb_cell_id)
        if cell_key in det_cell_index:
            nb_info = det_cell_index[cell_key]
        elif nb_gnb_id in det_site_index:
            nb_info = det_site_index[nb_gnb_id]
        else:
            nb_info = {
                "canonical_id":  f"gnb_{nb_gnb_id}",
                "cell_name":     "",
                "ssb_frequency": None,
                "duplex_mode":   "UNKNOWN",
            }

        # ── Info cellule source (depuis det_canonical_cell, clé canonique) ──
        # Robuste aux suffixes différents (_TC, _LM, etc.)
        if src_cell is not None:
            src_info = det_canonical_cell.get((src_can, src_cell), {})
        else:
            src_info = {}

        if src_can not in index:
            index[src_can] = {"gnodeb_name": src_name, "neighbors": []}

        index[src_can]["neighbors"].append({
            # Cellule source
            "source_canonical":      src_can,
            "source_nr_cell_id":     src_cell,
            "source_cell_name":      src_info.get("cell_name", ""),
            "source_ssb_frequency":  src_info.get("ssb_frequency"),
            "source_duplex_mode":    src_info.get("duplex_mode", "UNKNOWN"),
            # Cellule cible
            "neighbor_canonical_id": nb_info["canonical_id"],
            "neighbor_nr_cell_id":   nb_cell_id,
            "neighbor_cell_name":    nb_info["cell_name"],
            "neighbor_ssb_frequency": nb_info["ssb_frequency"],
            "neighbor_duplex_mode":  nb_info["duplex_mode"],
            "neighbor_sector":       _sector_from_cell_id(nb_cell_id),
            # Champs legacy (rétro-compat)
            "neighbor_gnodeb_id":    nb_gnb_id,
            "neighbor_gnodeb_name":  nb_info.get("canonical_id", ""),
            "source_cell_id":        src_cell,       # alias
            "neighbor_cell_id":      nb_cell_id,     # alias
        })

    return index, cell_details, cell_freq_index
