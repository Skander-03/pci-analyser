"""
PCI Analyser — Point d'entrée FastAPI
Remplace l'ancien app.py Flask.
"""
import os
from contextlib import asynccontextmanager
from pathlib import Path

import uvicorn
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from slowapi.middleware import SlowAPIMiddleware
from slowapi.util import get_remote_address

from config import ALLOWED_ORIGINS, ENABLE_API_DOCS, LOCAL_TOKEN, UPLOAD_DIR
from database.engine import init_db


# ── Lifespan ──────────────────────────────────────────────────────────────────

@asynccontextmanager
async def lifespan(app: FastAPI):
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    init_db()
    yield


# ── Application ───────────────────────────────────────────────────────────────

limiter = Limiter(key_func=get_remote_address, default_limits=["200/minute"])

app = FastAPI(
    title="PCI Analyser",
    description=(
        "Analyse et gestion des conflits PCI pour réseaux mobiles 4G LTE / 5G NR. "
        "Détection de collisions, recommandations PCI, gestion multi-projet."
    ),
    version="4.0.0",
    lifespan=lifespan,
    docs_url="/api/docs" if ENABLE_API_DOCS else None,
    redoc_url="/api/redoc" if ENABLE_API_DOCS else None,
    openapi_url="/api/openapi.json" if ENABLE_API_DOCS else None,
)

app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)


# ── Middleware sécurité ────────────────────────────────────────────────────────

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization", "X-Local-Token"],
)

# Compresse les réponses JSON volumineuses (sites/secteurs/cellules) avant envoi —
# réduit fortement le temps de transfert réseau, sans toucher au calcul côté client.
app.add_middleware(GZipMiddleware, minimum_size=1024)

# Active réellement les default_limits déclarés sur le Limiter ci-dessus — sans
# ce middleware, slowapi ne fait rien tant qu'aucune route n'est décorée avec
# @limiter.limit(...) explicitement.
app.add_middleware(SlowAPIMiddleware)


@app.middleware("http")
async def local_token_guard(request: Request, call_next):
    """
    L'API tourne sur un port loopback mais reste joignable par tout process du
    poste — ce jeton (généré côté serveur, transmis au frontend via l'URL au
    lancement) empêche qu'un autre processus/utilisateur local n'appelle l'API
    à l'insu de l'utilisateur. /static et / restent ouverts : c'est le seul
    moyen pour le frontend de charger le JS qui va porter ce jeton.
    """
    if request.url.path.startswith("/api/"):
        if request.headers.get("x-local-token") != LOCAL_TOKEN:
            return JSONResponse(
                status_code=401,
                content={"detail": "Non autorisé — relancez l'application depuis PCI Analyser."},
            )
    return await call_next(request)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"]  = "nosniff"
    response.headers["X-Frame-Options"]         = "DENY"
    response.headers["X-XSS-Protection"]        = "1; mode=block"
    response.headers["Referrer-Policy"]         = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"]      = "geolocation=(), microphone=(), camera=()"
    # Note : script-src doit garder 'unsafe-inline' tant que le frontend utilise
    # des handlers onclick="..." inline (voir onclick attributes dans static/js) ;
    # les autres directives resserrent quand même la surface (exfiltration,
    # framing, plugins) même dans ce cas.
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; "
        "script-src 'self' 'unsafe-inline'; "
        "style-src 'self' 'unsafe-inline'; "
        "img-src 'self' data: https://*.tile.openstreetmap.org; "
        "connect-src 'self'; "
        "object-src 'none'; "
        "base-uri 'none'; "
        "frame-ancestors 'none'"
    )
    return response


# ── Routers ───────────────────────────────────────────────────────────────────

from api.routers.projects import router as projects_router
from api.routers.analysis import router as analysis_router

app.include_router(projects_router, prefix="/api/projects",         tags=["Projets"])
app.include_router(analysis_router, prefix="/api/projects",         tags=["Analyse"])


# ── Fichiers statiques & SPA ──────────────────────────────────────────────────

_STATIC = Path(__file__).parent / "static"

app.mount("/static", StaticFiles(directory=str(_STATIC)), name="static")


@app.get("/", include_in_schema=False)
@app.get("/index.html", include_in_schema=False)
async def index():
    return FileResponse(str(_STATIC / "index.html"))


# ── Gestion erreurs globale ───────────────────────────────────────────────────

@app.exception_handler(404)
async def not_found_handler(request: Request, exc):
    if request.url.path.startswith("/api/"):
        # Preserve specific detail from route handlers; only override Starlette's generic "Not Found"
        detail = getattr(exc, "detail", None)
        if not detail or detail == "Not Found":
            detail = "Endpoint introuvable"
        return JSONResponse(status_code=404, content={"detail": detail})
    return FileResponse(str(_STATIC / "index.html"))


@app.exception_handler(500)
async def server_error_handler(request: Request, exc):
    import logging
    logging.getLogger("uvicorn.error").exception("Unhandled 500: %s", exc)
    return JSONResponse(status_code=500, content={"detail": "Erreur interne du serveur"})


# ── Lancement direct ──────────────────────────────────────────────────────────

if __name__ == "__main__":
    # Loopback par défaut : cet outil manipule des données réseau confidentielles
    # et n'a pas d'authentification utilisateur — il ne doit jamais être exposé
    # au réseau local par défaut. Positionner HOST=0.0.0.0 explicitement reste
    # possible pour un déploiement serveur assumé, mais ce n'est plus le défaut.
    uvicorn.run(
        "main:app",
        host=os.environ.get("HOST", "127.0.0.1"),
        port=int(os.environ.get("PORT", 5000)),
        reload=os.environ.get("RELOAD", "false").lower() == "true",
        # Garder 1 worker avec SQLite : plusieurs process partagent mal le WAL
        # et auraient chacun leur propre _sys_cf_cache. Le vrai parallélisme
        # est dans les ThreadPoolExecutor de analysis_service.py.
        workers=int(os.environ.get("WORKERS", 1)),
    )
