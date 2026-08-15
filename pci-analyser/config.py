import os, secrets, sys
from pathlib import Path
from dotenv import load_dotenv

load_dotenv()

# ═══════════════════════════════════════════════════════════════════════════════
# config.py — Configuration centralisée PCI Analyser (V4 desktop)
# Toutes les constantes modifiables du projet sont ici.
# ═══════════════════════════════════════════════════════════════════════════════


# ── 0. Persistance & Chemins ──────────────────────────────────────────────────

# En build PyInstaller (onedir), __file__ pointe vers le dossier temporaire
# _MEIPASS en mode onefile, ou vers le dossier d'install en mode onedir — dans
# les deux cas ce n'est pas forcément à côté de l'exe. On ancre donc data/ à
# côté de l'exécutable en mode frozen, et à côté de ce fichier en dev.
if getattr(sys, "frozen", False):
    _BASE_DIR = Path(sys.executable).parent
else:
    _BASE_DIR = Path(os.path.dirname(__file__))
_DATA_DIR = _BASE_DIR / "data"

# Base de données (SQLite par défaut ; passer DATABASE_URL=postgresql://... pour pg)
DATABASE_URL = os.environ.get("DATABASE_URL", f"sqlite:///{_DATA_DIR}/pci_analyser.db")
DB_PATH      = _DATA_DIR / "pci_analyser.db"   # rétro-compat (non utilisé dans FastAPI)

UPLOAD_DIR    = _DATA_DIR / "uploads"
UPLOAD_MAX_MB = int(os.environ.get("UPLOAD_MAX_MB", 50))

# ── 0b. CORS ──────────────────────────────────────────────────────────────────
# En desktop, app_desktop.py fixe ALLOWED_ORIGINS (port choisi dynamiquement)
# avant d'importer main:app. Les valeurs ci-dessous ne servent qu'en dev direct.

ALLOWED_ORIGINS: list[str] = os.environ.get(
    "ALLOWED_ORIGINS", "http://localhost:5000,http://127.0.0.1:5000"
).split(",")

# ── 0b-bis. Jeton d'accès local ────────────────────────────────────────────────
# L'API n'a aucune notion d'utilisateur (outil mono-poste) mais tourne sur un
# port loopback qui reste joignable par N'IMPORTE QUEL processus/utilisateur
# du même poste. Ce jeton, généré une fois et stocké à côté de la base, empêche
# un process tiers non autorisé d'appeler l'API : app_desktop.py le transmet au
# frontend via l'URL au lancement, le frontend l'attache ensuite à chaque appel.


def _load_local_token() -> str:
    env = os.environ.get("PCI_LOCAL_TOKEN")
    if env:
        return env
    _DATA_DIR.mkdir(parents=True, exist_ok=True)
    token_file = _DATA_DIR / ".local_token"
    if token_file.exists():
        tok = token_file.read_text(encoding="utf-8").strip()
        if tok:
            return tok
    tok = secrets.token_urlsafe(32)
    token_file.write_text(tok, encoding="utf-8")
    return tok


LOCAL_TOKEN = _load_local_token()

# Documentation interactive (/api/docs, /api/redoc, /api/openapi.json) : elle
# révèle toute la structure de l'API à quiconque peut atteindre le port local.
# Désactivée par défaut sur un outil qui manipule des données confidentielles ;
# à activer explicitement en dev via PCI_ENABLE_DOCS=true.
ENABLE_API_DOCS = os.environ.get("PCI_ENABLE_DOCS", "false").lower() == "true"

# ── 0c. Fichiers autorisés ────────────────────────────────────────────────────

ALLOWED_EXTENSIONS: set[str] = {".csv", ".xlsx", ".xls"}
ALLOWED_MIME_TYPES:  set[str] = {
    "text/csv", "text/plain",
    "application/vnd.ms-excel",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/octet-stream",  # certains navigateurs
}


# ── 1. Carte & Visualisation ──────────────────────────────────────────────────

ZOOM_START     = 0             # zoom initial de la carte Leaflet
ZOOM_THRESHOLD = 10             # zoom minimal pour afficher les cônes


# ── 2. Géométrie & Physique ───────────────────────────────────────────────────

EARTH_RADIUS_M   = 6_371_000    # rayon moyen de la Terre (mètres)
CONE_OPENING_DEG = 75           # ouverture angulaire du cône secteur (degrés)
CONE_RADIUS_M    = 200          # rayon du cône sur la carte (mètres)
CONE_STEPS       = 8            # nombre de segments du polygone cône
COORD_PRECISION  = 4            # décimales pour arrondir lat/lon


# ── 3. PCI — Plages & Contraintes ─────────────────────────────────────────────

PCI_MIN     = 0                 # PCI minimum (4G et 5G)
PCI_MAX_LTE = 503               # PCI maximum 4G LTE  (plage 0–503)
PCI_MAX_NR  = 1007              # PCI maximum 5G NR   (plage 0–1007)
PCI_MODULO  = 3                 # modulo PCI (groupes mod3 = {0, 1, 2})

PCI_MAX = {                     # dict génération → PCI max (utilisé add_site)
    "LTE": PCI_MAX_LTE,
    "NR":  PCI_MAX_NR,
}


# ── 4. Détection de Conflits ──────────────────────────────────────────────────

CONFLICT_RADIUS_M = 10_000      # rayon inter-sites par défaut (mètres)


# ── 5. Algorithmes de Recommandation ─────────────────────────────────────────

TOP_RECOMMENDATIONS = 5         # nombre de PCIs renvoyés par recommender
TOP_PER_MODULO      = 2         # PCIs renvoyés par groupe mod3 (outil add_site)
TOP_BLOCKS          = 5         # blocs de 3 secteurs proposés  (outil add_site)


# ── 6. Protocoles & Générations ───────────────────────────────────────────────

# Porteuses 4G LTE reconnues
FDD_PORTEUSES: set = {"f", "h", "l", "j"}   # FDD LTE
TDD_PORTEUSES: set = {"g", "k"}             # TDD LTE

# Porteuses 5G NR supplémentaires
NR_FDD_PORTEUSES: set = {"e", "a"}          # FDD NR
NR_TDD_PORTEUSES: set = {"c"}               # TDD NR

GENERATION_DEFAULT = "LTE"      # génération par défaut si non détectée


# ── 7. Parseur CSV / Excel ────────────────────────────────────────────────────

CSV_ENCODINGS = [               # ordre de tentative de décodage
    "utf-8", "utf-8-sig", "latin-1", "cp1252", "iso-8859-1",
]

# Colonnes obligatoires fichier 4G LTE
CSV_REQUIRED_COLS_LTE: set = {
    "CellName", "Cell_ID", "Longitude_Sector", "Latitude_Sector", "PCI",
}

# Colonnes obligatoires fichier 5G NR (base : coordonnées uniquement)
CSV_REQUIRED_COLS_NR: set = {
    "gNodeB Name", "NR Cell ID", "X", "Y",
}

# Colonnes obligatoires fichier détails NR (PCI, noms cellules, fréquences)
NR_DETAILS_REQUIRED_COLS: set = {
    "NE Name", "NR Cell ID", "Physical Cell ID", "Cell Name",
}


# ── 8. Voisinage NR ───────────────────────────────────────────────────────────

NEIGHBOR_CELL_RADIUS_M = 1_000  # rayon cellule par défaut si absent du fichier (m)

# Colonnes obligatoires fichier détails cellules NR
NB_REQUIRED_DETAILS: set = {
    "NE Name", "gNodeB ID", "NR Cell ID", "Cell Name",
}

# Colonnes obligatoires fichier voisins NR
NB_REQUIRED_NEIGHBORS: set = {
    "gNodeB Name", "NR Cell ID", "gNodeB ID", "Cell ID",
}


# ── 9. Conflits Système — Format Huawei NR ────────────────────────────────────
# Indices de colonnes dans le fichier de conflits système (base 0, après header)

SYSCF_COL_CONFLICT_CELL = 14    # nom de la cellule en conflit
SYSCF_COL_CONFLICT_NE   = 16    # nom NE (gNodeB) en conflit
SYSCF_COL_CONFLICT_PCI  = 10    # PCI conflictuel actuel
SYSCF_COL_RECOMMEND_PCI = 11    # PCI recommandé par le système
SYSCF_NULL_VALUE        = "not set"   # valeur représentant NULL dans le fichier


# ── 10. Couleurs ──────────────────────────────────────────────────────────────

# Marqueurs sites selon statut conflit
SITE_COLOR_OK       = "#4a5568"   # aucun conflit
SITE_COLOR_INTRA    = "#f85149"   # conflit intra-site uniquement
SITE_COLOR_CONFLICT = "#e67e22"   # conflit inter-sites uniquement
SITE_COLOR_BOTH     = "#f85149"   # conflits intra + inter simultanément

# Cônes colorés par groupe PCI mod3
CONE_COLORS = {
    0: "#3498db",   # mod3 = 0 → bleu
    1: "#2ecc71",   # mod3 = 1 → vert
    2: "#e67e22",   # mod3 = 2 → orange
}
CONE_COLOR_UNKNOWN = "#95a5a6"    # PCI inconnu → gris
