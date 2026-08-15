# Documentation détaillée par module

Rôle de chaque module et de chaque fonction. Voir [ARCHITECTURE.md](ARCHITECTURE.md) pour la vue d'ensemble et le flux de données.

## `processing/parser.py` — import et normalisation

| Fonction | Rôle |
|---|---|
| `get_protocole(porteuse)` | Détermine le protocole (FDD/TDD/OTHER) à partir de la lettre de porteuse. |
| `_is_split(porteuse)` | Détecte si une porteuse est une variante "split" (suffixe `x`). |
| `extract_ids(cell_name)` | Découpe un nom de cellule en `(site_id, canonical_id, sector_num, porteuse, protocole, is_split)`. `canonical_id` = 2 premiers segments = identifiant du site physique. |
| `load_file(path)` | Point d'entrée générique : détecte CSV/Excel, détecte encodage/séparateur, route vers le bon traitement. |
| `_load_csv(path)` / `_load_excel(path)` | Lecture brute avec détection d'encodage (`utf-8`, `utf-8-sig`, `latin-1`, `cp1252`, `iso-8859-1`) et de séparateur (`;`/`,`) ; détecte si le fichier est au format NR et route en conséquence. |
| `_process_df(df, meta)` | Traitement du format 4G LTE : validation des colonnes obligatoires, normalisation de l'azimuth, extraction d'identifiants, détection des porteuses NR mélangées dans un fichier au format 4G. |
| `is_nr_format(df)` | Détecte si un DataFrame est au format d'export 5G natif (colonnes `gNodeB Name`/`NR Cell ID`/X/Y). |
| `_nr_canonical_id(gnodeb_name)` / `_nr_suffix_parts(cell_name)` | Équivalents NR de `extract_ids`. |
| `_process_nr_df(df, meta)` | Normalise un export NR natif vers la structure interne commune. |
| `load_nr_details(path)` | Charge le fichier détails NR (PCI réel, nom de cellule, fréquence SSB, duplex, bande) → index `(canonical_id, nr_cell_id) → détails` et `canonical_id → gNodeB ID`. |
| `load_csv(path)` | Alias rétrocompatible de `load_file`. |

## `processing/neighbors_loader.py` — voisinage

| Fonction | Rôle |
|---|---|
| `_canonical_id`, `_sector_from_cell_id`, `_read_csv_auto`, `_normalize_cols`, `_ssb_int` | Utilitaires de normalisation identiques en logique aux autres loaders. |
| `load_neighbors_data(neighbors_path, details_path)` | Croise le fichier détails et le fichier de voisinage via la clé universelle `(canonical_id, NR Cell ID)`. Retourne `(index, cell_details, cell_freq_index)` : l'index des voisins par site, le rayon/nombre de voisins par site, les infos fréquence par cellule (réutilisées pour enrichir les cartes PCI). |

## `processing/kpi_ta_loader.py`

| Fonction | Rôle |
|---|---|
| `load_kpi_ta(path)` | Parse un export Huawei CMO/U2020 (7 lignes d'en-tête). Calcule, par cellule, une tendance horaire sur 24h (moyenne/min/max) et les statistiques globales brutes. |

## `processing/system_conflicts_loader.py`

| Fonction | Rôle |
|---|---|
| `_canonical_id`, `_safe_int`, `_read_rows` | Utilitaires de parsing (le format a des lignes de continuation, donc pas de DataFrame direct). |
| `_append_if_valid(out, source, row)` | Ajoute un conflit si la cellule cible est renseignée. |
| `load_system_conflicts(path)` | Parse le fichier de conflits système Huawei (colonnes à positions fixes, définies dans `config.py`). Gère les lignes de continuation. Retourne les paires source↔conflit avec PCI source/conflictuel/recommandé par le système. |

## `processing/builder.py` — construction du modèle site/secteur/cellule

| Fonction | Rôle |
|---|---|
| `cone_polygon(lat, lon, azimuth_deg, opening_deg, radius_m, steps)` | Calcule le polygone du cône de couverture d'un secteur pour l'affichage carte. |
| `build_sites(df, details_map, gnodeb_id_map)` | Fonction centrale : enrichit les cellules NR depuis `details_map`, regroupe par site puis lance la détection intra-site et de modulo (`anomalies.py`) par génération, regroupe par secteur (statut, couleur, cône), attache les conflits de modulo avec libellés lisibles, calcule les indicateurs au niveau du site. |

## `processing/anomalies.py` — conflits intra-site

| Fonction | Rôle |
|---|---|
| `get_proto(sector_id)` | Extrait le protocole depuis l'identifiant du secteur. |
| `intra_collision_info(group_df)` | Détecte les **collisions** : secteurs du même site, même protocole, PCI en commun. |
| `_angular_dist`, `_sectors_overlap`, `_is_directly_adjacent` | Vérifient respectivement la distance angulaire, le chevauchement physique des cônes, et l'adjacence directe (aucun secteur intermédiaire). |
| `modulo_conflict_info(group_df, opening_deg)` | Détecte les **conflits de modulo** : chevauchement physique + adjacence directe + même bande de fréquence SSB (si connue). |

## `processing/conflicts.py` — conflits inter-sites géographiques

| Fonction | Rôle |
|---|---|
| `_haversine_matrix(lats, lons)` | Matrice N×N de distances, vectorisée NumPy. |
| `detect_conflicts(sites_data, radius_m)` | Indexe tous les secteurs par `(génération, protocole, PCI)`, calcule les distances entre secteurs partageant un PCI, ne garde que les paires de sites physiques différents à moins de `radius_m`. |

## `processing/recommender.py` — recommandation pour un conflit inter-sites

| Fonction | Rôle |
|---|---|
| `_haversine_batch(lat, lon, lats, lons)` | Distance vectorisée d'un point vers N points. |
| `_build_indexes(sites_data)` | Construit `pci_to_sites`, `site_sector_pcis`, `pci_by_mod` une seule fois. |
| `get_recommendations_for_conflict(cf, sites_data, radius_m)` | Calcule les recommandations pour un conflit, en excluant les PCI déjà utilisés par les autres secteurs des deux sites concernés. |
| `_recommend(...)` | Génère les candidats du même groupe de modulo (+ quelques PCI libres), triés par distance décroissante (le plus loin = le plus sûr). |

## `processing/sys_recommender.py` — moteur de recommandation pour conflits système (module le plus riche)

Distingue **collision** (`source_pci == conflict_pci`, une seule action) de **confusion** (plusieurs sites distincts portent le PCI conflictuel vu par une même source).

| Fonction | Rôle |
|---|---|
| `_haversine_m`, `_get_site` | Utilitaires. |
| `_intermediate_sites(...)` | Cherche les sites sur le corridor géographique entre deux sites (détour ≤ 30% par rapport au trajet direct) — sert à juger si un lien de voisinage a une raison d'exister. |
| `_pci_usage(sites_data)` | Index PCI → sites l'utilisant. |
| `_get_neighbor_pcis` / `_get_second_hop_pcis` | PCI utilisés par les voisins directs / voisins-des-voisins (2e niveau) — exclus des candidats pour éviter de recréer une confusion ailleurs. |
| `_recommend_pci(current_pci, site_lat, site_lon, sites_data, excluded_pcis, force_mod, pci_range)` | Cœur du calcul : candidats du même groupe de modulo (ou forcé), plage de la génération courante en priorité puis fallback sur l'autre plage, tri du plus loin au plus proche, raison textuelle par candidat. |
| `_recommend_pci_all_modulos(...)` | Appelle `_recommend_pci` pour les 3 groupes de modulo. |
| `_make_action(source_can, src_site, target_can, ..., is_confusion, n_total_sources, threshold_override_m)` | Construit une action complète : **option A** (supprimer le voisinage — distance, seuil, sites intermédiaires, faisabilité) + **option B** (changer le PCI — cible le site avec le moins de voisins, ou le porteur du PCI conflictuel en cas de confusion). |
| `_find_root_cause(conflict_pci, all_sys_conflicts, ...)` | Identifie le site apparaissant le plus souvent comme cible des conflits pour un PCI donné (cause racine, si ≥ 2 apparitions). |
| `get_group_recommendations(conflict_pci, ...)` | Recommandation **au niveau du groupe** pour une confusion : trie les sites porteurs du PCI par nombre d'apparitions, calcule candidats PCI et faisabilité de suppression pour chacun. Une seule option choisie résout tout le groupe. |
| `get_sys_recommendations(source_canonical, conflict_pci, ...)` | Point d'entrée principal pour un conflit vu depuis un site source : détecte collision/confusion, identifie la cause racine, construit la ou les actions de résolution. |

## `processing/add_site.py` — recommandation pour un nouveau site simulé

| Fonction | Rôle |
|---|---|
| `_haversine_m` / `_haversine_batch` | Distances scalaire/vectorisée. |
| `recommend_pci_for_sector(new_lat, new_lon, azimuth, generation, protocol, sites_data, radius_m, excluded_pcis, pci_min, pci_max)` | Top 2 PCI par groupe de modulo (6 au total) pour un secteur, triés par distance décroissante. |
| `recommend_pci_block(new_lat, new_lon, generation, num_sectors, sites_data, radius_m, excluded_pcis, pci_min, pci_max, protocol)` | Meilleurs blocs de N PCI consécutifs (couvrant naturellement les 3 modulos) pour un site multi-secteurs. |

## `services/analysis_service.py` — orchestration complète

Classe `AnalysisService`, instanciée par projet. **Zéro variable globale** : tout l'état (résultat, conflits système, voisinage, changements PCI, solutions appliquées, cache de solutions, KPI TA) est lu/écrit dans `AnalysisCache` (DB), avec un cache mémoire additionnel pour les conflits système (empreinte de fichiers, invalidation automatique si un fichier change).

### Fichiers et cache
`save_upload`, `delete_file`, `list_files`/`list_*_files`/`list_all_files`, `get_sys_conflicts` (cache 3 niveaux : mémoire → DB avec empreinte → lecture disque parallèle), `get_neighbors`, `get_radius`, `get_pci_changes`, `get_applied_solutions`, `get_solution_cache`.

### Pipeline principal
| Méthode | Rôle |
|---|---|
| `_build_dataframe` | Charge et fusionne tous les fichiers de base (LTE/NR) en parallèle ; doublon de cellule → le plus récent gagne. |
| `run_analysis(radius_m)` | Pipeline complet : parse, réapplique les changements PCI persistés, construit les sites, fusionne les sites manuels, sauvegarde en cache. |
| `run_conflicts(radius_m)` | Relance uniquement la détection inter-sites sur les sites déjà en cache. |
| `apply_pci(sector_id, new_pci, radius_m)` | Applique un changement de PCI **incrémentalement** : ne recalcule que les sites/secteurs réellement affectés. |
| `reset_working` | Annule tous les changements PCI et relance une analyse propre. |
| `get_recommendations(sector_a, sector_b, pci)` | Retrouve un conflit précis et appelle `recommender.py`. |

### Voisinage, KPI, conflits système
`upload_neighbors`, `get_neighbors_for_site`, `get_neighbor_pci_conflicts` (détection cellule-à-cellule collision/confusion à partir du voisinage déclaré), `upload_kpi_ta`, `upload_sys_conflicts`, `get_sys_conflict_recommendations`/`get_group_conflict_recommendations`/`get_pci_options` (ponts vers `sys_recommender.py`).

### Sites manuels et exports
`add_manual_site`/`list_manual_sites`/`delete_manual_site`, `recommend_pci_for_sector`/`recommend_pci_block` (ponts vers `add_site.py`), `export_conflicts_csv`, `export_new_sites_csv`/`export_new_sites_xlsx`, `export_project_zip`/`import_project_zip` (sauvegarde/restauration complète `.pciproj`).

## `api/routers/` — API REST

- **`projects.py`** : CRUD projets (`GET /current`, `GET /`, `POST /`, `POST /import`, `GET /{id}`).
- **`analysis.py`** : toutes les routes scopées à un projet (`/api/projects/{project_id}/...`) — fichiers, analyse, PCI, recommandations, voisinage, KPI TA, conflits système, sites manuels, exports. Validation stricte des uploads (extension, signature binaire réelle, taille bornée).

## Frontend (`static/js/`)

17 modules vanilla JS, un par domaine fonctionnel :

| Module | Rôle |
|---|---|
| `app-map.js` | Carte Leaflet, affichage sites/secteurs/cônes |
| `app-analysis.js` | Déclenchement et affichage du pipeline d'analyse |
| `app-conflicts.js` | Conflits inter-sites |
| `app-nb-conflicts.js` | Conflits PCI issus du voisinage déclaré |
| `app-sys-conflicts.js` | Conflits système Huawei |
| `app-add-site.js` | Simulation de nouveau site |
| `app-kpi-ta.js` | Visualisation KPI Timing Advance |
| `app-i18n.js` | Bilingue FR/EN |
| `app-state.js` | État global côté client |
| `app-security.js` / `app-auth.js` | Gestion du jeton local |
| `app-stats.js` | Tableaux de bord |
| `app-popup.js` | Fenêtres de détail |
| `app-project-charger.js` | Chargement/changement de projet |
| `app-sys-lines.js` | Tracé des liens de conflit système sur la carte |
| `app-neighbors.js` | Interface de gestion du voisinage |
| `app-misc.js` | Utilitaires divers |
