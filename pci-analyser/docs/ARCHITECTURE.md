# Architecture technique

## Stack

| Composant | Choix |
|---|---|
| Backend | FastAPI (Python) |
| ORM / DB | SQLAlchemy 2.0, SQLite par défaut (bascule PostgreSQL via `DATABASE_URL`) |
| Frontend | SPA JavaScript sans framework, carte Leaflet.js + tuiles OpenStreetMap |
| Sérialisation | `orjson` |
| Lecture Excel | `python-calamine` (moteur Rust) |
| Parallélisation I/O | `ThreadPoolExecutor` |
| Packaging | PyInstaller (version desktop) |

## Arborescence

```
pci-analyser/
├── main.py                  # point d'entrée FastAPI, middlewares, sécurité
├── config.py                 # constantes centralisées (plages PCI, couleurs, seuils...)
├── app_desktop.py             # lanceur desktop (PyInstaller)
├── api/routers/               # endpoints REST (couche HTTP fine)
│   ├── projects.py
│   └── analysis.py
├── database/
│   ├── models.py               # modèles SQLAlchemy (Project, ProjectFile, ManualSite, AnalysisCache)
│   └── engine.py
├── processing/                 # logique métier PURE — aucune dépendance au framework web
│   ├── parser.py                  # import CSV/Excel, extraction d'identifiants
│   ├── builder.py                 # construction du modèle site/secteur/cellule
│   ├── anomalies.py                # collision intra-site + conflit de modulo
│   ├── conflicts.py                # conflits inter-sites géographiques
│   ├── recommender.py              # recommandation pour un conflit inter-sites
│   ├── sys_recommender.py          # recommandation pour conflits système (cause racine, etc.)
│   ├── neighbors_loader.py         # chargement du voisinage cellule-à-cellule
│   ├── kpi_ta_loader.py             # parsing KPI Timing Advance
│   ├── system_conflicts_loader.py  # parsing conflits système Huawei
│   └── add_site.py                 # recommandation PCI pour un nouveau site simulé
├── services/
│   └── analysis_service.py     # orchestration complète du pipeline, état persisté par projet
└── static/                     # frontend (HTML/CSS/JS vanilla)
```

## Principe clé

`processing/` ne connaît ni FastAPI, ni la base de données, ni le cache — ce sont des fonctions pures qui prennent des données en entrée et renvoient des résultats. Toute la logique d'état (cache, fichiers, persistance) est dans `services/analysis_service.py`. Les routers (`api/routers/`) ne font que traduire des requêtes HTTP en appels à `AnalysisService`.

Cette séparation permet de :
- modifier un algorithme de détection sans toucher à l'API ni au stockage,
- changer la source des données (voir [EVOLUTIONS.md](EVOLUTIONS.md) — connexion API) sans toucher au reste du pipeline,
- tester `processing/` unitairement sans base de données ni serveur à mocker.

## Flux de données

![Schéma du pipeline fonctionnel](img/00-pipeline-fonctionnel.png)

1. **Import** (`processing/parser.py`, `neighbors_loader.py`, `kpi_ta_loader.py`, `system_conflicts_loader.py`) → normalise les fichiers sources en structures internes communes (DataFrame ou dict).
2. **Construction du modèle** (`processing/builder.py`) → regroupe en sites/secteurs/cellules, détecte les conflits intra-site au passage.
3. **Détection** (`processing/conflicts.py`, `services/analysis_service.py::get_neighbor_pci_conflicts`) → conflits inter-sites géographiques et cellule-à-cellule.
4. **Recommandation** (`processing/recommender.py`, `sys_recommender.py`, `add_site.py`) → candidats PCI, options de résolution.
5. **Orchestration et persistance** (`services/analysis_service.py`) → cache par projet, application incrémentale des changements.
6. **Exposition** (`api/routers/`) → routes REST consommées par le frontend.

Voir [MODULES.md](MODULES.md) pour le détail fonction par fonction.
