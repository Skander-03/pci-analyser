# PCI Analyser

Outil de détection et de résolution des conflits PCI (Physical Cell Identity) sur un réseau mobile 4G LTE / 5G NR. Développé pour l'équipe DRS d'Orange Tunisie.

![Vue générale de la carte](docs/img/01-carte-vue-generale.png)

## En bref

L'outil importe les exports du réseau mobile (base de sites, voisinage, conflits système, KPI), reconstruit la topologie complète (sites → secteurs → cellules), détecte automatiquement les conflits PCI (collision, confusion, conflit de modulo), et propose des recommandations de résolution — le tout sur une carte interactive.

## Fonctionnalités

- Import multi-format (CSV / Excel, 4G et 5G, détection automatique)
- Carte interactive avec cônes de secteur colorés par groupe de modulo
- Détection de conflits : intra-site, inter-sites géographique, cellule-à-cellule via voisinage, import des conflits système Huawei
- Moteur de recommandation : cause racine, changement de PCI ou suppression de voisinage avec analyse de faisabilité
- Simulation de nouveaux sites avec recommandation de PCI
- KPI Timing Advance, statistiques réseau
- Multi-projets, exports CSV/Excel, sauvegarde/restauration complète (`.pciproj`)
- Bilingue FR/EN

## Démarrage rapide

```bash
pip install -r requirements.txt
python main.py
```

Voir [docs/INSTALLATION.md](docs/INSTALLATION.md) pour la configuration complète (variables d'environnement, version desktop, build de l'exécutable).

## Documentation

**Pour les utilisateurs :**

| Fichier | Contenu |
|---|---|
| [docs/GUIDE_UTILISATEUR.md](docs/GUIDE_UTILISATEUR.md) | Guide pas à pas — installation, prise en main, résolution de conflits, gestion de projets |

**Pour les développeurs :**

| Fichier | Contenu |
|---|---|
| [docs/CONTEXTE.md](docs/CONTEXTE.md) | Contexte métier : le PCI, collision/confusion/modulo |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Stack technique, arborescence, principes d'architecture |
| [docs/MODULES.md](docs/MODULES.md) | Documentation détaillée — rôle de chaque module et de chaque fonction |
| [docs/INSTALLATION.md](docs/INSTALLATION.md) | Installation, variables d'environnement, build desktop |
| [docs/SECURITE.md](docs/SECURITE.md) | Mesures de sécurité implémentées |
| [docs/CAPTURES.md](docs/CAPTURES.md) | Liste des captures d'écran  (`docs/img/`) |
| [docs/EVOLUTIONS.md](docs/EVOLUTIONS.md) | Pistes d'évolution, notamment la connexion directe à l'API du système |

## Stack technique

FastAPI · SQLAlchemy (SQLite/PostgreSQL) · SPA JavaScript vanilla · Leaflet.js · PyInstaller

Détails dans [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Schéma du pipeline

![Schéma du pipeline fonctionnel](docs/img/00-pipeline-fonctionnel.png)

Des fichiers d'entrée (base 4G/5G, voisinage, KPI TA, conflits système) jusqu'aux exports, en passant par le rendu carte, la détection des conflits et le moteur de recommandation. Détail de chaque bloc dans [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#flux-de-données).
