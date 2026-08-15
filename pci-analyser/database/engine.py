from sqlalchemy import create_engine, event, text
from sqlalchemy.orm import sessionmaker, Session
from typing import Generator
from config import DATABASE_URL, UPLOAD_DIR

engine = create_engine(
    DATABASE_URL,
    connect_args={"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {},
    pool_pre_ping=True,
)

# Activer les foreign keys pour SQLite
if DATABASE_URL.startswith("sqlite"):
    @event.listens_for(engine, "connect")
    def _set_sqlite_pragma(conn, _):
        conn.execute("PRAGMA foreign_keys=ON")
        conn.execute("PRAGMA journal_mode=WAL")      # meilleures lectures concurrentes
        conn.execute("PRAGMA synchronous=NORMAL")    # sécurité OK, fsync moins fréquent
        conn.execute("PRAGMA cache_size=-32000")     # 32 MB de cache page en mémoire
        conn.execute("PRAGMA mmap_size=134217728")   # 128 MB de fichier mappé en RAM
        conn.execute("PRAGMA temp_store=MEMORY")     # tables temporaires en RAM

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


def _migrate_add_columns():
    """Ajoute les colonnes introduites après la création initiale de la DB."""
    migrations = [
        "ALTER TABLE analysis_cache ADD COLUMN applied_solutions_json TEXT",
        "ALTER TABLE analysis_cache ADD COLUMN solution_cache_json TEXT",
        "ALTER TABLE analysis_cache ADD COLUMN kpi_ta_json TEXT",
    ]
    with engine.connect() as conn:
        for sql in migrations:
            try:
                conn.execute(text(sql))
                conn.commit()
            except Exception:
                pass  # colonne déjà présente


def _migrate_remove_user_management():
    """
    Retire l'ancien système multi-utilisateur d'une DB existante.

    SQLite refuse ALTER TABLE ... DROP COLUMN sur une colonne impliquée dans une
    contrainte FOREIGN KEY (ici projects.user_id → users.id) : il faut reconstruire
    la table (procédure recommandée par la doc SQLite) plutôt qu'un simple DROP COLUMN.

    Important : on construit la nouvelle table sous un nom temporaire puis on la
    RENOMME en "projects" à la fin (et non l'inverse) — seul un ALTER TABLE RENAME
    met à jour automatiquement les FOREIGN KEY des autres tables (project_files,
    manual_sites, analysis_cache) qui pointent vers "projects". Renommer l'ancienne
    table puis créer une nouvelle "projects" de zéro laisserait ces FK pointer vers
    l'ancien nom (table ensuite supprimée → référence cassée).
    """
    with engine.connect() as conn:
        cols = [row[1] for row in conn.execute(text("PRAGMA table_info(projects)")).fetchall()]
        if "user_id" in cols:
            conn.execute(text("PRAGMA foreign_keys=OFF"))
            conn.execute(text("""
                CREATE TABLE projects_new_migration (
                    id INTEGER NOT NULL PRIMARY KEY,
                    name VARCHAR(100) NOT NULL,
                    description TEXT,
                    created_at DATETIME NOT NULL,
                    updated_at DATETIME NOT NULL
                )
            """))
            conn.execute(text("""
                INSERT INTO projects_new_migration (id, name, description, created_at, updated_at)
                SELECT id, name, description, created_at, updated_at FROM projects
            """))
            conn.execute(text("DROP TABLE projects"))
            conn.execute(text("ALTER TABLE projects_new_migration RENAME TO projects"))
            conn.execute(text("CREATE INDEX IF NOT EXISTS ix_projects_updated ON projects (updated_at)"))
            conn.commit()
            conn.execute(text("PRAGMA foreign_keys=ON"))

        try:
            conn.execute(text("DROP TABLE IF EXISTS users"))
            conn.commit()
        except Exception:
            pass


def init_db():
    from .models import Base
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    Base.metadata.create_all(bind=engine)
    _migrate_add_columns()
    _migrate_remove_user_management()


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
