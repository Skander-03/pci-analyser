import re
import os
import pandas as pd
from config import (
    FDD_PORTEUSES, TDD_PORTEUSES,
    CSV_ENCODINGS, CSV_REQUIRED_COLS_LTE, CSV_REQUIRED_COLS_NR,
    NR_DETAILS_REQUIRED_COLS,
    COORD_PRECISION, GENERATION_DEFAULT,
)


def get_protocole(porteuse: str) -> str:
    p = porteuse.lower()
    if p in FDD_PORTEUSES:
        return "FDD"
    if p in TDD_PORTEUSES:
        return "TDD"
    if p.endswith("x") and p[:-1] in FDD_PORTEUSES:
        return "FDD"
    return "OTHER"


def _is_split(porteuse: str) -> bool:
    p = porteuse.lower()
    return p.endswith("x") and p[:-1] in FDD_PORTEUSES


def extract_ids(cell_name: str):
    """
    Retourne (site_id, canonical_id, sector_num, porteuse, protocole, is_split).
    canonical_id = 2 premières parties (CITY_ENBNUM) → identifie le site physique.
    """
    parts = str(cell_name).split("_")
    if len(parts) >= 5:
        canonical_id = "_".join(parts[:2])
        site_id      = "_".join(parts[:4])
        suffix       = parts[4]
        m = re.match(r'([a-zA-Z]+)([0-9]+)', suffix)
        # Fallback: parts[4] is numeric only (e.g. '315') → try last part
        if not m and len(parts) > 5:
            suffix = parts[-1]
            m = re.match(r'([a-zA-Z]+)([0-9]+)', suffix)
        if m:
            porteuse, sector_num = m.group(1), m.group(2)
        else:
            porteuse, sector_num = suffix, "1"
    elif len(parts) == 4:
        canonical_id = "_".join(parts[:2])
        site_id      = "_".join(parts[:4])
        porteuse, sector_num = "", "1"
    else:
        canonical_id = cell_name
        site_id      = cell_name
        porteuse, sector_num = "", "1"

    protocole = get_protocole(porteuse)
    split     = _is_split(porteuse)
    return site_id, canonical_id, sector_num, porteuse, protocole, split


def load_file(path: str) -> tuple:
    """
    Charge un fichier CSV ou Excel.
    Retourne (df, meta) où meta contient sep, encoding, export_columns, etc.
    """
    ext = os.path.splitext(path)[1].lower()
    if ext in ('.xlsx', '.xls'):
        return _load_excel(path)
    return _load_csv(path)


def _load_csv(path: str) -> tuple:
    df  = None
    sep = ';'
    enc = 'utf-8'
    for encoding in CSV_ENCODINGS:
        try:
            with open(path, "r", encoding=encoding) as f:
                first_line = f.readline()
            sep = ";" if first_line.count(";") > first_line.count(",") else ","
            df  = pd.read_csv(path, sep=sep, encoding=encoding)
            enc = encoding
            break
        except UnicodeDecodeError:
            continue
    if df is None:
        raise ValueError("Impossible de lire le fichier CSV (encodage non reconnu).")
    meta = {'sep': sep, 'encoding': enc, 'format': 'csv'}
    if is_nr_format(df):
        return _process_nr_df(df, meta)
    return _process_df(df, meta)


def _process_df(df: pd.DataFrame, meta: dict) -> tuple:
    """Validation, normalisation et extraction des identifiants."""
    required = CSV_REQUIRED_COLS_LTE
    missing  = required - set(df.columns)
    if missing:
        raise ValueError(f"Colonnes manquantes dans le fichier : {', '.join(missing)}")

    az_col = next((c for c in df.columns if c.strip().lower() == "azimuth"), None)
    meta['has_azimuth'] = az_col is not None
    if az_col:
        df.rename(columns={az_col: "azimuth"}, inplace=True)
        df["azimuth"] = pd.to_numeric(df["azimuth"], errors="coerce")
    else:
        df["azimuth"] = None

    df = df.dropna(subset=["Latitude_Sector", "Longitude_Sector", "PCI"]).copy()
    df["PCI"] = df["PCI"].astype(int)

    extracted           = df["CellName"].map(extract_ids)
    df["_site_id"]      = [e[0] for e in extracted]
    df["_canonical_id"] = [e[1] for e in extracted]
    df["_sector_num"]   = [e[2] for e in extracted]
    df["_porteuse"]     = [e[3] for e in extracted]
    df["_protocole"]    = [e[4] for e in extracted]
    df["_is_split"]     = [e[5] for e in extracted]

    df["_site_lat"] = df["Latitude_Sector"].round(COORD_PRECISION)
    df["_site_lon"] = df["Longitude_Sector"].round(COORD_PRECISION)

    df["_sector_id"] = (
        df["_canonical_id"] + "_" + df["_protocole"] + "_S" + df["_sector_num"]
        + df["_is_split"].map(lambda s: "X" if s else "")
    )
    df["_generation"] = GENERATION_DEFAULT
    df["_nr_info"]    = None

    # Detect NR porteuses mixed into 4G-format files
    # c=TDD NR, e=FDD NR, a=FDD NR700 ; cx/ex/ax = variante split
    _NR_BASE  = {'c': 'TDD', 'e': 'FDD', 'a': 'FDD'}
    _NR_SPLIT = {'cx': 'TDD', 'ex': 'FDD', 'ax': 'FDD'}
    _NR_ALL   = {**_NR_BASE, **_NR_SPLIT}
    _nr_mask  = df["_porteuse"].str.lower().isin(_NR_ALL)
    if _nr_mask.any():
        port_lc = df.loc[_nr_mask, "_porteuse"].str.lower()
        df.loc[_nr_mask, "_generation"] = "NR"
        df.loc[_nr_mask, "_protocole"]  = port_lc.map(
            lambda p: _NR_BASE.get(p, _NR_BASE.get(p.rstrip('x'), 'OTHER'))
        )
        is_split_nr = port_lc.str.endswith('x')
        df.loc[_nr_mask, "_is_split"]   = is_split_nr
        # En NR, variantes split = même secteur physique → pas de suffixe X.
        # FDD et TDD sont des bandes de fréquence indépendantes (pas de règle de
        # cohérence PCI/modulo entre elles) → secteurs distincts, comme en LTE.
        df.loc[_nr_mask, "_sector_id"]  = (
            df.loc[_nr_mask, "_canonical_id"] + "_NR_" +
            df.loc[_nr_mask, "_protocole"] + "_S" +
            df.loc[_nr_mask, "_sector_num"]
        )

    meta['export_columns'] = [
        c for c in df.columns
        if not c.startswith('_') and (c != 'azimuth' or meta['has_azimuth'])
    ]

    return df, meta


# ── Support NR 5G ─────────────────────────────────────────────────────────────
# Format : gNodeB Name | Cell Name | NR Cell ID | Azimuth | X | Y | PCI
# X = longitude, Y = latitude ; azimuth disponible ; même pipeline que 4G.
# Protocole : suffixe _cN → TDD (N78), _eN → FDD (N3/N28).

def is_nr_format(df: pd.DataFrame) -> bool:
    return CSV_REQUIRED_COLS_NR.issubset(set(df.columns))


def _nr_canonical_id(gnodeb_name: str) -> str:
    """ARI_0003_TC → ARI_0003  |  SOU_0052_LM → SOU_0052  (2 premiers segments)"""
    parts = str(gnodeb_name).strip().split('_')
    return '_'.join(parts[:2]) if len(parts) >= 2 else str(gnodeb_name).strip()


def _nr_suffix_parts(cell_name: str) -> tuple:
    """
    Retourne (base_lettre, secteur_num, is_split).
    Prend parts[4] ; si c'est un nombre pur (ex: '315'), essaie parts[-1].
    Split : lettre se termine par 'x' et base dans {'c','e','a'} (ex: cx1, ex2, ax1).
    """
    parts = str(cell_name).split("_")
    suffix = parts[4] if len(parts) >= 5 else parts[-1]
    m = re.match(r'([a-zA-Z]+)(\d+)$', suffix)
    if not m and len(parts) > 5:
        suffix = parts[-1]
        m = re.match(r'([a-zA-Z]+)(\d+)$', suffix)
    if m:
        letter   = m.group(1).lower()
        num      = m.group(2)
        is_split = letter.endswith('x') and letter[:-1] in ('c', 'e', 'a')
        return (letter[:-1] if is_split else letter), num, is_split
    return 'c', '1', False


def _process_nr_df(df: pd.DataFrame, meta: dict) -> tuple:
    """Normalise un DataFrame NR 5G vers la structure interne commune."""
    df = df.copy()
    df = df.dropna(subset=["X", "Y"]).copy()
    if "PCI" in df.columns:
        df["PCI"] = pd.to_numeric(df["PCI"], errors="coerce").fillna(0).astype(int)
    else:
        df["PCI"] = 0

    az_col = next((c for c in df.columns if c.strip().lower() == "azimuth"), None)
    meta['has_azimuth'] = az_col is not None
    if az_col:
        df.rename(columns={az_col: "azimuth"}, inplace=True)
        df["azimuth"] = pd.to_numeric(df["azimuth"], errors="coerce")
    else:
        df["azimuth"] = None

    if "Cell Name" not in df.columns:
        df["Cell Name"] = df["gNodeB Name"].astype(str) + "_" + df["NR Cell ID"].astype(str)
    df = df.rename(columns={
        "Cell Name":  "CellName",
        "NR Cell ID": "Cell_ID",
        "X":          "Longitude_Sector",
        "Y":          "Latitude_Sector",
    })
    if "Cell_ID" not in df.columns:
        df["Cell_ID"] = df["CellName"]

    df["_canonical_id"] = df["gNodeB Name"].astype(str).map(_nr_canonical_id)
    df["_site_id"]      = df["_canonical_id"]

    pp = df["CellName"].astype(str).map(_nr_suffix_parts)
    df["_porteuse"]        = pp.map(lambda x: x[0])   # 'c' ou 'e'
    df["_sector_num_name"] = pp.map(lambda x: x[1])   # depuis le nom de cellule (fallback)
    df["_is_split"]        = pp.map(lambda x: x[2])   # True si cx/ex

    # Secteur depuis le NR Cell ID (dernier chiffre : 31→1, 32→2, 33→3)
    # Plus fiable que le suffixe du nom de cellule.
    def _sec_from_id(cid):
        try:
            s = str(int(float(str(cid).strip())))
            return s[-1]
        except (ValueError, TypeError):
            return None

    nr_sec = df["Cell_ID"].map(_sec_from_id)
    df["_sector_num"] = nr_sec.where(nr_sec.notna(), df["_sector_num_name"])
    df.drop(columns=["_sector_num_name"], inplace=True, errors="ignore")
    df["_protocole"]  = df["_porteuse"].map(
        lambda p: "TDD" if p == "c" else ("FDD" if p in ("e", "a") else "OTHER")
    )
    df["_generation"] = "NR"
    df["_nr_info"]    = None

    df["_site_lat"] = df["Latitude_Sector"].round(COORD_PRECISION)
    df["_site_lon"] = df["Longitude_Sector"].round(COORD_PRECISION)
    # En NR, les variantes split (ex2, cx2…) appartiennent au même secteur
    # physique que e2/c2 → pas de suffixe X dans le sector_id.
    # FDD et TDD sont des bandes de fréquence indépendantes (pas de règle de
    # cohérence PCI/modulo entre elles) → secteurs distincts, comme en LTE.
    df["_sector_id"] = df["_canonical_id"] + "_NR_" + df["_protocole"] + "_S" + df["_sector_num"]

    meta['format'] = 'nr'
    meta['export_columns'] = [
        c for c in df.columns
        if not c.startswith('_') and (c != 'azimuth' or meta['has_azimuth'])
    ]
    return df, meta


def _load_excel(path: str) -> tuple:
    try:
        df = pd.read_excel(path, engine='calamine')
    except Exception as e:
        raise ValueError(f"Impossible de lire le fichier Excel : {e}")
    meta = {'sep': ';', 'encoding': 'utf-8-sig', 'format': 'excel'}
    if is_nr_format(df):
        return _process_nr_df(df, meta)
    return _process_df(df, meta)


# Alias rétro-compatible
def load_csv(path: str) -> pd.DataFrame:
    df, _ = load_file(path)
    return df


# ── Fichier détails NR ────────────────────────────────────────────────────────

def load_nr_details(path: str) -> tuple:
    """
    Charge le fichier détails NR et retourne (cell_map, gnodeb_id_map) :
      cell_map      : (canonical_id, nr_cell_id) → {pci, cell_name, ssb_frequency, duplex_mode}
      gnodeb_id_map : canonical_id → gNodeB ID (int), si la colonne 'gNodeB ID' est présente
    canonical_id = 2 premiers segments de NE Name (ex: ARI_0003_TC → ARI_0003).
    """
    ext = os.path.splitext(path)[1].lower()
    if ext in ('.xlsx', '.xls'):
        df = pd.read_excel(path, engine='calamine')
    else:
        df = None
        for enc in CSV_ENCODINGS:
            try:
                with open(path, "r", encoding=enc) as f:
                    first = f.readline()
                sep = ";" if first.count(";") > first.count(",") else ","
                df = pd.read_csv(path, sep=sep, encoding=enc)
                break
            except UnicodeDecodeError:
                continue
        if df is None:
            raise ValueError(f"Impossible de lire le fichier détails NR : {path}")

    df.columns = [str(c).strip().lstrip('*').strip() for c in df.columns]

    missing = NR_DETAILS_REQUIRED_COLS - set(df.columns)
    if missing:
        raise ValueError(f"Fichier détails NR — colonnes manquantes : {', '.join(sorted(missing))}")

    df["NR Cell ID"] = pd.to_numeric(df["NR Cell ID"], errors="coerce")
    df["Physical Cell ID"] = pd.to_numeric(df["Physical Cell ID"], errors="coerce")
    df = df.dropna(subset=["NR Cell ID", "Physical Cell ID"]).copy()
    df["NR Cell ID"] = df["NR Cell ID"].astype(int)
    df["Physical Cell ID"] = df["Physical Cell ID"].astype(int)

    _SSB_COL = "SSB Frequency Position"
    _DUP_COL = "Duplex Mode"
    _BAND_COL = next((c for c in df.columns if "frequency band" in c.lower()), None)

    result: dict = {}
    gnodeb_id_map: dict = {}
    _GNB_COL = "gNodeB ID"
    has_gnb_col = _GNB_COL in df.columns

    # to_dict("records") plutôt que iterrows() : iterrows() reconstruit un objet
    # Series pandas complet à chaque ligne (coûteux sur un gros fichier), alors
    # que to_dict("records") convertit tout le DataFrame en une seule passe
    # vectorisée et donne ensuite de simples dicts — même syntaxe d'accès
    # (row["col"]), juste beaucoup plus rapide sur de gros volumes.
    for row in df.to_dict("records"):
        ne_name   = str(row["NE Name"]).strip()
        parts     = ne_name.split('_')
        canonical = '_'.join(parts[:2]) if len(parts) >= 2 else ne_name
        nr_cid    = int(row["NR Cell ID"])
        pci       = int(row["Physical Cell ID"])
        cell_name = str(row["Cell Name"]).strip()

        ssb = None
        if _SSB_COL in df.columns:
            try:
                v = int(float(row[_SSB_COL]))
                ssb = v if v > 0 else None
            except (TypeError, ValueError):
                pass

        duplex = "UNKNOWN"
        if _DUP_COL in df.columns:
            raw = str(row[_DUP_COL]).upper().replace("CELL_", "")
            duplex = raw if raw not in ("NAN", "") else "UNKNOWN"

        band = None
        if _BAND_COL and _BAND_COL in df.columns:
            raw_band = str(row[_BAND_COL]).strip()
            band = raw_band if raw_band not in ("NAN", "", "nan") else None

        result[(canonical, nr_cid)] = {
            "pci":           pci,
            "cell_name":     cell_name,
            "ssb_frequency": ssb,
            "duplex_mode":   duplex,
            "frequency_band": band,
        }

        if has_gnb_col and canonical not in gnodeb_id_map:
            try:
                gnodeb_id_map[canonical] = int(float(row[_GNB_COL]))
            except (TypeError, ValueError):
                pass

    return result, gnodeb_id_map
