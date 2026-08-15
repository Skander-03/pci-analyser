"""
Routes d'analyse — remplace api/routes.py.
Toutes les opérations sont scoped à un projet (/api/projects/{project_id}/...).
"""
import traceback
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile, status
from typing import Optional
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import StreamingResponse
try:
    from fastapi.responses import ORJSONResponse as _JSONResp
except ImportError:
    from fastapi.responses import JSONResponse as _JSONResp
from sqlalchemy.orm import Session

from config import CONFLICT_RADIUS_M, ZOOM_START, ZOOM_THRESHOLD, UPLOAD_MAX_MB, ALLOWED_EXTENSIONS
from database.engine import get_db
from database.models import Project
from services.analysis_service import AnalysisService
from api.deps import get_project

router = APIRouter()

_MAX_BYTES = UPLOAD_MAX_MB * 1024 * 1024

# Signatures binaires attendues pour les formats Excel -- .xlsx (et .xls
# "moderne") est un conteneur ZIP, l'ancien format .xls est un fichier OLE2.
_MAGIC_ZIP  = b"PK\x03\x04"
_MAGIC_OLE2 = b"\xD0\xCF\x11\xE0\xA1\xB1\x1A\xE1"


def _svc(project: Project, db: Session) -> AnalysisService:
    return AnalysisService(db, project)


def _check_file(file: UploadFile):
    ext = Path(file.filename or "").suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail=f"Type de fichier non supporté : {ext}. Acceptés : {', '.join(ALLOWED_EXTENSIONS)}",
        )


def _check_content(data: bytes, filename: str):
    """
    Contrôle la signature binaire réelle du contenu reçu par rapport à
    l'extension déclarée -- l'extension seule ne garantit rien sur ce qu'un
    client envoie. Le fichier n'est jamais exécuté (seulement parsé par
    pandas/openpyxl), mais rejeter un contenu trompeur tôt évite de tenter de
    parser n'importe quoi.
    """
    ext = Path(filename or "").suffix.lower()
    if ext in (".xlsx", ".xls"):
        if not (data.startswith(_MAGIC_ZIP) or data.startswith(_MAGIC_OLE2)):
            raise HTTPException(
                status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
                detail=f"{filename} : contenu invalide pour un fichier Excel.",
            )
    elif ext == ".csv":
        # Un CSV est du texte -- un octet NUL dans les premiers Ko trahit un
        # fichier binaire simplement renommé plutôt qu'un vrai CSV.
        if b"\x00" in data[:8192]:
            raise HTTPException(
                status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
                detail=f"{filename} : contenu binaire inattendu pour un fichier CSV.",
            )


async def _read_upload(file: UploadFile, max_bytes: int = _MAX_BYTES) -> bytes:
    """
    Lecture bornée en mémoire, par blocs -- lire le fichier entier avant de
    contrôler sa taille permettrait à un client d'épuiser la mémoire du
    process avec un fichier surdimensionné avant tout rejet.
    """
    chunks: list[bytes] = []
    total = 0
    while True:
        chunk = await file.read(1024 * 1024)
        if not chunk:
            break
        total += len(chunk)
        if total > max_bytes:
            raise HTTPException(
                status_code=413,
                detail=f"{file.filename} dépasse la taille maximale autorisée.",
            )
        chunks.append(chunk)
    return b"".join(chunks)


# ── Configuration ─────────────────────────────────────────────────────────────

@router.get("/{project_id}/config")
def get_config(project: Project = Depends(get_project)):
    return {
        "zoom_start":        ZOOM_START,
        "zoom_threshold":    ZOOM_THRESHOLD,
        "conflict_radius_m": CONFLICT_RADIUS_M,
    }


# ── Données courantes ─────────────────────────────────────────────────────────

@router.get("/{project_id}/data")
def get_data(project: Project = Depends(get_project), db: Session = Depends(get_db)):
    result = _svc(project, db).get_result()
    if result is None:
        raise HTTPException(status_code=404, detail="Aucune analyse disponible.")
    return result


# ── Fichiers de base ──────────────────────────────────────────────────────────

@router.get("/{project_id}/files")
def list_files(project: Project = Depends(get_project), db: Session = Depends(get_db)):
    return _svc(project, db).list_all_files()


@router.post("/{project_id}/files/upload")
async def upload_files(
    project_id: int,
    files: list[UploadFile] = File(...),
    gen: str = Form("4G"),
    project: Project = Depends(get_project),
    db: Session = Depends(get_db),
):
    if not files:
        raise HTTPException(status_code=400, detail="Aucun fichier reçu.")
    svc      = _svc(project, db)
    saved    = []
    file_type = "nr" if gen == "NR" else "lte"
    for f in files:
        _check_file(f)
        data = await _read_upload(f)
        _check_content(data, f.filename)
        # Écriture disque + parsing éventuel déportés sur un thread du pool --
        # libère la boucle événementielle pendant que d'autres uploads (voisins,
        # KPI TA, conflits système...) tournent en parallèle côté client.
        await run_in_threadpool(svc.save_upload, data, f.filename, file_type)
        saved.append(f.filename)
    if not saved:
        raise HTTPException(status_code=400, detail="Aucun fichier valide reçu.")
    return {"ok": True, "saved": saved, **svc.list_all_files()}


@router.delete("/{project_id}/files/{file_id}")
def delete_file(
    project_id: int,
    file_id: int,
    project: Project = Depends(get_project),
    db: Session = Depends(get_db),
):
    svc = _svc(project, db)
    if not svc.delete_file(file_id):
        raise HTTPException(status_code=404, detail="Fichier non trouvé.")
    return {"ok": True, **svc.list_all_files()}


# ── Analyse ───────────────────────────────────────────────────────────────────

@router.post("/{project_id}/analyze")
def analyze(
    project_id: int,
    body: dict = {},
    project: Project = Depends(get_project),
    db: Session = Depends(get_db),
):
    radius_m = float(body.get("conflict_radius_m", CONFLICT_RADIUS_M))
    try:
        return _svc(project, db).run_analysis(radius_m)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Erreur inattendue : {e}")


@router.post("/{project_id}/analyze-conflicts")
def analyze_conflicts(
    project_id: int,
    body: dict = {},
    project: Project = Depends(get_project),
    db: Session = Depends(get_db),
):
    radius_m = float(body.get("conflict_radius_m", CONFLICT_RADIUS_M))
    try:
        return _svc(project, db).run_conflicts(radius_m)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Erreur : {e}")


@router.post("/{project_id}/apply-pci")
def apply_pci(
    project_id: int,
    body: dict,
    project: Project = Depends(get_project),
    db: Session = Depends(get_db),
):
    sector_id = body.get("sector_id", "")
    new_pci   = int(body.get("new_pci", -1))
    radius_m  = float(body.get("conflict_radius_m", CONFLICT_RADIUS_M))
    if new_pci < 0 or new_pci > 1007:
        raise HTTPException(status_code=400, detail="PCI invalide (0–1007).")
    try:
        return _svc(project, db).apply_pci(sector_id, new_pci, radius_m)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/{project_id}/reset-working")
def reset_working(
    project_id: int,
    project: Project = Depends(get_project),
    db: Session = Depends(get_db),
):
    try:
        return _svc(project, db).reset_working()
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/{project_id}/recommendations")
def recommendations(
    project_id: int,
    body: dict,
    project: Project = Depends(get_project),
    db: Session = Depends(get_db),
):
    try:
        return _svc(project, db).get_recommendations(
            body.get("sector_a", ""), body.get("sector_b", ""), int(body.get("pci", -1))
        )
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))


# ── Voisinage NR ──────────────────────────────────────────────────────────────

@router.post("/{project_id}/upload-nr-details")
async def upload_nr_details(
    project_id: int,
    details_file: UploadFile = File(...),
    project: Project = Depends(get_project),
    db: Session = Depends(get_db),
):
    """Sauvegarde le fichier détails NR (PCI, fréquences, noms cellules) pour ce projet."""
    _check_file(details_file)
    data = await _read_upload(details_file)
    _check_content(data, details_file.filename)
    try:
        svc = _svc(project, db)
        await run_in_threadpool(svc.save_upload, data, details_file.filename, "nr_details")
        return {"ok": True, "filename": details_file.filename, **svc.list_all_files()}
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e))


@router.get("/{project_id}/neighbors-status")
def neighbors_status(project: Project = Depends(get_project), db: Session = Depends(get_db)):
    index, _ = _svc(project, db).get_neighbors()
    return {"loaded": bool(index), "site_count": len(index)}


@router.post("/{project_id}/upload-neighbors")
async def upload_neighbors(
    project_id: int,
    neighbors_files: list[UploadFile] = File(...),
    details_file: Optional[UploadFile] = File(None),
    project: Project = Depends(get_project),
    db: Session = Depends(get_db),
):
    if not neighbors_files:
        raise HTTPException(status_code=400, detail="Requis : au moins un fichier voisins.")
    nb_data = []
    for f in neighbors_files:
        _check_file(f)
        raw = await _read_upload(f)
        _check_content(raw, f.filename)
        nb_data.append((raw, f.filename))
    det_data = None
    det_name = None
    if details_file is not None:
        _check_file(details_file)
        det_data = await _read_upload(details_file)
        _check_content(det_data, details_file.filename)
        det_name = details_file.filename
    try:
        svc = _svc(project, db)
        result = await run_in_threadpool(svc.upload_neighbors, nb_data, det_data, det_name)
        return {**result, **svc.list_all_files()}
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/{project_id}/neighbors/{site_id:path}")
def get_neighbors_for_site(
    project_id: int,
    site_id: str,
    project: Project = Depends(get_project),
    db: Session = Depends(get_db),
):
    try:
        return _svc(project, db).get_neighbors_for_site(site_id)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))


@router.get("/{project_id}/neighbor-pci-conflicts")
def neighbor_pci_conflicts(project: Project = Depends(get_project), db: Session = Depends(get_db)):
    return _svc(project, db).get_neighbor_pci_conflicts()


# ── État complet du projet (batch endpoint) ───────────────────────────────────

@router.get("/{project_id}/project-state")
def project_state(project: Project = Depends(get_project), db: Session = Depends(get_db)):
    """
    Retourne en un seul appel tout ce dont le frontend a besoin au chargement :
    résultat d'analyse, conflits système, liste de fichiers, présence voisins.
    Remplace 4–6 appels GET séparés → latence réseau divisée par 4.
    Sérialisé via ORJSONResponse (3–5× plus rapide que json stdlib).
    """
    svc         = _svc(project, db)
    result      = svc.get_result()
    nb_index, _ = svc.get_neighbors()
    payload = {
        "result":           result,
        "sys_conflicts":    svc.get_sys_conflicts(),
        "files":            svc.list_all_files(),
        "has_neighbors":    bool(nb_index),
        "neighbors_count":  len(nb_index) if nb_index else 0,
        "radius_m":         svc.get_radius(),
    }
    return _JSONResp(content=payload)


# ── KPI Timing Advance ────────────────────────────────────────────────────────

@router.post("/{project_id}/upload-kpi-ta")
async def upload_kpi_ta(
    project_id: int,
    file: UploadFile = File(...),
    project: Project = Depends(get_project),
    db: Session = Depends(get_db),
):
    _check_file(file)
    data = await _read_upload(file, max_bytes=_MAX_BYTES * 10)  # fichier KPI peut être large (>50 Mo)
    _check_content(data, file.filename)
    try:
        svc = _svc(project, db)
        result = await run_in_threadpool(svc.upload_kpi_ta, data, file.filename)
        return {**result, **svc.list_all_files()}
    except Exception as e:
        raise HTTPException(status_code=422, detail=str(e))


@router.get("/{project_id}/kpi-ta-status")
def kpi_ta_status(project: Project = Depends(get_project), db: Session = Depends(get_db)):
    data = _svc(project, db).get_kpi_ta()
    return {"loaded": bool(data), "cell_count": len(data), "data": data}


# ── Conflits système ──────────────────────────────────────────────────────────

@router.post("/{project_id}/upload-system-conflicts")
async def upload_system_conflicts(
    project_id: int,
    file: UploadFile = File(...),
    project: Project = Depends(get_project),
    db: Session = Depends(get_db),
):
    _check_file(file)
    data = await _read_upload(file)
    _check_content(data, file.filename)
    try:
        svc = _svc(project, db)
        result = await run_in_threadpool(svc.upload_sys_conflicts, data, file.filename)
        return {**result, **svc.list_all_files()}
    except Exception as e:
        raise HTTPException(status_code=422, detail=str(e))


@router.get("/{project_id}/system-conflicts")
def get_system_conflicts(project: Project = Depends(get_project), db: Session = Depends(get_db)):
    cf = _svc(project, db).get_sys_conflicts()
    return {"conflicts": cf, "count": len(cf)}


@router.post("/{project_id}/sys-conflict-recommendations")
def sys_conflict_recommendations(
    project_id: int,
    body: dict,
    project: Project = Depends(get_project),
    db: Session = Depends(get_db),
):
    if body.get("conflict_pci") is None:
        raise HTTPException(status_code=400, detail="conflict_pci manquant.")
    try:
        pci_min = body.get("pci_min")
        pci_max = body.get("pci_max")
        pci_range = (int(pci_min), int(pci_max)) if pci_min is not None and pci_max is not None else None
        return _svc(project, db).get_group_conflict_recommendations(
            body["conflict_pci"],
            body.get("threshold_km"),
            body.get("reserved_pcis", []),
            pci_range=pci_range,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/{project_id}/pci-options")
def pci_options(
    project_id: int,
    body: dict,
    project: Project = Depends(get_project),
    db: Session = Depends(get_db),
):
    if not body.get("site_id") or body.get("current_pci") is None:
        raise HTTPException(status_code=400, detail="Paramètres manquants.")
    try:
        pci_min = body.get("pci_min")
        pci_max = body.get("pci_max")
        pci_range = (int(pci_min), int(pci_max)) if pci_min is not None and pci_max is not None else None
        return _svc(project, db).get_pci_options(
            body["site_id"], body["current_pci"],
            body.get("threshold_km"), body.get("reserved_pcis", []),
            pci_range=pci_range,
        )
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))


# ── Solutions appliquées (persistance inter-sessions) ────────────────────────

@router.get("/{project_id}/applied-solutions")
def get_applied_solutions(project: Project = Depends(get_project), db: Session = Depends(get_db)):
    return {"solutions": _svc(project, db).get_applied_solutions()}


@router.post("/{project_id}/applied-solutions")
def save_applied_solutions(
    project_id: int,
    body: dict,
    project: Project = Depends(get_project),
    db: Session = Depends(get_db),
):
    solutions = body.get("solutions", {})
    if not isinstance(solutions, dict):
        raise HTTPException(status_code=400, detail="solutions doit être un objet.")
    _svc(project, db).save_applied_solutions(solutions)
    return {"ok": True, "count": len(solutions)}


# ── Cache des solutions calculées (persistance inter-sessions) ────────────────

@router.get("/{project_id}/solution-cache")
def get_solution_cache(project: Project = Depends(get_project), db: Session = Depends(get_db)):
    return {"cache": _svc(project, db).get_solution_cache()}


@router.post("/{project_id}/solution-cache")
def save_solution_cache(
    project_id: int,
    body: dict,
    project: Project = Depends(get_project),
    db: Session = Depends(get_db),
):
    cache_data = body.get("cache", {})
    if not isinstance(cache_data, dict):
        raise HTTPException(status_code=400, detail="cache doit être un objet.")
    _svc(project, db).save_solution_cache(cache_data)
    return {"ok": True}


# ── Sites manuels ─────────────────────────────────────────────────────────────

@router.post("/{project_id}/new-site/recommend")
def new_site_recommend(
    project_id: int,
    body: dict,
    project: Project = Depends(get_project),
    db: Session = Depends(get_db),
):
    print(f"[recommend] project_id={project_id} body_keys={list(body.keys()) if body else 'empty'}")
    try:
        result = _svc(project, db).recommend_pci_for_sector(body)
        print(f"[recommend] OK recs={len(result.get('recommendations', []))}")
        return result
    except Exception as e:
        print("[recommend] ERREUR:", traceback.format_exc())
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/{project_id}/new-site/recommend-block")
def new_site_recommend_block(
    project_id: int,
    body: dict,
    project: Project = Depends(get_project),
    db: Session = Depends(get_db),
):
    print(f"[recommend-block] project_id={project_id} body_keys={list(body.keys()) if body else 'empty'}")
    try:
        result = _svc(project, db).recommend_pci_block(body)
        print(f"[recommend-block] OK blocks={len(result.get('blocks', []))}")
        return result
    except Exception as e:
        print("[recommend-block] ERREUR:", traceback.format_exc())
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/{project_id}/new-site/save")
def new_site_save(
    project_id: int,
    body: dict,
    project: Project = Depends(get_project),
    db: Session = Depends(get_db),
):
    try:
        return _svc(project, db).add_manual_site(body)
    except ValueError as e:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT if "existe déjà" in str(e) else 400,
            detail=str(e),
        )


@router.get("/{project_id}/new-site/list")
def new_site_list(project: Project = Depends(get_project), db: Session = Depends(get_db)):
    sites = _svc(project, db).list_manual_sites()
    return {"sites": sites, "count": len(sites)}


@router.delete("/{project_id}/new-site/{canonical_id}")
def new_site_delete(
    project_id: int,
    canonical_id: str,
    project: Project = Depends(get_project),
    db: Session = Depends(get_db),
):
    if not _svc(project, db).delete_manual_site(canonical_id):
        raise HTTPException(status_code=404, detail="Site introuvable.")
    return {"ok": True}


# ── Exports ───────────────────────────────────────────────────────────────────

@router.get("/{project_id}/export/conflicts")
def export_conflicts(project: Project = Depends(get_project), db: Session = Depends(get_db)):
    try:
        data = _svc(project, db).export_conflicts_csv()
        return Response(
            content=data, media_type="text/csv",
            headers={"Content-Disposition": "attachment; filename=conflits_pci.csv"},
        )
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))


@router.post("/{project_id}/export/new-sites")
def export_new_sites(
    project_id: int,
    body: dict = {},
    project: Project = Depends(get_project),
    db: Session = Depends(get_db),
):
    try:
        data = _svc(project, db).export_new_sites_csv(body.get("sites"))
        return Response(
            content=data, media_type="text/csv",
            headers={"Content-Disposition": "attachment; filename=nouveaux_sites_pci.csv"},
        )
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))


@router.post("/{project_id}/export/new-sites-xlsx")
def export_new_sites_xlsx(
    project_id: int,
    body: dict = {},
    project: Project = Depends(get_project),
    db: Session = Depends(get_db),
):
    try:
        data = _svc(project, db).export_new_sites_xlsx(body.get("sites"))
        return Response(
            content=data,
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={"Content-Disposition": "attachment; filename=nouveaux_sites_pci.xlsx"},
        )
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))


@router.get("/{project_id}/export/project")
def export_project(project: Project = Depends(get_project), db: Session = Depends(get_db)):
    try:
        data = _svc(project, db).export_project_zip()
        return Response(
            content=data, media_type="application/octet-stream",
            headers={"Content-Disposition": f"attachment; filename={project.name}.pciproj"},
        )
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
