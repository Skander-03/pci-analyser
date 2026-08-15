"""
Dépendances FastAPI injectées dans les routes.
"""
from fastapi import Depends, HTTPException, status
from sqlalchemy.orm import Session

from database.engine import get_db
from database.models import Project


def get_project(
    project_id: int,
    db: Session = Depends(get_db),
) -> Project:
    """Récupère le projet demandé (application mono-utilisateur, pas de scoping par compte)."""
    project = db.query(Project).filter_by(id=project_id).first()
    if not project:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Projet introuvable",
        )
    return project
