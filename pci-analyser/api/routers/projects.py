from datetime import datetime
from typing import Optional

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from sqlalchemy.orm import Session

from config import UPLOAD_DIR, UPLOAD_MAX_MB
from database.engine import get_db
from database.models import Project
from schemas.project import ProjectCreate, ProjectOut
from services.analysis_service import AnalysisService
from api.deps import get_project

router = APIRouter()

# Un .pciproj empaquette plusieurs fichiers sources -- plafond plus généreux
# qu'un upload simple, mais toujours borné (évite l'épuisement mémoire).
_MAX_IMPORT_BYTES = UPLOAD_MAX_MB * 10 * 1024 * 1024


async def _read_bounded(file: UploadFile, max_bytes: int) -> bytes:
    chunks: list[bytes] = []
    total = 0
    while True:
        chunk = await file.read(1024 * 1024)
        if not chunk:
            break
        total += len(chunk)
        if total > max_bytes:
            raise HTTPException(status_code=413, detail=f"{file.filename} dépasse la taille maximale autorisée.")
        chunks.append(chunk)
    return b"".join(chunks)


@router.get("/current", response_model=Optional[ProjectOut])
def get_current_project(db: Session = Depends(get_db)):
    """
    Projet le plus récemment modifié — ou None s'il n'y en a aucun.
    Ne crée RIEN automatiquement : la création n'a lieu que sur action explicite
    de l'utilisateur (Nouveau projet / Ouvrir un projet / Importer).
    """
    return db.query(Project).order_by(Project.updated_at.desc()).first()


@router.get("", response_model=list[ProjectOut])
def list_projects(db: Session = Depends(get_db)):
    return db.query(Project).order_by(Project.updated_at.desc()).all()


@router.post("", response_model=ProjectOut, status_code=status.HTTP_201_CREATED)
def create_project(body: ProjectCreate, db: Session = Depends(get_db)):
    proj = Project(name=body.name, description=body.description)
    db.add(proj)
    db.commit()
    db.refresh(proj)
    return proj


@router.post("/import", response_model=ProjectOut, status_code=status.HTTP_201_CREATED)
async def import_project(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    """Recrée un projet à partir d'un fichier .pciproj exporté précédemment."""
    raw = await _read_bounded(file, _MAX_IMPORT_BYTES)
    try:
        return AnalysisService.import_project_zip(db, raw)
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/{project_id}", response_model=ProjectOut)
def get_project_by_id(
    project_id: int,
    project: Project = Depends(get_project),
):
    return project


@router.patch("/{project_id}", response_model=ProjectOut)
def rename_project(
    project_id: int,
    body: ProjectCreate,
    project: Project = Depends(get_project),
    db: Session = Depends(get_db),
):
    project.name        = body.name
    project.description = body.description
    # Forcé explicitement : un "Sauvegarder" doit marquer le projet comme
    # tout juste sauvegardé même si le nom saisi est identique à l'actuel
    # (sinon SQLAlchemy peut ne détecter aucun changement et ne pas déclencher
    # le onupdate de updated_at).
    project.updated_at = datetime.utcnow()
    db.commit()
    db.refresh(project)
    return project


@router.delete("/{project_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_project(
    project_id: int,
    project: Project = Depends(get_project),
    db: Session = Depends(get_db),
):
    # Le cascade SQLAlchemy supprime les lignes project_files en DB, mais pas
    # les fichiers physiques sur disque — on les efface d'abord explicitement
    # pour ne pas accumuler des uploads orphelins dans data/uploads.
    for pf in project.files:
        try:
            (UPLOAD_DIR / pf.stored_name).unlink(missing_ok=True)
        except OSError:
            pass
    db.delete(project)
    db.commit()


@router.post("/{project_id}/activate")
def activate_project(
    project_id: int,
    project: Project = Depends(get_project),
    db: Session = Depends(get_db),
):
    """Marque le projet comme le plus récemment actif (touche updated_at)."""
    project.updated_at = datetime.utcnow()
    db.commit()
    db.refresh(project)
    return {
        "id":         project.id,
        "name":       project.name,
        "updated_at": project.updated_at.isoformat(),
    }
