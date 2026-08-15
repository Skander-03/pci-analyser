# Installation et démarrage

## Développement

```bash
pip install -r requirements.txt
python main.py
```

### Variables d'environnement

Définies/consommées dans `config.py` :

| Variable | Défaut | Rôle |
|---|---|---|
| `HOST` | `127.0.0.1` | Adresse d'écoute (ne jamais mettre `0.0.0.0` sans raison assumée — voir [SECURITE.md](SECURITE.md)) |
| `PORT` | `5000` | Port d'écoute |
| `RELOAD` | `false` | Rechargement automatique (dev uniquement) |
| `WORKERS` | `1` | Ne pas augmenter avec SQLite (plusieurs process partagent mal le WAL et auraient chacun leur propre cache) |
| `DATABASE_URL` | SQLite local (`sqlite:///data/pci_analyser.db`) | `postgresql://...` pour bascule PostgreSQL |
| `PCI_LOCAL_TOKEN` | généré automatiquement | Jeton d'accès local (voir [SECURITE.md](SECURITE.md)) |
| `PCI_ENABLE_DOCS` | `false` | Active `/api/docs`, `/api/redoc`, `/api/openapi.json` — à ne pas activer en usage réel |
| `UPLOAD_MAX_MB` | `50` | Taille maximale d'un fichier uploadé |
| `ALLOWED_ORIGINS` | `http://localhost:5000,http://127.0.0.1:5000` | Origines CORS autorisées (fixé dynamiquement par `app_desktop.py` en mode desktop) |

## Version desktop

```bash
pip install -r requirements_desktop.txt
python app_desktop.py
```

`app_desktop.py` lance le serveur FastAPI en local sur un port libre choisi dynamiquement, avec une fenêtre de contrôle (ouvrir dans le navigateur, gérer les projets, quitter). Le navigateur ne s'ouvre que sur clic explicite.

### Build de l'exécutable

```powershell
./build.ps1
```

Utilise `pci_analyser.spec` (configuration PyInstaller). L'exécutable produit ne nécessite pas d'installation Python sur le poste cible.

## Premiers pas

1. Lancer l'application (dev ou desktop).
2. Créer un nouveau projet.
3. Uploader au minimum un fichier de base (4G ou 5G) — c'est le seul prérequis pour que l'analyse fonctionne (voir [ARCHITECTURE.md](ARCHITECTURE.md)).
4. Optionnel : uploader le fichier de voisinage, les conflits système, le KPI TA pour débloquer les fonctionnalités correspondantes.
5. Lancer l'analyse depuis l'interface.
