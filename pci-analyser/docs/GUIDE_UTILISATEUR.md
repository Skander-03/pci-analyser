# Guide utilisateur — PCI Analyser

Ce guide s'adresse à toute personne qui utilise l'outil au quotidien (ingénieur radio, planificateur), sans connaissance technique préalable en développement. Pour la documentation destinée aux développeurs, voir [ARCHITECTURE.md](ARCHITECTURE.md) et [MODULES.md](MODULES.md).

Les captures vont dans `docs/img2/` avec les noms indiqués ci-dessous — elles s'affichent automatiquement une fois placées.

---

## Sommaire

1. [Lancer l'application](#1-lancer-lapplication)
2. [Créer un projet](#2-créer-un-projet)
3. [Charger vos fichiers](#3-charger-vos-fichiers)
4. [Lancer l'analyse](#4-lancer-lanalyse)
5. [Lire la carte](#5-lire-la-carte)
6. [Consulter les conflits](#6-consulter-les-conflits)
7. [Résoudre un conflit](#7-résoudre-un-conflit)
8. [Ajouter un nouveau site (simulation)](#8-ajouter-un-nouveau-site-simulation)
9. [Statistiques et KPI Timing Advance](#9-statistiques-et-kpi-timing-advance)
10. [Gérer vos projets](#10-gérer-vos-projets)
11. [Exporter des rapports](#11-exporter-des-rapports)
12. [Questions fréquentes](#12-questions-fréquentes)

---

## 1. Lancer l'application

Double-cliquez sur l'exécutable de l'application. Une fenêtre de contrôle s'ouvre : elle vous permet d'ouvrir l'outil dans votre navigateur, de gérer vos projets, ou de quitter. L'outil ne s'ouvre dans le navigateur que si vous cliquez sur le bouton dédié — rien ne se lance automatiquement.

![Fenêtre de contrôle au lancement](img2/01-lancement-desktop.png)

> L'application tourne uniquement sur votre poste (aucune donnée n'est envoyée sur un serveur externe).

## 2. Créer un projet

Un projet regroupe tous les fichiers, résultats d'analyse et solutions d'une session de travail (par exemple, une zone géographique ou une campagne d'optimisation). Vous pouvez avoir plusieurs projets et passer de l'un à l'autre.

Cliquez sur **Nouveau projet**, donnez-lui un nom.

![Création d'un nouveau projet](img2/02-creer-projet.png)

## 3. Charger vos fichiers

Ouvrez le panneau de chargement des fichiers. Plusieurs types de fichiers peuvent être chargés :

| Type de fichier | Obligatoire ? | Ce qu'il apporte |
|---|---|---|
| Base 4G / Base 5G | **Oui, au moins un des deux** | La liste des sites, secteurs et cellules — le minimum pour que l'outil fonctionne |
| Détails 5G | Non | Enrichit les cellules 5G (PCI réel, fréquence, mode duplex) |
| Voisinage (Neighbors) | Non | Débloque la détection de conflits cellule-à-cellule et les recommandations de suppression de voisinage |
| Conflits système | Non | Débloque l'import et l'analyse des conflits déjà remontés par le système Huawei |
| KPI Timing Advance | Non | Débloque la visualisation de la tendance TA par cellule |

Chaque fichier obligatoire ou optionnel s'ajoute séparément, sans écraser les autres.

![Panneau de chargement des fichiers](img2/03-charger-fichiers.png)

Une fois chargés, vos fichiers apparaissent dans une liste avec leur nom, leur type et leur date d'ajout.

![Liste des fichiers chargés](img2/04-fichiers-charges.png)

## 4. Lancer l'analyse

Cliquez sur le bouton d'analyse. L'outil lit vos fichiers, reconstruit la topologie du réseau (sites → secteurs → cellules) et détecte automatiquement les premiers conflits.

![Bouton de lancement de l'analyse](img2/05-lancer-analyse.png)

## 5. Lire la carte

Une fois l'analyse terminée, la carte affiche tous les sites du réseau.

![Vue générale de la carte](img2/06-carte-vue-generale.png)

**Code couleur des sites :**
- **Gris** : aucun conflit
- **Rouge** : conflit intra-site (ou intra + inter-sites)
- **Orange** : conflit inter-sites uniquement

**Code couleur des cônes de secteur** : chaque cône est coloré selon le groupe de modulo du PCI (bleu / vert / orange), gris si le PCI est inconnu.

![Légende des couleurs](img2/07-legende-couleurs.png)

Cliquez sur un site pour afficher ses détails (secteurs, cellules, PCI, statut).

![Détail d'un site au clic](img2/08-popup-detail-site.png)

**Filtres disponibles** : génération (4G/5G), protocole (FDD/TDD), PCI recherché.

![Filtres sur la carte](img2/09-filtres-carte.png)

**Outil de mesure de distance** : cliquez deux points sur la carte pour mesurer la distance entre deux sites.

![Outil de mesure de distance](img2/10-outil-mesure-distance.png)

## 6. Consulter les conflits

Le panneau de conflits est organisé en plusieurs onglets :

### Optimisation PCI (conflits intra-site)

Conflits au sein d'un même site : collision entre secteurs (même PCI) ou conflit de modulo (secteurs proches partageant le même groupe de modulo 3).

![Panneau Optimisation PCI](img2/11-conflits-intra-site.png)

### Prévisionnel (conflits inter-sites)

Conflits détectés géographiquement par l'outil lui-même, entre sites différents situés à moins du rayon configuré (10 km par défaut).

![Panneau conflits Prévisionnel](img2/12-conflits-previsionnel.png)

### Reporté par sys (conflits système)

Conflits déjà remontés par le système Huawei (nécessite d'avoir chargé le fichier "Conflits système").

![Panneau conflits système](img2/13-conflits-systeme.png)

Chaque conflit système est classé **Collision** ou **Confusion** :

![Distinction collision / confusion](img2/14-collision-vs-confusion.png)

## 7. Résoudre un conflit

Cliquez sur un conflit pour afficher les recommandations de résolution. L'outil propose deux options, et **c'est toujours vous qui décidez** — rien n'est appliqué automatiquement.

### Option 1 : changer le PCI

L'outil propose une liste de PCI candidats, triés du plus sûr (le plus éloigné géographiquement) au moins sûr, avec la raison de chaque proposition.

![Recommandation de changement de PCI](img2/15-recommandation-changer-pci.png)

### Option 2 : supprimer le lien de voisinage

Si les deux sites ne sont pas réellement voisins, l'outil vérifie la distance et l'existence de sites intermédiaires, et vous indique si la suppression est réalisable.

![Recommandation de suppression de voisinage](img2/16-recommandation-supprimer-voisinage.png)

### Cause racine

Pour un conflit impliquant plusieurs sites (confusion), l'outil identifie le site le plus souvent à l'origine du problème.

![Affichage de la cause racine](img2/17-cause-racine.png)

Une fois votre choix fait, validez pour appliquer la solution — elle est enregistrée et reste visible si vous rechargez le projet plus tard.

![Confirmation d'application d'une solution](img2/18-appliquer-solution.png)

## 8. Ajouter un nouveau site (simulation)

Avant de déployer un site réel, vous pouvez le simuler pour anticiper les conflits.

Cliquez sur la carte à l'emplacement voulu (ou saisissez des coordonnées GPS), puis configurez ses secteurs (génération 4G/5G, protocole FDD/TDD).

![Ajout d'un nouveau site sur la carte](img2/19-ajouter-nouveau-site.png)

L'outil recommande des PCI adaptés, secteur par secteur ou par bloc de PCI consécutifs.

![Recommandation de PCI pour le nouveau site](img2/20-recommandation-nouveau-site.png)

## 9. Statistiques et KPI Timing Advance

Le tableau de bord donne une vue d'ensemble : nombre de sites, de cellules, de conflits, taux de déploiement 5G.

![Tableau de bord statistiques](img2/21-statistiques-dashboard.png)

Si un fichier KPI Timing Advance a été chargé, vous pouvez consulter la tendance de la distance UE-antenne sur 24h, par cellule.

![Graphique KPI Timing Advance](img2/22-kpi-timing-advance.png)

## 10. Gérer vos projets

Depuis le menu projet :
- **Sauvegarder** : enregistre l'état courant du projet
- **Nouveau projet** : en démarre un autre, indépendant
- **Ouvrir un projet…** : reprend un projet existant
- **Exporter (.pciproj)** : sauvegarde complète du projet (fichiers, analyse, solutions) dans un seul fichier, à partager ou archiver

![Menu de gestion des projets](img2/23-gestion-projets-sauvegarde.png)

Pour reprendre un projet exporté sur un autre poste, utilisez l'import de fichier `.pciproj`.

## 11. Exporter des rapports

Vous pouvez exporter :
- La liste des conflits inter-sites en CSV
- La liste des nouveaux sites simulés avec leurs recommandations, en CSV ou en Excel mis en forme

![Export de rapports](img2/24-export-rapports.png)

## 12. Questions fréquentes

**L'outil refuse mon fichier.** Vérifiez qu'il s'agit bien d'un CSV ou Excel non corrompu, avec les colonnes attendues pour son type (base 4G/5G, voisinage...). Un message d'erreur précise la colonne manquante le cas échéant.

**Rien ne se passe après "Analyser".** Vérifiez qu'au moins un fichier de base (4G ou 5G) a bien été chargé — c'est le seul fichier obligatoire.

**Je ne vois pas l'onglet "Reporté par sys".** Il n'apparaît qu'après avoir chargé un fichier de conflits système.

**Mes changements de PCI ont disparu.** Ils sont conservés tant que vous restez sur le même projet ; utilisez **Sauvegarder** régulièrement, et l'export `.pciproj` pour une sauvegarde durable.

**Comment revenir en arrière sur tous mes changements ?** Utilisez la fonction de réinitialisation, qui annule tous les changements de PCI appliqués et relance une analyse propre à partir des fichiers d'origine.
