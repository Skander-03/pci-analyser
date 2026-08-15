"""
AnalysisService — orchestre le pipeline d'analyse pour un projet donné.

Toute la logique métier (parsing, build_sites, conflits, PCI) est ici.
Zéro variable globale : l'état est stocké en base dans AnalysisCache.
"""
from __future__ import annotations

import csv
import io
import json
import os
import uuid
import zipfile
from concurrent.futures import ThreadPoolExecutor
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment
from openpyxl.utils import get_column_letter
from collections import defaultdict
from datetime import datetime
from pathlib import Path
from typing import Optional

import numpy as np
import pandas as pd
from sqlalchemy.orm import Session

from config import (
    UPLOAD_DIR,
    ZOOM_START, ZOOM_THRESHOLD, CONFLICT_RADIUS_M,
    SITE_COLOR_OK, SITE_COLOR_INTRA, SITE_COLOR_CONFLICT, SITE_COLOR_BOTH,
    CONE_COLORS, CONE_COLOR_UNKNOWN, PCI_MODULO, PCI_MAX_NR, ALLOWED_EXTENSIONS,
)
from database.models import Project, ProjectFile, ManualSite, AnalysisCache
from processing.parser            import load_file, load_nr_details
from processing.builder           import build_sites
from processing.conflicts         import detect_conflicts
from processing.recommender       import get_recommendations_for_conflict
from processing.neighbors_loader  import load_neighbors_data
from processing.system_conflicts_loader import load_system_conflicts
from processing.add_site          import recommend_pci_for_sector, recommend_pci_block
from processing.sys_recommender   import (get_sys_recommendations, get_group_recommendations,
                                          _get_site, _recommend_pci, _recommend_pci_all_modulos,
                                          _get_neighbor_pcis, _get_second_hop_pcis)


# ── Cache in-memory par projet (survit aux re-renders, réinitialisé au restart) ──
_sys_cf_cache: dict = {}          # (project_id, fingerprint) → list[conflict]
_MAX_PARALLEL  = min(os.cpu_count() or 2, 6)   # threads I/O simultanés


class SafeEncoder(json.JSONEncoder):
    def default(self, obj):
        if hasattr(obj, "item"):   return obj.item()
        if hasattr(obj, "tolist"): return obj.tolist()
        return super().default(obj)


# ── Sérialisation JSON rapide (orjson si disponible, sinon fallback stdlib) ──
try:
    import orjson as _orjson
    def _jdumps(obj) -> str:
        return _orjson.dumps(obj, option=_orjson.OPT_SERIALIZE_NUMPY | _orjson.OPT_NON_STR_KEYS).decode()
    def _jloads(s: str | bytes | None):
        return _orjson.loads(s) if s else None
except ImportError:
    _orjson = None
    def _jdumps(obj) -> str:
        return json.dumps(obj, cls=SafeEncoder)
    def _jloads(s: str | bytes | None):
        return json.loads(s) if s else None


def _j(obj) -> dict | list:
    return _jloads(_jdumps(obj))


_FORMULA_LEAD_CHARS = ("=", "+", "-", "@", "\t", "\r")


def _csv_safe(val):
    """
    Neutralise l'injection de formule CSV/Excel (OWASP "CSV Injection") : un
    champ texte (nom de site/cellule, note libre saisie par l'utilisateur)
    commençant par = + - @ devient une formule exécutée par Excel/LibreOffice
    à la réouverture du fichier exporté. Préfixer d'une apostrophe force
    l'interprétation en texte, sans changer la valeur affichée.
    """
    if isinstance(val, str) and val.startswith(_FORMULA_LEAD_CHARS):
        return "'" + val
    return val


class AnalysisService:

    def __init__(self, db: Session, project: Project):
        self.db      = db
        self.project = project
        self._cache: Optional[AnalysisCache] = None

    # ── Cache ─────────────────────────────────────────────────────────────────

    @property
    def cache(self) -> Optional[AnalysisCache]:
        if self._cache is None:
            self._cache = (
                self.db.query(AnalysisCache)
                .filter_by(project_id=self.project.id)
                .first()
            )
        return self._cache

    def _get_or_create_cache(self) -> AnalysisCache:
        c = self.cache
        if c is None:
            c = AnalysisCache(project_id=self.project.id)
            self.db.add(c)
            self.db.flush()
            self._cache = c
        return c

    def _save_cache(self, **kwargs):
        c = self._get_or_create_cache()
        for k, v in kwargs.items():
            if v is not None:
                setattr(c, k, _jdumps(v) if not isinstance(v, str) else v)
        c.analyzed_at = datetime.utcnow()
        self.project.updated_at = datetime.utcnow()
        self.db.commit()
        self._cache = c

    # ── Lecture état courant ──────────────────────────────────────────────────

    def get_result(self) -> Optional[dict]:
        c = self.cache
        return _jloads(c.result_json) if c and c.result_json else None

    def get_sys_conflicts(self) -> list:
        stored = self._project_files("sysconflicts")
        if not stored:
            c = self.cache
            if c and c.sys_conflicts_json:
                raw = _jloads(c.sys_conflicts_json)
                return raw.get("_data", raw) if isinstance(raw, dict) else raw
            return []

        # Fingerprint = [(id, uploaded_at)] triés → invalide automatiquement si un fichier change
        fp_curr   = sorted([(pf.id, str(pf.uploaded_at)) for pf in stored])
        fp_key    = tuple(tuple(x) for x in fp_curr)
        cache_key = (self.project.id, fp_key)

        # 1. Cache mémoire process (le plus rapide — valide dans la même session serveur)
        if cache_key in _sys_cf_cache:
            return _sys_cf_cache[cache_key]

        # 2. Cache DB avec empreinte — évite de relire les Excel après redémarrage serveur
        c = self.cache
        if c and c.sys_conflicts_json:
            raw = _jloads(c.sys_conflicts_json)
            if isinstance(raw, dict) and raw.get("_fp") == fp_curr:
                result = raw.get("_data", [])
                for k in [k for k in _sys_cf_cache if k[0] == self.project.id]:
                    del _sys_cf_cache[k]
                _sys_cf_cache[cache_key] = result
                return result

        # 3. Lecture parallèle depuis disque (premier démarrage ou fichier modifié)
        sorted_stored = sorted(stored, key=lambda f: f.uploaded_at)

        def _load_one(pf):
            path = self._file_path(pf.stored_name)
            if not path.exists():
                return []
            try:
                return load_system_conflicts(str(path))
            except Exception:
                return []

        with ThreadPoolExecutor(max_workers=min(len(sorted_stored), _MAX_PARALLEL)) as pool:
            all_results = list(pool.map(_load_one, sorted_stored))

        merged: dict = {}
        for conflicts in all_results:
            for c_item in conflicts:
                key = (
                    c_item.get("source_cell_name", ""),
                    c_item.get("conflict_cell_name", ""),
                    c_item.get("conflict_pci"),
                )
                merged[key] = c_item

        result = list(merged.values())

        # Mise à jour cache mémoire + persistance DB avec empreinte (évite relecture au prochain démarrage)
        for k in [k for k in _sys_cf_cache if k[0] == self.project.id]:
            del _sys_cf_cache[k]
        _sys_cf_cache[cache_key] = result
        try:
            # Écriture ciblée : ne touche pas analyzed_at / updated_at
            c2 = self._get_or_create_cache()
            c2.sys_conflicts_json = _jdumps({"_fp": fp_curr, "_data": result})
            self.db.commit()
            self._cache = c2
        except Exception:
            pass
        return result

    def get_neighbors(self) -> tuple[dict, dict]:
        c = self.cache
        if c and c.neighbors_json:
            d = _jloads(c.neighbors_json)
            return d.get("index", {}), d.get("cell_details", {})
        return {}, {}

    def get_radius(self) -> float:
        c = self.cache
        return c.radius_m if c else CONFLICT_RADIUS_M

    def get_pci_changes(self) -> dict:
        c = self.cache
        return _jloads(c.pci_changes_json) if c and c.pci_changes_json else {}

    def get_applied_solutions(self) -> dict:
        c = self.cache
        return _jloads(c.applied_solutions_json) if c and c.applied_solutions_json else {}

    def save_applied_solutions(self, solutions: dict) -> None:
        self._save_cache(applied_solutions_json=solutions)

    def get_solution_cache(self) -> dict:
        c = self.cache
        return _jloads(c.solution_cache_json) if c and c.solution_cache_json else {}

    def save_solution_cache(self, cache_data: dict) -> None:
        self._save_cache(solution_cache_json=cache_data)

    # ── Fichiers ──────────────────────────────────────────────────────────────

    @staticmethod
    def _file_path(stored_name: str) -> Path:
        return UPLOAD_DIR / stored_name

    def _project_files(self, *types) -> list[ProjectFile]:
        q = self.db.query(ProjectFile).filter_by(project_id=self.project.id)
        if types:
            q = q.filter(ProjectFile.file_type.in_(types))
        return q.all()

    def save_upload(self, file_data: bytes, original_name: str, file_type: str) -> ProjectFile:
        ext = Path(original_name).suffix.lower()
        stored = f"{uuid.uuid4().hex}{ext}"
        dest   = self._file_path(stored)
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(file_data)
        pf = ProjectFile(
            project_id=self.project.id,
            original_name=original_name,
            stored_name=stored,
            file_type=file_type,
            file_size=len(file_data),
        )
        self.db.add(pf)
        self.db.commit()
        self.db.refresh(pf)
        return pf

    def delete_file(self, file_id: int) -> bool:
        pf = (
            self.db.query(ProjectFile)
            .filter_by(id=file_id, project_id=self.project.id)
            .first()
        )
        if not pf:
            return False
        try:
            self._file_path(pf.stored_name).unlink(missing_ok=True)
        except OSError:
            pass
        self.db.delete(pf)
        # Invalider le cache (les données ont changé)
        if self.cache:
            self.cache.result_json = None
        self.db.commit()
        return True

    def _file_meta(self, f) -> dict:
        """Sérialise un ProjectFile en dict pour le frontend."""
        return {
            "id":          f.id,
            "name":        f.original_name,
            "uploaded_at": f.uploaded_at.isoformat() if f.uploaded_at else None,
            "file_size":   f.file_size,
        }

    def list_files(self) -> list[dict]:
        from datetime import datetime as _dt
        files = sorted(self._project_files("lte", "nr"), key=lambda f: f.uploaded_at or _dt.min)
        return [{**self._file_meta(f), "gen": "NR" if f.file_type == "nr" else "4G"} for f in files]

    def get_nr_details_file(self) -> Optional[dict]:
        """Métadonnées de tous les fichiers détails NR du projet, ou None."""
        files = self._project_files("nr_details")
        if not files:
            return None
        # Retourne le dernier pour la rétro-compat, mais list_all_files expose tous
        return self._file_meta(files[-1])

    def list_nr_details_files(self) -> list[dict]:
        from datetime import datetime as _dt
        files = sorted(self._project_files("nr_details"), key=lambda f: f.uploaded_at or _dt.min)
        return [self._file_meta(f) for f in files]

    def list_neighbors_files(self) -> list[dict]:
        from datetime import datetime as _dt
        files = sorted(self._project_files("neighbors"), key=lambda f: f.uploaded_at or _dt.min)
        return [self._file_meta(f) for f in files]

    def get_kpi_ta_file(self) -> Optional[dict]:
        """Dernier fichier KPI TA (rétro-compat)."""
        files = self._project_files("kpi_ta")
        if not files:
            return None
        return self._file_meta(files[-1])

    def list_kpi_ta_files(self) -> list[dict]:
        from datetime import datetime as _dt
        files = sorted(self._project_files("kpi_ta"), key=lambda f: f.uploaded_at or _dt.min)
        return [self._file_meta(f) for f in files]

    def list_sysconflicts_files(self) -> list[dict]:
        from datetime import datetime as _dt
        files = sorted(self._project_files("sysconflicts"), key=lambda f: f.uploaded_at or _dt.min)
        return [self._file_meta(f) for f in files]

    def list_all_files(self) -> dict:
        """Tous les fichiers du projet, groupés par type, avec dates."""
        return {
            "base":        self.list_files(),
            "nr_details":  self.list_nr_details_files(),
            "neighbors":   self.list_neighbors_files(),
            "kpi_ta":      self.list_kpi_ta_files(),
            "sysconflicts": self.list_sysconflicts_files(),
        }

    # ── Pipeline principal ────────────────────────────────────────────────────

    def _get_nr_details_path(self) -> Optional[Path]:
        """Retourne le chemin du dernier fichier détails NR (rétro-compat)."""
        files = self._project_files("nr_details")
        if not files:
            return None
        pf   = files[-1]
        path = self._file_path(pf.stored_name)
        return path if path.exists() else None

    def _load_nr_details_map(self) -> tuple:
        """Charge et fusionne TOUS les fichiers détails NR du projet (lectures parallèles).
        Les fichiers plus récents écrasent les clés des plus anciens."""
        files = sorted(self._project_files("nr_details"), key=lambda f: f.uploaded_at)
        if not files:
            return None, {}

        def _load_det(pf):
            path = self._file_path(pf.stored_name)
            if not path.exists():
                return None
            try:
                return load_nr_details(str(path))
            except Exception:
                return None

        with ThreadPoolExecutor(max_workers=min(len(files), _MAX_PARALLEL)) as pool:
            results = list(pool.map(_load_det, files))

        merged_map: dict = {}
        merged_gnb: dict = {}
        any_loaded = False
        for r in results:
            if r is not None:
                m, g = r
                merged_map.update(m)
                merged_gnb.update(g)
                any_loaded = True
        return (merged_map if any_loaded else None), merged_gnb

    def _build_dataframe(self) -> Optional[pd.DataFrame]:
        """Charge et fusionne tous les fichiers base LTE/NR en parallèle.
        Pour les cellules en doublon (même CellName), le fichier le plus récent gagne."""
        base_files = sorted(self._project_files("lte", "nr"), key=lambda f: f.uploaded_at)
        if not base_files:
            return None

        def _load_base(pf):
            path = self._file_path(pf.stored_name)
            if not path.exists():
                return None
            try:
                df, _ = load_file(str(path))
                return df
            except Exception:
                return None

        if len(base_files) == 1:
            return _load_base(base_files[0])

        with ThreadPoolExecutor(max_workers=min(len(base_files), _MAX_PARALLEL)) as pool:
            # pool.map préserve l'ordre → concat reste chronologique pour la dédup
            dfs = [r for r in pool.map(_load_base, base_files) if r is not None]

        if not dfs:
            return None
        if len(dfs) == 1:
            return dfs[0]
        combined = pd.concat(dfs, ignore_index=True)
        return combined.drop_duplicates(subset=["CellName"], keep="last").reset_index(drop=True)

    def _apply_pci_changes_to_df(self, df: pd.DataFrame, changes: dict) -> pd.DataFrame:
        df = df.copy()
        for sector_id, new_pci in changes.items():
            df.loc[df["_sector_id"] == sector_id, "PCI"] = new_pci
        return df

    def _build_result(self, df: pd.DataFrame, sites_data: list, conflicts: list, radius_m: float) -> dict:
        # Collect PCIs from enriched sites_data (NR PCI may differ from base file df)
        all_pcis_set = set(df["PCI"].dropna().astype(int).tolist())
        for s in sites_data:
            for c in s.get("cells", []):
                if c.get("pci") is not None:
                    all_pcis_set.add(int(c["pci"]))
        all_pcis = sorted(all_pcis_set)
        lat_vals = df["_site_lat"].dropna()
        lon_vals = df["_site_lon"].dropna()
        return {
            "sites":     sites_data,
            "pcis":      all_pcis,
            "conflicts": conflicts,
            "center": {
                "lat": float(lat_vals.mean()) if len(lat_vals) > 0 else 0.0,
                "lon": float(lon_vals.mean()) if len(lon_vals) > 0 else 0.0,
            },
            "stats": {
                "total_sites":         len(sites_data),
                "total_cells":         len(df),
                "total_conflicts":     len(conflicts),
                "sites_with_intra":    sum(1 for s in sites_data if s.get("has_intra")),
                "sites_with_conflict": sum(1 for s in sites_data if s.get("has_conflict")),
            },
            "params": {
                "conflict_radius_m": radius_m,
                "zoom_threshold":    ZOOM_THRESHOLD,
                "zoom_start":        ZOOM_START,
            },
            "files":       self.list_files(),
            "active_file": "",
        }

    def run_analysis(self, radius_m: Optional[float] = None) -> dict:
        """
        Analyse complète : parse les fichiers, construit les sites, fusionne les sites
        manuels, détecte les conflits. Persiste le résultat en cache.
        """
        if radius_m is None:
            radius_m = self.get_radius()

        df = self._build_dataframe()
        if df is None:
            raise ValueError("Aucun fichier de base chargé pour ce projet.")

        # Ré-appliquer les changements PCI déjà validés
        pci_changes = self.get_pci_changes()
        if pci_changes:
            df = self._apply_pci_changes_to_df(df, pci_changes)

        details_map, gnodeb_id_map = self._load_nr_details_map()
        sites_data  = build_sites(df, details_map, gnodeb_id_map)

        # Fusionner les sites manuels
        for ms in self.project.manual_sites:
            sites_data.append(_jloads(ms.site_json))

        # Réinitialiser les conflits
        for s in sites_data:
            for sec in s.get("sectors", []):
                sec["conflicts"] = []
            s["has_conflict"] = False

        result = self._build_result(df, sites_data, [], radius_m)
        self._save_cache(result_json=result, radius_m=radius_m)
        return _j(result)

    def run_conflicts(self, radius_m: Optional[float] = None) -> dict:
        """Détecte les conflits inter-sites sur les sites déjà en cache."""
        result = self.get_result()
        if not result:
            raise ValueError("Aucune analyse disponible. Lancez d'abord une analyse.")

        if radius_m is None:
            radius_m = self.get_radius()

        sites_data = result["sites"]

        # Réinitialiser
        for s in sites_data:
            for sec in s.get("sectors", []):
                if sec.get("status") == "conflict":
                    sec["status"] = "ok"
                sec["conflicts"] = []
            s["has_conflict"] = False
            s["site_color"] = SITE_COLOR_INTRA if s.get("has_intra") else SITE_COLOR_OK

        cf_result           = detect_conflicts(sites_data, radius_m)
        conflicts_by_sector = cf_result["by_sector"]
        conflict_list       = cf_result["list"]

        for s in sites_data:
            has_cf = False
            for sec in s.get("sectors", []):
                sec_cfs = conflicts_by_sector.get(sec["id"], [])
                sec["conflicts"] = sec_cfs
                if sec_cfs:
                    has_cf = True
                    if sec["status"] == "ok":
                        sec["status"] = "conflict"
            s["has_conflict"] = has_cf
            hi = s.get("has_intra", False)
            if hi and has_cf:   s["site_color"] = SITE_COLOR_BOTH
            elif hi:            s["site_color"] = SITE_COLOR_INTRA
            elif has_cf:        s["site_color"] = SITE_COLOR_CONFLICT
            else:               s["site_color"] = SITE_COLOR_OK

        result = {
            **result,
            "sites":     sites_data,
            "conflicts": conflict_list,
            "stats": {
                "total_sites":         len(sites_data),
                "total_cells":         result["stats"]["total_cells"],
                "total_conflicts":     len(conflict_list),
                "sites_with_intra":    sum(1 for s in sites_data if s.get("has_intra")),
                "sites_with_conflict": sum(1 for s in sites_data if s.get("has_conflict")),
            },
            "params": {**result.get("params", {}), "conflict_radius_m": radius_m},
        }
        self._save_cache(result_json=result, radius_m=radius_m)
        return _j(result)

    def apply_pci(self, sector_id: str, new_pci: int, radius_m: Optional[float] = None) -> dict:
        """Applique un changement PCI de manière incrémentale."""
        result = self.get_result()
        if not result:
            raise ValueError("Aucune analyse disponible.")

        if radius_m is None:
            radius_m = self.get_radius()

        sites_data = result["sites"]

        # Trouver le site/secteur
        aff_site = aff_sec = None
        for site in sites_data:
            for sec in site["sectors"]:
                if sec["id"] == sector_id:
                    aff_site, aff_sec = site, sec
                    break
            if aff_site:
                break

        if aff_site is None:
            raise ValueError(f"Secteur '{sector_id}' introuvable.")

        proto    = aff_sec["protocole"]
        gen      = aff_sec.get("generation", "LTE")
        aff_lat  = aff_site["lat"]
        aff_lon  = aff_site["lon"]

        changed_ids = {aff_site.get("site_id") or aff_site.get("name", "")}
        for cf in result["conflicts"]:
            if cf["sector_a"] == sector_id:
                changed_ids.add(cf["site_b"])
            elif cf["sector_b"] == sector_id:
                changed_ids.add(cf["site_a"])

        # Mettre à jour les cellules
        old_pci = aff_sec["cells"][0]["pci"] if aff_sec["cells"] else -1
        for cell in aff_sec["cells"]:
            cell["pci"]       = new_pci
            cell["pci_group"] = new_pci % PCI_MODULO

        # Couleur du cône
        pcis_set = {c["pci"] for c in aff_sec["cells"] if c.get("protocole") != "OTHER"}
        if proto == "OTHER":
            aff_sec["cone_color"] = CONE_COLOR_UNKNOWN
        elif len(pcis_set) == 1:
            aff_sec["cone_color"] = CONE_COLORS.get(new_pci % PCI_MODULO, CONE_COLOR_UNKNOWN)
        else:
            aff_sec["cone_color"] = CONE_COLOR_UNKNOWN

        # Vérifier collision intra-site
        intra = any(
            new_pci in {c["pci"] for c in sec["cells"] if c.get("protocole") != "OTHER"}
            for sec in aff_site["sectors"]
            if sec["id"] != sector_id
            and sec.get("protocole") == proto
            and sec.get("generation", "LTE") == gen
        )
        aff_sec["status"]     = "intra" if intra else "ok"
        aff_site["has_intra"] = any(s.get("status") in ("intra", "warn_pci") for s in aff_site["sectors"])

        # Supprimer les anciens conflits du secteur
        remaining = [
            cf for cf in result["conflicts"]
            if cf["sector_a"] != sector_id and cf["sector_b"] != sector_id
        ]

        # Trouver les nouveaux conflits (vectorisé numpy)
        cand_sites, cand_secs = [], []
        for s in sites_data:
            if (s.get("site_id") or s.get("name", "")) == (aff_site.get("site_id") or aff_site.get("name", "")):
                continue
            for sec in s["sectors"]:
                if sec.get("protocole") != proto:
                    continue
                if sec.get("generation", "LTE") != gen:
                    continue
                if new_pci not in {c["pci"] for c in sec["cells"]}:
                    continue
                cand_sites.append(s)
                cand_secs.append(sec)

        new_cfs = []
        if cand_sites:
            from config import EARTH_RADIUS_M
            R     = EARTH_RADIUS_M
            lat1r = np.radians(aff_lat)
            lat2r = np.radians(np.array([s["lat"] for s in cand_sites]))
            dlon  = np.radians(np.array([s["lon"] for s in cand_sites]) - aff_lon)
            dlat  = lat2r - lat1r
            a     = np.sin(dlat / 2)**2 + np.cos(lat1r) * np.cos(lat2r) * np.sin(dlon / 2)**2
            dists = R * 2 * np.arctan2(np.sqrt(a), np.sqrt(1.0 - a))

            for i, d in enumerate(dists.tolist()):
                if d <= radius_m:
                    os_   = cand_sites[i]
                    osec_ = cand_secs[i]
                    changed_ids.add(os_.get("site_id") or os_.get("name", ""))
                    new_cfs.append({
                        "pci": new_pci, "proto": proto,
                        "site_a": aff_site.get("site_id") or aff_site.get("name", ""), "sector_a": sector_id,
                        "label_a": aff_sec["label"],   "lat_a": aff_lat, "lon_a": aff_lon,
                        "site_b": os_.get("site_id") or os_.get("name", ""),       "sector_b": osec_.get("id") or osec_.get("label", "?"),
                        "label_b": osec_["label"],      "lat_b": os_["lat"], "lon_b": os_["lon"],
                        "distance_km": round(d / 1000, 2),
                    })

        all_conflicts = remaining + new_cfs

        # Reconstruire by_sector
        by_sec: dict = defaultdict(list)
        for cf in all_conflicts:
            by_sec[cf["sector_a"]].append({
                "pci": cf["pci"], "proto": cf["proto"],
                "site_id": cf["site_b"], "sector_id": cf["sector_b"],
                "label": cf["label_b"], "distance_km": cf["distance_km"],
                "lat": cf["lat_b"], "lon": cf["lon_b"],
            })
            by_sec[cf["sector_b"]].append({
                "pci": cf["pci"], "proto": cf["proto"],
                "site_id": cf["site_a"], "sector_id": cf["sector_a"],
                "label": cf["label_a"], "distance_km": cf["distance_km"],
                "lat": cf["lat_a"], "lon": cf["lon_a"],
            })

        for s in sites_data:
            if s["site_id"] not in changed_ids:
                continue
            has_cf = False
            for sec in s["sectors"]:
                sec_cfs = list(by_sec.get(sec["id"], []))
                sec["conflicts"] = sec_cfs
                if sec_cfs:
                    has_cf = True
                    if sec["status"] == "ok":
                        sec["status"] = "conflict"
                elif sec["status"] == "conflict":
                    sec["status"] = "ok"
            s["has_conflict"] = has_cf
            hi = s.get("has_intra", False)
            if hi and has_cf:   s["site_color"] = SITE_COLOR_BOTH
            elif hi:            s["site_color"] = SITE_COLOR_INTRA
            elif has_cf:        s["site_color"] = SITE_COLOR_CONFLICT
            else:               s["site_color"] = SITE_COLOR_OK

        stats = {
            "total_sites":         len(sites_data),
            "total_cells":         result["stats"]["total_cells"],
            "total_conflicts":     len(all_conflicts),
            "sites_with_intra":    sum(1 for s in sites_data if s.get("has_intra")),
            "sites_with_conflict": sum(1 for s in sites_data if s.get("has_conflict")),
        }
        result = {**result, "sites": sites_data, "conflicts": all_conflicts, "stats": stats}

        # Persister le changement PCI
        changes = self.get_pci_changes()
        changes[sector_id] = new_pci
        self._save_cache(result_json=result, pci_changes_json=changes, radius_m=radius_m)

        changed_sites = [s for s in sites_data if s["site_id"] in changed_ids]
        return _j({
            "type":          "patch",
            "changed_sites": changed_sites,
            "conflicts":     all_conflicts,
            "stats":         stats,
            "files":         self.list_files(),
            "active_file":   "",
        })

    def reset_working(self) -> dict:
        """Réinitialise les changements PCI et relance l'analyse."""
        c = self._get_or_create_cache()
        c.pci_changes_json = None
        self.db.commit()
        self._cache = c
        return self.run_analysis()

    # ── Recommandations PCI ───────────────────────────────────────────────────

    def get_recommendations(self, sector_a: str, sector_b: str, pci: int) -> dict:
        result = self.get_result()
        if not result:
            raise ValueError("Aucune analyse disponible.")
        cf = next(
            (c for c in result["conflicts"]
             if c["pci"] == pci and (
                 (c["sector_a"] == sector_a and c["sector_b"] == sector_b) or
                 (c["sector_a"] == sector_b and c["sector_b"] == sector_a)
             )),
            None,
        )
        if cf is None:
            raise ValueError("Conflit introuvable.")
        return _j(get_recommendations_for_conflict(cf, result["sites"], self.get_radius()))

    # ── Voisinage NR ──────────────────────────────────────────────────────────

    def upload_neighbors(
        self,
        nb_files_data: list[tuple[bytes, str]],
        det_data: Optional[bytes] = None,
        det_name: Optional[str] = None,
    ) -> dict:
        # Résoudre le chemin du fichier détails
        if det_data is not None and det_name:
            det_pf   = self.save_upload(det_data, det_name, "nr_details")
            det_path = str(self._file_path(det_pf.stored_name))
        else:
            stored = self._get_nr_details_path()
            if stored is None:
                raise ValueError(
                    "Aucun fichier détails NR disponible. "
                    "Chargez d'abord le fichier détails dans la section 'Fichiers de base'."
                )
            det_path = str(stored)

        # Sauvegarder les nouveaux fichiers
        for raw, name in nb_files_data:
            self.save_upload(raw, name, "neighbors")

        # Combiner TOUS les fichiers voisinage stockés (existants + nouveaux)
        from datetime import datetime as _dt
        all_nb_files = sorted(
            self._project_files("neighbors"),
            key=lambda f: f.uploaded_at or _dt.min,
        )
        if len(all_nb_files) == 1:
            # Fichier unique : passer directement à load_neighbors_data (gère xlsx/csv)
            p = self._file_path(all_nb_files[0].stored_name)
            nb_path = str(p) if p.exists() else None
            if nb_path is None:
                raise ValueError("Impossible de lire les fichiers voisins.")
        else:
            def _read_nb(pf):
                path = self._file_path(pf.stored_name)
                if not path.exists():
                    return None
                try:
                    ext = path.suffix.lower()
                    return pd.read_excel(str(path), engine='calamine') if ext in ('.xlsx', '.xls') \
                           else pd.read_csv(str(path), sep=None, engine="python")
                except Exception:
                    return None

            with ThreadPoolExecutor(max_workers=min(len(all_nb_files), _MAX_PARALLEL)) as pool:
                dfs = [r for r in pool.map(_read_nb, all_nb_files) if r is not None]

            if not dfs:
                raise ValueError("Impossible de lire les fichiers voisins.")
            combined = pd.concat(dfs, ignore_index=True).drop_duplicates(keep='last')
            tmp_name = f"nb_combined_{uuid.uuid4().hex}.csv"
            tmp_path = UPLOAD_DIR / tmp_name
            combined.to_csv(tmp_path, index=False)
            nb_path = str(tmp_path)

        index, cell_details, cell_freq_index = load_neighbors_data(nb_path, det_path)
        self._save_cache(neighbors_json={
            "index": index, "cell_details": cell_details,
            "cell_freq_index": cell_freq_index, "generation": "NR",
        })
        return {"ok": True, "site_count": len(index)}

    def get_neighbors_for_site(self, site_id: str) -> dict:
        index, _ = self.get_neighbors()
        if not index:
            raise ValueError("Aucun fichier de voisinage chargé.")
        entry = index.get(site_id)
        if entry is None:
            return {"site_id": site_id, "neighbors_by_site": [], "total": 0}
        by_site: dict = {}
        for nb in entry["neighbors"]:
            nb_can = nb["neighbor_canonical_id"]
            if nb_can not in by_site:
                by_site[nb_can] = {
                    "canonical_id": nb_can,
                    "gnodeb_name":  nb["neighbor_gnodeb_name"],
                    "gnodeb_id":    nb["neighbor_gnodeb_id"],
                    "cells": [],
                }
            by_site[nb_can]["cells"].append({
                "source_cell_id":     nb["source_cell_id"],
                "neighbor_cell_id":   nb["neighbor_cell_id"],
                "neighbor_cell_name": nb["neighbor_cell_name"],
                "neighbor_sector":    nb["neighbor_sector"],
            })
        return _j({"site_id": site_id, "gnodeb_name": entry["gnodeb_name"],
                   "neighbors_by_site": list(by_site.values()), "total": len(by_site)})

    def _neighbors_generation(self) -> str:
        c = self.cache
        if c and c.neighbors_json:
            return _jloads(c.neighbors_json).get("generation", "NR")
        return "NR"

    def _get_cell_freq_index(self) -> dict:
        """Retourne {"canonical:nr_cell_id" → {cell_name, ssb_frequency, duplex_mode}}."""
        c = self.cache
        if c and c.neighbors_json:
            return _jloads(c.neighbors_json).get("cell_freq_index", {})
        return {}

    def get_neighbor_pci_conflicts(self) -> dict:
        """
        Détection des conflits PCI cellule-à-cellule dans les voisins déclarés.

        Algorithme :
          1. Construire cell_pci_map[(canonical, nr_cell_id)] depuis result["sites"]
             (PCI vient du fichier base) + cell_freq_index (SSB freq, duplex, cell_name_det).
          2. Pour chaque lien de voisinage déclaré, collecter les infos cellule source/cible.
          3. Grouper par cellule source → détection collision / confusion.
          4. Agréger par site source pour la sortie.
        """
        index, _ = self.get_neighbors()
        result   = self.get_result()
        if not index:
            return {"error_hint": "no_neighbors", "groups": [],
                    "stats": {"collision_count": 0, "confusion_count": 0, "total": 0}}
        if not result:
            return {"error_hint": "no_analysis", "groups": [],
                    "stats": {"collision_count": 0, "confusion_count": 0, "total": 0}}

        nb_gen          = self._neighbors_generation()
        cell_freq_index = self._get_cell_freq_index()

        # ── 1. cell_pci_map[(canonical, nr_cell_id)] ──────────────────────────
        # PCI  : fichier base (result["sites"])
        # SSB freq / duplex / cell_name_det : cell_freq_index (fichier détails)
        cell_pci_map: dict = {}
        for site in result["sites"]:
            sid = site.get("site_id") or site.get("name", "")
            if not sid:
                continue
            for sector in site.get("sectors", []):
                if sector.get("generation", "LTE") != nb_gen:
                    continue
                for cell in sector.get("cells", []):
                    pci    = cell.get("pci")
                    cid    = cell.get("cell_id")
                    if pci is None or not cid:
                        continue
                    nr_cid = int(cid)
                    fi     = cell_freq_index.get(f"{sid}:{nr_cid}", {})
                    cell_pci_map[(sid, nr_cid)] = {
                        "pci":            int(pci),
                        "sector_label":   sector.get("label", "?"),
                        "mode":           sector.get("protocole", "OTHER"),
                        "cell_name_base": cell.get("name", ""),
                        "cell_name_det":  fi.get("cell_name", ""),
                        "ssb_frequency":  fi.get("ssb_frequency"),
                        "duplex_mode":    fi.get("duplex_mode", "UNKNOWN"),
                    }

        # Fallback par numéro de secteur (dernier chiffre du Cell ID) : couvre les
        # cas où le base 5G et le fichier voisinage/détails utilisent des numérotations
        # différentes pour le même gNodeB (ex. SOU_0053_LM→81/82/83 vs SOU_0053_TF→31/32/33).
        cell_pci_by_sector: dict = {}
        for (sid, nr_cid), entry in cell_pci_map.items():
            try:
                sec_num = int(str(nr_cid)[-1])
                cell_pci_by_sector.setdefault((sid, sec_num), entry)
            except (ValueError, TypeError):
                pass

        # ── 2. Collecter les liens cellule-à-cellule par cellule source ────────
        # (src_can, src_nr_cid) → {(nb_pci, nb_ssb) → list of neighbor cell dicts}
        src_cell_map: dict = {}

        for src_can, entry in index.items():
            for nb in entry["neighbors"]:
                src_cell_id = nb.get("source_nr_cell_id") or nb.get("source_cell_id")
                if not src_cell_id:
                    continue
                src_cell_id = int(src_cell_id)

                nb_can     = nb["neighbor_canonical_id"]
                nb_cell_id = nb.get("neighbor_nr_cell_id") or nb.get("neighbor_cell_id")
                if not nb_cell_id:
                    continue
                nb_cell_id = int(nb_cell_id)

                if nb_can == src_can:
                    continue

                # PCI cible (fichier base via cell_pci_map, fallback par secteur)
                nb_base = cell_pci_map.get((nb_can, nb_cell_id))
                if not nb_base:
                    try:
                        sec = int(str(nb_cell_id)[-1])
                        nb_base = cell_pci_by_sector.get((nb_can, sec))
                    except (ValueError, TypeError):
                        pass
                if not nb_base:
                    continue

                # SSB freq cible : d'abord depuis l'entrée enrichie, sinon cell_pci_map
                nb_ssb  = nb.get("neighbor_ssb_frequency")
                if nb_ssb is None:
                    nb_ssb = nb_base.get("ssb_frequency")
                nb_dup  = nb.get("neighbor_duplex_mode") or nb_base.get("duplex_mode", "UNKNOWN")

                nb_pci  = nb_base["pci"]
                cf_key  = (nb_pci, nb_ssb)

                src_key = (src_can, src_cell_id)
                src_cell_map.setdefault(src_key, {}).setdefault(cf_key, []).append({
                    "canonical":     nb_can,
                    "nr_cell_id":    nb_cell_id,
                    "cell_name":     nb_base.get("cell_name_det") or nb.get("neighbor_cell_name", ""),
                    "pci":           nb_pci,
                    "ssb_frequency": nb_ssb,
                    "duplex_mode":   nb_dup,
                    "sector_label":  nb_base["sector_label"],
                })

        # ── 3. Détecter les conflits par cellule source ────────────────────────
        cell_conflicts: list = []
        n_col = n_con = 0

        for (src_can, src_cid), cf_map in src_cell_map.items():
            src_base = cell_pci_map.get((src_can, src_cid))
            if not src_base:
                try:
                    sec = int(str(src_cid)[-1])
                    src_base = cell_pci_by_sector.get((src_can, sec))
                except (ValueError, TypeError):
                    pass
            if not src_base:
                continue
            src_pci = src_base["pci"]
            src_ssb = src_base.get("ssb_frequency")

            for (nb_pci, nb_ssb), raw_nb_list in cf_map.items():
                # Dédoublonner (même lien peut apparaître plusieurs fois)
                seen: set = set()
                nb_list: list = []
                for nb in raw_nb_list:
                    k = (nb["canonical"], nb["nr_cell_id"])
                    if k not in seen:
                        seen.add(k)
                        nb_list.append(nb)

                nb_distinct_sites = len({n["canonical"] for n in nb_list})

                # Collision : cellule source a même (PCI, fréquence compatible)
                freq_compat = (nb_ssb is None or src_ssb is None or src_ssb == nb_ssb)
                is_collision = (src_pci == nb_pci and freq_compat)

                if is_collision:
                    gtype = "collision"; n_col += 1
                elif nb_distinct_sites >= 2:
                    gtype = "confusion"; n_con += 1
                else:
                    continue

                # Nom de cellule : préférer le nom issu du fichier détails
                src_cell_name = src_base.get("cell_name_det") or src_base.get("cell_name_base", "")

                cell_conflicts.append({
                    "source_canonical":       src_can,
                    "source_sector":          src_base["sector_label"],
                    "source_cell_name":       src_cell_name,
                    "source_nr_cell_id":      src_cid,
                    "source_pci":             src_pci,
                    "source_ssb_frequency":   src_ssb,
                    "source_duplex_mode":     src_base.get("duplex_mode", "UNKNOWN"),
                    "conflict_type":          gtype,
                    "conflict_pci":           nb_pci,
                    "conflict_ssb_frequency": nb_ssb,
                    "generation":             nb_gen,
                    "neighbors":              nb_list,
                })

        # ── 4. Agréger par site source ─────────────────────────────────────────
        by_site: dict = {}
        for cc in cell_conflicts:
            by_site.setdefault(cc["source_canonical"], []).append(cc)

        groups: list = []
        for src_can, ccs in by_site.items():
            col = sum(1 for c in ccs if c["conflict_type"] == "collision")
            con = sum(1 for c in ccs if c["conflict_type"] == "confusion")
            groups.append({
                "source_canonical": src_can,
                "generation":       nb_gen,
                "collision_count":  col,
                "confusion_count":  con,
                "total":            col + con,
                "cell_conflicts":   ccs,
            })
        groups.sort(key=lambda g: (-g["collision_count"], g["source_canonical"]))

        return _j({
            "groups": groups,
            "stats":  {
                "collision_count": n_col,
                "confusion_count": n_con,
                "total":           n_col + n_con,
            },
        })

    # ── KPI Timing Advance ────────────────────────────────────────────────────

    def get_kpi_ta(self) -> dict:
        c = self.cache
        return _jloads(c.kpi_ta_json) if c and c.kpi_ta_json else {}

    def upload_kpi_ta(self, file_data: bytes, filename: str) -> dict:
        from processing.kpi_ta_loader import load_kpi_ta
        self.save_upload(file_data, filename, "kpi_ta")
        # Fusionner TOUS les fichiers KPI TA du projet (le plus récent gagne par cellule)
        merged: dict = {}
        for pf in sorted(self._project_files("kpi_ta"), key=lambda f: f.uploaded_at):
            path = self._file_path(pf.stored_name)
            if not path.exists():
                continue
            try:
                merged.update(load_kpi_ta(str(path)))
            except Exception:
                continue
        self._save_cache(kpi_ta_json=merged)
        return {"ok": True, "cell_count": len(merged), "filename": filename}

    # ── Conflits système ──────────────────────────────────────────────────────

    def upload_sys_conflicts(self, file_data: bytes, filename: str) -> dict:
        self.save_upload(file_data, filename, "sysconflicts")
        # Fusionner TOUS les fichiers conflits système (le plus récent gagne par clé)
        merged: dict = {}  # (source_cell, conflict_cell, conflict_pci) → conflict dict
        for pf in sorted(self._project_files("sysconflicts"), key=lambda f: f.uploaded_at):
            path = self._file_path(pf.stored_name)
            if not path.exists():
                continue
            try:
                for c in load_system_conflicts(str(path)):
                    key = (
                        c.get("source_cell_name", ""),
                        c.get("conflict_cell_name", ""),
                        c.get("conflict_pci"),
                    )
                    merged[key] = c
            except Exception:
                continue
        conflicts = list(merged.values())
        all_pf    = sorted(self._project_files("sysconflicts"), key=lambda f: f.uploaded_at)
        fp        = [(pf.id, str(pf.uploaded_at)) for pf in all_pf]
        self._save_cache(sys_conflicts_json={"_fp": fp, "_data": conflicts})
        return {"ok": True, "count": len(conflicts), "filename": filename}

    def get_sys_conflict_recommendations(self, source_canonical: str, conflict_pci: int,
                                          threshold_km: Optional[float] = None,
                                          reserved_pcis=None) -> dict:
        result = self.get_result()
        if not result:
            raise ValueError("Aucune analyse disponible.")
        index, cell_details = self.get_neighbors()
        return _j(get_sys_recommendations(
            source_canonical=source_canonical,
            conflict_pci=int(conflict_pci),
            all_sys_conflicts=self.get_sys_conflicts(),
            sites_data=result["sites"],
            neighbors_index=index,
            cell_details=cell_details,
            threshold_km=float(threshold_km) if threshold_km else None,
            reserved_pcis=reserved_pcis,
        ))

    def get_group_conflict_recommendations(self, conflict_pci: int,
                                           threshold_km: Optional[float] = None,
                                           reserved_pcis=None,
                                           pci_range: tuple | None = None) -> dict:
        result = self.get_result()
        if not result:
            raise ValueError("Aucune analyse disponible.")
        index, cell_details = self.get_neighbors()
        return _j(get_group_recommendations(
            conflict_pci=int(conflict_pci),
            all_sys_conflicts=self.get_sys_conflicts(),
            sites_data=result["sites"],
            neighbors_index=index,
            cell_details=cell_details,
            threshold_km=float(threshold_km) if threshold_km else None,
            reserved_pcis=reserved_pcis,
            pci_range=pci_range,
        ))

    def get_pci_options(self, site_id: str, current_pci: int,
                        threshold_km: Optional[float] = None,
                        reserved_pcis=None,
                        pci_range: tuple | None = None) -> dict:
        result = self.get_result()
        if not result:
            raise ValueError("Aucune analyse disponible.")
        index, _ = self.get_neighbors()
        site = _get_site(result["sites"], site_id)
        if not site:
            raise ValueError(f"Site {site_id} introuvable.")
        direct      = _get_neighbor_pcis(site_id, index, result["sites"])
        second      = _get_second_hop_pcis(site_id, index, result["sites"])
        excluded    = direct | second | set(reserved_pcis or [])
        pci_int     = int(current_pci)
        pci_all     = _recommend_pci_all_modulos(pci_int, site["lat"], site["lon"],
                                                  result["sites"], excluded,
                                                  pci_range=pci_range)
        primary_mod = pci_int % 3
        return _j({
            "site":           site_id,
            "current_pci":    pci_int,
            "options":        pci_all.get(primary_mod, []),            # compat
            "options_by_mod": {str(k): v for k, v in pci_all.items()},
        })

    # ── Sites manuels ─────────────────────────────────────────────────────────

    def add_manual_site(self, site_dict: dict) -> dict:
        """Sauvegarde un site manuel en DB et l'intègre dans le cache."""
        name = str(site_dict.get("name", "")).strip().upper()
        if not name:
            raise ValueError("Nom de site requis.")
        result = self.get_result()
        existing_ids = {s.get("site_id") or s.get("name", "") for s in (result["sites"] if result else [])}
        if name in existing_ids:
            raise ValueError(f"Le site '{name}' existe déjà.")

        ms = ManualSite(
            project_id=self.project.id,
            canonical_id=name,
            lat=float(site_dict.get("lat", 0)),
            lon=float(site_dict.get("lon", 0)),
            site_json=_jdumps(site_dict),
        )
        self.db.add(ms)

        if result:
            if "site_id" not in site_dict:
                site_dict = {**site_dict, "site_id": name}
            result["sites"].append(site_dict)
            self._save_cache(result_json=result)
        else:
            self.db.commit()

        return _j({"ok": True, "count": len(self.project.manual_sites)})

    def list_manual_sites(self) -> list:
        return [_jloads(ms.site_json) for ms in self.project.manual_sites]

    def delete_manual_site(self, canonical_id: str) -> bool:
        ms = (
            self.db.query(ManualSite)
            .filter_by(project_id=self.project.id, canonical_id=canonical_id.upper())
            .first()
        )
        if not ms:
            return False
        self.db.delete(ms)
        result = self.get_result()
        if result:
            result["sites"] = [s for s in result["sites"] if s["site_id"] != canonical_id.upper()]
            self._save_cache(result_json=result)
        else:
            self.db.commit()
        return True

    # ── Recommandations nouveau site ──────────────────────────────────────────

    def recommend_pci_for_sector(self, body: dict) -> dict:
        result = self.get_result()
        print(f"[svc.recommend_pci_for_sector] result={'OK' if result else 'None'} body={body}")
        if not result:
            raise ValueError("Aucune analyse disponible.")
        return _j(recommend_pci_for_sector(
            new_lat=float(body["lat"]), new_lon=float(body["lon"]),
            azimuth=float(body.get("azimuth", 0)),
            generation=body.get("generation", "LTE"),
            protocol=body.get("protocol", "FDD"),
            sites_data=result["sites"],
            radius_m=float(body.get("radius_m", self.get_radius())),
            excluded_pcis=body.get("excluded_pcis"),
            pci_min=body.get("pci_min"),
            pci_max=body.get("pci_max"),
        ))

    def recommend_pci_block(self, body: dict) -> dict:
        result = self.get_result()
        print(f"[svc.recommend_pci_block] result={'OK' if result else 'None'} body={body}")
        if not result:
            raise ValueError("Aucune analyse disponible.")
        return _j(recommend_pci_block(
            new_lat=float(body["lat"]), new_lon=float(body["lon"]),
            generation=body.get("generation", "LTE"),
            num_sectors=int(body.get("num_sectors", 3)),
            sites_data=result["sites"],
            radius_m=float(body.get("radius_m", self.get_radius())),
            excluded_pcis=body.get("excluded_pcis"),
            pci_min=body.get("pci_min"),
            pci_max=body.get("pci_max"),
            protocol=body.get("protocol"),
        ))

    # ── Exports ───────────────────────────────────────────────────────────────

    def export_conflicts_csv(self) -> bytes:
        result = self.get_result()
        if not result or not result.get("conflicts"):
            raise ValueError("Aucun conflit à exporter.")
        df = pd.DataFrame(result["conflicts"])
        # Anti-injection de formule : les colonnes texte (noms de site/cellule)
        # viennent de fichiers uploadés et peuvent contenir un contenu hostile.
        obj_cols = df.select_dtypes(include="object").columns
        df[obj_cols] = df[obj_cols].map(_csv_safe)
        buf = df.to_csv(index=False)
        return buf.encode("utf-8-sig")

    def export_new_sites_csv(self, sites: Optional[list] = None) -> bytes:
        if sites is None:
            sites = self.list_manual_sites()
        if not sites:
            raise ValueError("Aucun site à exporter.")
        output = io.StringIO()
        writer = csv.writer(output, delimiter=";")
        writer.writerow([
            "Site", "Latitude", "Longitude",
            "Secteur", "Azimuth (°)", "Protocole", "Génération",
            "Cellule", "PCI", "PCI mod3",
            "Voisin le plus proche", "Distance min (km)", "Statut",
        ])
        for site in sites:
            for sec in site.get("sectors", []):
                for cell in sec.get("cells", []):
                    pci = cell.get("pci")
                    writer.writerow([
                        _csv_safe(site.get("name", "")), round(float(site.get("lat", 0)), 6),
                        round(float(site.get("lon", 0)), 6),
                        _csv_safe(sec.get("label", "")), sec.get("azimuth", ""),
                        sec.get("protocol", ""), sec.get("generation", ""),
                        _csv_safe(cell.get("name", "")), pci if pci is not None else "",
                        pci % PCI_MODULO if pci is not None else "",
                        _csv_safe(cell.get("nearest_site", "")), cell.get("min_dist_km", ""),
                        "Safe" if cell.get("safe") else "Risqué" if pci is not None else "Non défini",
                    ])
        return output.getvalue().encode("utf-8-sig")

    def export_new_sites_xlsx(self, sites=None) -> bytes:
        if sites is None:
            sites = self.list_manual_sites()
        if not sites:
            raise ValueError("Aucun site à exporter.")

        wb = Workbook()
        ws = wb.active
        ws.title = "Nouveaux Sites PCI"

        # ── Styles ───────────────────────────────────────────────────────────
        HDR_FILL  = PatternFill("solid", fgColor="1E3A5F")
        HDR_FONT  = Font(bold=True, color="FFFFFF", size=10, name="Calibri")
        HDR_ALIGN = Alignment(horizontal="center", vertical="center", wrap_text=True)

        NOTE_FILL = PatternFill("solid", fgColor="EEF4FF")
        NOTE_FONT = Font(italic=True, size=10, name="Calibri")

        EVEN_FILL = PatternFill("solid", fgColor="F4F8FC")
        ODD_FILL  = PatternFill("solid", fgColor="FFFFFF")
        DATA_FONT = Font(size=10, name="Calibri")
        DATA_ALIGN = Alignment(vertical="center")

        SAFE_FONT  = Font(size=10, name="Calibri", color="1E7E34")
        RISKY_FONT = Font(size=10, name="Calibri", color="C0392B")

        # ── En-têtes ─────────────────────────────────────────────────────────
        HEADERS = [
            "Site", "Latitude", "Longitude", "Azimuth (°)",
            "Secteur", "Génération", "Protocole",
            "Cellule", "PCI", "PCI mod3",
            "Note d'optimisation",
        ]
        for col, h in enumerate(HEADERS, 1):
            cell = ws.cell(row=1, column=col, value=h)
            cell.font  = HDR_FONT
            cell.fill  = HDR_FILL
            cell.alignment = HDR_ALIGN

        ws.freeze_panes = "A2"
        ws.row_dimensions[1].height = 28

        # ── Données ──────────────────────────────────────────────────────────
        row_idx = 2
        for site in sites:
            note = site.get("note", "") or ""
            for sec in site.get("sectors", []):
                for cell in sec.get("cells", []):
                    pci      = cell.get("pci")
                    row_data = [
                        _csv_safe(site.get("name", "")),
                        round(float(site.get("lat", 0)), 6),
                        round(float(site.get("lon", 0)), 6),
                        sec.get("azimuth", ""),
                        _csv_safe(sec.get("label", "")),
                        sec.get("generation", ""),
                        sec.get("protocol", ""),
                        _csv_safe(cell.get("name", "")),
                        pci if pci is not None else "",
                        pci % PCI_MODULO if pci is not None else "",
                        _csv_safe(note),
                    ]
                    base_fill = EVEN_FILL if row_idx % 2 == 0 else ODD_FILL
                    NOTE_COL  = len(HEADERS)
                    for col, val in enumerate(row_data, 1):
                        c = ws.cell(row=row_idx, column=col, value=val)
                        c.font      = NOTE_FONT if col == NOTE_COL else DATA_FONT
                        c.fill      = NOTE_FILL if col == NOTE_COL else base_fill
                        c.alignment = DATA_ALIGN
                    ws.row_dimensions[row_idx].height = 16
                    row_idx += 1

        # ── Largeurs des colonnes ─────────────────────────────────────────────
        COL_WIDTHS = [14, 13, 13, 10, 9, 12, 11, 22, 7, 8, 44]
        for i, w in enumerate(COL_WIDTHS, 1):
            ws.column_dimensions[get_column_letter(i)].width = w

        buf = io.BytesIO()
        wb.save(buf)
        buf.seek(0)
        return buf.read()

    # Champs du cache d'analyse à sauvegarder/restaurer tels quels — une seule
    # liste à tenir à jour, plutôt que de désérialiser chaque champ séparément
    # (c'est l'oubli de champs ici qui causait la perte des conflits résolus).
    _CACHE_FIELDS = (
        "result_json", "sys_conflicts_json", "neighbors_json",
        "pci_changes_json", "applied_solutions_json", "solution_cache_json",
        "kpi_ta_json",
    )

    def export_project_zip(self) -> bytes:
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
            manifest = {
                "version": "3.0",
                "project": {"name": self.project.name, "description": self.project.description},
            }
            zf.writestr("manifest.json", _jdumps(manifest))

            # Cache d'analyse complet (résultat, conflits système, voisinage,
            # changements PCI appliqués, solutions résolues, rayon) en un seul bloc.
            c = self.cache
            if c:
                cache_dump = {f: _jloads(getattr(c, f)) for f in self._CACHE_FIELDS if getattr(c, f)}
                cache_dump["radius_m"] = c.radius_m
                zf.writestr("cache.json", _jdumps(cache_dump))

            # Fichiers sources réellement uploadés (contenu, pas juste le nom)
            # → sans ça, "Fichiers" reste vide après import et tout réanalyse échoue.
            files_meta = []
            for pf in self.project.files:
                path = self._file_path(pf.stored_name)
                if path.exists():
                    zf.write(str(path), f"files/{pf.stored_name}")
                    files_meta.append({
                        "original_name": pf.original_name, "stored_name": pf.stored_name,
                        "file_type": pf.file_type, "file_size": pf.file_size,
                    })
            if files_meta:
                zf.writestr("files_meta.json", _jdumps(files_meta))

            manual = self.list_manual_sites()
            if manual:
                zf.writestr("manual_sites.json", _jdumps(manual))
        buf.seek(0)
        return buf.read()

    @staticmethod
    def import_project_zip(db: Session, raw: bytes) -> Project:
        """Reconstruit un nouveau projet à partir d'un export .pciproj (zip)."""
        try:
            zf = zipfile.ZipFile(io.BytesIO(raw))
        except zipfile.BadZipFile:
            raise ValueError("Fichier .pciproj invalide (archive corrompue).")

        # Garde-fou anti zip-bomb : taille totale décompressée annoncée par le
        # zip lui-même (métadonnée, lecture immédiate sans décompresser).
        total_uncompressed = sum(zi.file_size for zi in zf.infolist())
        if total_uncompressed > 2 * 1024 * 1024 * 1024:
            raise ValueError("Fichier .pciproj invalide (contenu décompressé trop volumineux).")

        names = set(zf.namelist())
        if "manifest.json" not in names:
            raise ValueError("Fichier .pciproj invalide (manifest manquant).")

        manifest  = _jloads(zf.read("manifest.json"))
        base_name = (manifest.get("project") or {}).get("name") or "Projet importé"

        project = Project(name=f"{base_name} (importé)")
        db.add(project)
        db.flush()

        svc = AnalysisService(db, project)

        if "cache.json" in names:
            cache_dump   = _jloads(zf.read("cache.json"))
            cache_fields = {f: cache_dump[f] for f in AnalysisService._CACHE_FIELDS if f in cache_dump}
            if "radius_m" in cache_dump:
                cache_fields["radius_m"] = float(cache_dump["radius_m"])
            if cache_fields:
                svc._save_cache(**cache_fields)

        # Fichiers sources : recopier le contenu sur disque et recréer les lignes ProjectFile.
        # fm vient du contenu JSON du zip importé, donc entièrement contrôlé par
        # l'utilisateur (ou par qui a produit le .pciproj) — jamais utiliser
        # fm['stored_name'] tel quel comme nom de fichier disque : Path(...).name
        # ne garde que le composant final et neutralise tout "../" éventuel.
        if "files_meta.json" in names:
            for fm in _jloads(zf.read("files_meta.json")):
                raw_name = str(fm.get("stored_name") or "")
                zip_path = f"files/{raw_name}"
                if zip_path not in names:
                    continue
                safe_name = Path(raw_name).name
                if not safe_name or Path(safe_name).suffix.lower() not in ALLOWED_EXTENSIONS:
                    continue
                new_stored_name = f"{uuid.uuid4().hex}_{safe_name}"
                dest = UPLOAD_DIR / new_stored_name
                if dest.resolve().parent != UPLOAD_DIR.resolve():
                    continue
                with open(dest, "wb") as out:
                    out.write(zf.read(zip_path))
                db.add(ProjectFile(
                    project_id=project.id,
                    original_name=str(fm.get("original_name") or safe_name)[:255],
                    stored_name=new_stored_name,
                    file_type=str(fm.get("file_type") or "")[:30],
                    file_size=fm.get("file_size"),
                ))
            db.commit()

        if "manual_sites.json" in names:
            for site in _jloads(zf.read("manual_sites.json")):
                db.add(ManualSite(
                    project_id=project.id,
                    canonical_id=str(site.get("site_id", "")).upper(),
                    lat=float(site.get("lat", 0)),
                    lon=float(site.get("lon", 0)),
                    site_json=_jdumps(site),
                ))
            db.commit()

        db.refresh(project)
        return project
