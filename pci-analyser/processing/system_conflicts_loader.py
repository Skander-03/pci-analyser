import io
import os
import csv
from config import (
    CSV_ENCODINGS,
    SYSCF_COL_CONFLICT_CELL, SYSCF_COL_CONFLICT_NE,
    SYSCF_COL_CONFLICT_PCI, SYSCF_COL_RECOMMEND_PCI,
    SYSCF_NULL_VALUE,
)


def _canonical_id(ne_name: str) -> str:
    parts = str(ne_name).strip().split('_')
    return '_'.join(parts[:2]) if len(parts) >= 2 else str(ne_name).strip()


def _safe_int(val):
    try:
        s = str(val).strip()
        if s.lower() in ('', SYSCF_NULL_VALUE, 'nan', 'none', '-'):
            return None
        return int(float(s))
    except (ValueError, TypeError):
        return None


def _read_rows(path: str) -> list:
    ext = os.path.splitext(path)[1].lower()
    if ext in ('.xlsx', '.xls'):
        import pandas as pd
        df = pd.read_excel(path, header=0, dtype=str, engine='calamine').fillna('')
        return [list(r) for r in df.values]

    for encoding in CSV_ENCODINGS:
        try:
            with open(path, "r", encoding=encoding) as f:
                content = f.read()
            sep = ";" if content.count(";") > content.count(",") else ","
            reader = csv.reader(io.StringIO(content), delimiter=sep)
            rows = list(reader)
            return rows[1:] if rows else []  # skip header
        except UnicodeDecodeError:
            continue
    raise ValueError(f"Impossible de lire : {path}")


def _append_if_valid(out: list, source: dict, row: list):
    """Ajoute un conflit si la cellule cible est présente."""
    conflict_cell = row[SYSCF_COL_CONFLICT_CELL].strip() if len(row) > SYSCF_COL_CONFLICT_CELL else ''
    conflict_ne   = row[SYSCF_COL_CONFLICT_NE].strip()   if len(row) > SYSCF_COL_CONFLICT_NE   else ''
    if not conflict_cell:
        return
    out.append({
        **source,
        "conflict_cell_name": conflict_cell,
        "conflict_ne_name":   conflict_ne,
        "conflict_canonical": _canonical_id(conflict_ne) if conflict_ne else '',
        "conflict_pci":       _safe_int(row[SYSCF_COL_CONFLICT_PCI])  if len(row) > SYSCF_COL_CONFLICT_PCI  else None,
        "recommended_pci":    _safe_int(row[SYSCF_COL_RECOMMEND_PCI]) if len(row) > SYSCF_COL_RECOMMEND_PCI else None,
    })


def load_system_conflicts(path: str) -> list:
    """
    Parse le fichier de conflits système Huawei NR (séparateur ;).

    Format :
      Col 0  : Clear Conflict Through Optimization
      Col 1  : Cell CGI source
      Col 3  : Cell PCI source
      Col 4  : Cell Name source
      Col 6  : NE Name source
      Col 8  : Date
      Col 9  : Conflict Type
      Col 10 : Current PCI conflict
      Col 11 : Recommended PCI
      Col 14 : Conflict Cell Name
      Col 16 : Conflict NE Name

    Les lignes de continuation (cols 0-9 vides) appartiennent à la source précédente.
    Retourne une liste de dicts, un par paire source ↔ conflict.
    """
    rows = _read_rows(path)
    out = []
    current_source = None

    for raw in rows:
        row = [str(v).strip() for v in raw]
        while len(row) < 18:
            row.append('')

        cell_name_src = row[4]
        ne_name_src   = row[6]
        is_full = bool(cell_name_src) and bool(ne_name_src)

        if is_full:
            current_source = {
                "source_cell_name": cell_name_src,
                "source_ne_name":   ne_name_src,
                "source_canonical": _canonical_id(ne_name_src),
                "source_pci":       _safe_int(row[3]),
                "conflict_type":    row[9],
                "date":             row[8],
            }
            _append_if_valid(out, current_source, row)
        elif current_source is not None:
            _append_if_valid(out, current_source, row)

    return out
