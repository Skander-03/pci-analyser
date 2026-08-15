# -*- mode: python ; coding: utf-8 -*-
"""
PyInstaller spec — PCI Analyser Desktop V4
Génère un dossier dist/PCI_Analyser/ avec PCI_Analyser.exe à l'intérieur.
"""

from pathlib import Path
SPEC_DIR = Path(SPECPATH)

block_cipher = None

a = Analysis(
    ['app_desktop.py'],
    pathex=[str(SPEC_DIR)],
    binaries=[],
    datas=[
        # Fichiers statiques bundlés dans le répertoire d'install (HTML/CSS/JS + vendor)
        ('static', 'static'),
        # Icône utilisée à la fois pour la ressource EXE (icon= plus bas) et
        # pour la fenêtre de contrôle tkinter (root.iconbitmap à l'exécution).
        ('icon.ico', '.'),
    ],
    hiddenimports=[
        # ── uvicorn ──────────────────────────────────────────────────────────
        'uvicorn',
        'uvicorn.main',
        'uvicorn.config',
        'uvicorn.logging',
        'uvicorn.loops',
        'uvicorn.loops.auto',
        'uvicorn.loops.asyncio',
        'uvicorn.protocols',
        'uvicorn.protocols.http',
        'uvicorn.protocols.http.auto',
        'uvicorn.protocols.http.h11_impl',
        'uvicorn.protocols.http.httptools_impl',
        'uvicorn.protocols.websockets',
        'uvicorn.protocols.websockets.auto',
        'uvicorn.protocols.websockets.websockets_impl',
        'uvicorn.protocols.websockets.wsproto_impl',
        'uvicorn.lifespan',
        'uvicorn.lifespan.off',
        'uvicorn.lifespan.on',
        # ── FastAPI / Starlette ───────────────────────────────────────────────
        'fastapi',
        'fastapi.responses',
        'fastapi.staticfiles',
        'fastapi.middleware.cors',
        'fastapi.middleware.gzip',
        'starlette',
        'starlette.routing',
        'starlette.responses',
        'starlette.staticfiles',
        'starlette.middleware.cors',
        'starlette.middleware.gzip',
        'anyio',
        'anyio.from_thread',
        # ── pydantic (v2) ────────────────────────────────────────────────────
        'pydantic',
        'pydantic.fields',
        'pydantic.main',
        'pydantic.networks',
        'pydantic_core',
        # ── SQLAlchemy ────────────────────────────────────────────────────────
        'sqlalchemy',
        'sqlalchemy.dialects',
        'sqlalchemy.dialects.sqlite',
        'sqlalchemy.dialects.sqlite.pysqlite',
        'sqlalchemy.pool',
        'sqlalchemy.pool.impl',
        'sqlalchemy.orm',
        # ── Rate limiting ─────────────────────────────────────────────────────
        'slowapi',
        'limits',
        'limits.storage',
        'limits.storage.memory',
        'limits.strategies',
        'limits.util',
        # ── Multipart / uploads ───────────────────────────────────────────────
        'multipart',
        'python_multipart',
        # ── Données ───────────────────────────────────────────────────────────
        'pandas',
        'numpy',
        'openpyxl',
        'openpyxl.workbook',
        'openpyxl.styles',
        # ── Config ────────────────────────────────────────────────────────────
        'dotenv',
        'email',
        'email.mime',
        'email.mime.text',
        # ── Fenêtre de contrôle (stdlib) ───────────────────────────────────────
        'tkinter',
        'tkinter.ttk',
        'tkinter.messagebox',
        # ── Application modules ───────────────────────────────────────────────
        'api',
        'api.routers',
        'api.routers.projects',
        'api.routers.analysis',
        'api.deps',
        'database',
        'database.engine',
        'database.models',
        'processing',
        'processing.parser',
        'processing.builder',
        'processing.conflicts',
        'processing.recommender',
        'processing.sys_recommender',
        'processing.anomalies',
        'processing.add_site',
        'processing.neighbors_loader',
        'processing.system_conflicts_loader',
        'processing.kpi_ta_loader',
        'schemas',
        'schemas.project',
        'services',
        'services.analysis_service',
        'config',
        'main',
    ],
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[
        'tests',
        'pytest',
        '_pytest',
        'matplotlib',
        'PIL',
        'Pillow',
        'IPython',
        'jupyter',
        'notebook',
        'scipy',
        'sklearn',
    ],
    win_no_prefer_redirects=False,
    win_private_assemblies=False,
    cipher=block_cipher,
    noarchive=False,
)

pyz = PYZ(a.pure, a.zipped_data, cipher=block_cipher)

# Build "onefile" : un seul exécutable auto-suffisant dist/PCI_Analyser.exe.
# Au lancement, PyInstaller extrait le contenu dans un dossier temporaire
# (_MEIPASS) mais sys.executable reste le chemin réel de l'exe -- c'est sur ce
# chemin que config.py ancre le dossier data/ persistant (voir app_desktop.py).
exe = EXE(
    pyz,
    a.scripts,
    a.binaries,
    a.zipfiles,
    a.datas,
    [],
    exclude_binaries=False,
    name='PCI_Analyser',
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    console=False,
    icon='icon.ico',
    runtime_tmpdir=None,
)
