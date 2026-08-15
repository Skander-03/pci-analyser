# Évolutions futures

## Connexion directe à l'API du système (au lieu de l'import manuel de fichiers)

Aujourd'hui, l'utilisateur exporte manuellement les fichiers depuis MAE/Huawei OSS (CSV/Excel), puis les uploade dans l'outil. L'évolution naturelle est de connecter l'outil **directement à l'API du système** pour récupérer les données automatiquement, sans export/upload manuel.

### Comment l'implémenter sans casser l'architecture existante

L'architecture actuelle sépare déjà clairement la couche d'import (`processing/parser.py`, `neighbors_loader.py`, `system_conflicts_loader.py`) du reste du pipeline (`builder.py`, `conflicts.py`, `sys_recommender.py`...). Ces derniers ne connaissent que la structure de données en sortie des loaders (DataFrame pandas avec des colonnes précises, ou dict pour le voisinage) — **pas** le format du fichier source. Il suffit donc de créer un nouveau loader qui produit exactement la même structure de sortie, sans changer une seule ligne du reste du pipeline :

1. **Créer `processing/api_connector.py`** avec des fonctions miroir des loaders existants, par exemple `load_from_api(base_url, token) -> (df, meta)` qui appelle l'API du système, récupère les données (sites, voisinage, conflits) au format JSON, et les transforme en le même DataFrame que produit `load_file()` aujourd'hui (mêmes colonnes : `CellName`, `Cell_ID`, `PCI`, coordonnées, etc.).
2. **Authentification** : stocker les identifiants/jeton d'API de façon sécurisée (variable d'environnement ou fichier de config chiffré, jamais en dur dans le code), avec un renouvellement de jeton géré dans ce module.
3. **Déclenchement** : ajouter un endpoint (`POST /api/projects/{id}/sync-from-api`) dans `api/routers/analysis.py`, qui appelle `AnalysisService.run_analysis()` mais en passant par ce nouveau connecteur plutôt que par un fichier uploadé. On peut aussi ajouter une tâche planifiée (ex. `APScheduler`) pour une synchronisation automatique périodique.
4. **Mode hybride** : garder l'upload manuel comme option de secours (fichiers), et ajouter la synchronisation API comme option supplémentaire — configurable par projet, pas un remplacement forcé.
5. **Gestion des erreurs réseau/API** : timeouts, indisponibilité de l'API, données partielles — à traiter avec les mêmes messages d'erreur explicites que pour un fichier invalide aujourd'hui.

Le point important : parce que `processing/` est totalement découplé du format d'entrée, cette évolution est additive — elle ne touche ni `builder.py`, ni les modules de détection de conflits, ni les moteurs de recommandation.

## Autres pistes identifiées

- **Historisation des conflits** : conserver un historique dans le temps (courbes de tendance) plutôt qu'un instantané, pour visualiser l'évolution du nombre de conflits.
- **Alertes automatiques** : notifier l'équipe dès qu'un nouveau conflit apparaît (via la synchronisation API ci-dessus), sans attendre une analyse manuelle.
- **Extension au 2G/3G** : le modèle site/secteur/cellule et la logique de détection sont génériques ; l'extension demanderait principalement d'adapter `parser.py` aux formats d'export 2G/3G et d'ajuster les plages de PCI/PSC dans `config.py`.
- **Tests automatisés** : `processing/` étant pur et sans dépendance externe, c'est la partie la plus simple à couvrir par des tests unitaires (aucune base de données ni serveur à mocker).
