# Captures d'écran

Place tes captures dans `docs/img/` avec exactement ces noms — le reste de la documentation les référencera à ces emplacements.

| Nom de fichier | Contenu attendu |
|---|---|
| `docs/img/00-pipeline-fonctionnel.png` | Schéma du pipeline fonctionnel (fichiers → traitements → GUI → exports) — utilisé dans le README et dans ARCHITECTURE.md |
| `docs/img/01-carte-vue-generale.png` | Carte principale, vue d'ensemble du réseau (utilisée en en-tête du README) |
| `docs/img/02-secteurs-cones-modulo.png` | Zoom sur des secteurs, cônes colorés par groupe de modulo |
| `docs/img/03-popup-site-detail.png` | Fenêtre de détail au clic sur un site |
| `docs/img/04-conflits-intra-site.png` | Panneau "Optimisation PCI" (conflits intra-site : collision + modulo) |
| `docs/img/05-conflits-inter-sites-previsionnel.png` | Panneau conflits inter-sites (onglet "Prévisionnel") |
| `docs/img/06-conflits-systeme-liste.png` | Liste des conflits remontés par le système Huawei (onglet "Reporté par sys") |
| `docs/img/07-conflits-systeme-collision-confusion.png` | Vue distinguant collision / confusion |
| `docs/img/08-recommandation-changement-pci.png` | Panneau de recommandation — option changer le PCI |
| `docs/img/09-recommandation-suppression-voisinage.png` | Panneau de recommandation — option supprimer le voisinage (avec sites intermédiaires) |
| `docs/img/10-cause-racine-groupe.png` | Vue de la cause racine / recommandation de groupe |
| `docs/img/11-ajout-nouveau-site.png` | Interface d'ajout d'un nouveau site sur la carte |
| `docs/img/12-recommandation-pci-nouveau-site.png` | Recommandation de PCI (par secteur ou par bloc) pour le nouveau site |
| `docs/img/13-kpi-timing-advance.png` | Vue KPI Timing Advance (tendance 24h) |
| `docs/img/14-statistiques-dashboard.png` | Tableau de bord / statistiques réseau |
| `docs/img/15-gestion-projets.png` | Menu de gestion des projets (créer/ouvrir/importer) |
| `docs/img/16-import-fichiers.png` | Interface d'upload des fichiers (base, voisinage, KPI, conflits système) |
| `docs/img/17-export-rapport.png` | Export (CSV conflits, Excel nouveaux sites, ou `.pciproj`) |

Une fois les images en place, ajoute les balises `![description](img/nom-fichier.png)` (chemin relatif depuis `docs/`) aux endroits pertinents de [CONTEXTE.md](CONTEXTE.md) et [MODULES.md](MODULES.md). L'image `01-carte-vue-generale.png` est déjà référencée dans le `README.md` racine.
