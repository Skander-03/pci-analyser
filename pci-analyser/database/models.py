from sqlalchemy import (
    Column, Integer, String, Float, DateTime,
    ForeignKey, Text, Index,
)
from sqlalchemy.orm import relationship, DeclarativeBase
from datetime import datetime


class Base(DeclarativeBase):
    pass


class Project(Base):
    __tablename__ = "projects"

    id          = Column(Integer, primary_key=True, index=True)
    name        = Column(String(100), nullable=False)
    description = Column(Text, nullable=True)
    created_at  = Column(DateTime, nullable=False, default=datetime.utcnow)
    updated_at  = Column(DateTime, nullable=False, default=datetime.utcnow, onupdate=datetime.utcnow)

    files        = relationship(
        "ProjectFile", back_populates="project",
        cascade="all, delete-orphan", passive_deletes=True,
    )
    manual_sites = relationship(
        "ManualSite", back_populates="project",
        cascade="all, delete-orphan", passive_deletes=True,
    )
    cache        = relationship(
        "AnalysisCache", back_populates="project",
        uselist=False, cascade="all, delete-orphan", passive_deletes=True,
    )

    __table_args__ = (
        Index("ix_projects_updated", "updated_at"),
    )


class ProjectFile(Base):
    """Fichier uploadé appartenant à un projet."""
    __tablename__ = "project_files"

    id            = Column(Integer, primary_key=True, index=True)
    project_id    = Column(Integer, ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    original_name = Column(String(255), nullable=False)
    stored_name   = Column(String(255), nullable=False, unique=True)   # UUID + extension
    file_type     = Column(String(30),  nullable=False)
    # lte | nr | neighbors | neighbors_details | sysconflicts
    file_size     = Column(Integer, nullable=True)
    uploaded_at   = Column(DateTime, nullable=False, default=datetime.utcnow)

    project = relationship("Project", back_populates="files")


class ManualSite(Base):
    """Site ajouté manuellement via l'outil d'ajout (persisté en DB)."""
    __tablename__ = "manual_sites"

    id           = Column(Integer, primary_key=True, index=True)
    project_id   = Column(Integer, ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    canonical_id = Column(String(100), nullable=False)
    lat          = Column(Float, nullable=False)
    lon          = Column(Float, nullable=False)
    site_json    = Column(Text, nullable=False)   # dict complet pour le rendu carte
    created_at   = Column(DateTime, nullable=False, default=datetime.utcnow)

    project = relationship("Project", back_populates="manual_sites")


class AnalysisCache(Base):
    """
    Cache de l'analyse courante d'un projet.
    Évite de re-parser tous les fichiers à chaque rechargement.
    Source de vérité pour les modifications PCI appliquées.
    """
    __tablename__ = "analysis_cache"

    id                 = Column(Integer, primary_key=True)
    project_id         = Column(
        Integer, ForeignKey("projects.id", ondelete="CASCADE"),
        unique=True, nullable=False,
    )
    result_json              = Column(Text, nullable=True)   # _last_result complet (sites+conflicts+stats)
    sys_conflicts_json       = Column(Text, nullable=True)   # liste conflits système
    neighbors_json           = Column(Text, nullable=True)   # {index, cell_details}
    pci_changes_json         = Column(Text, nullable=True)   # {sector_id: new_pci} — changements appliqués
    applied_solutions_json   = Column(Text, nullable=True)   # {"cfPci|key": {type, description, newPci}}
    solution_cache_json      = Column(Text, nullable=True)   # {"cacheKey": {type, data/resA/resB, reservedHash}}
    kpi_ta_json              = Column(Text, nullable=True)   # {cell_name: {avg, min, max, s: [[h, v], ...]}}
    radius_m                 = Column(Float, nullable=False, default=10000.0)
    analyzed_at              = Column(DateTime, nullable=True)

    project = relationship("Project", back_populates="cache")
