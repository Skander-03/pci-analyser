// ═══ app-i18n.js — Internationalisation FR / EN ═══ v2

const TRANSLATIONS = {
  fr: {
    // ── Top bar ──────────────────────────────────────────────────────────────
    'files':           'Fichiers',
    'measure':         'Mesurer',
    'clear':           'Effacer',
    'conflicts':       'Conflits',
    'optim':           'Optimisation',
    'sites':           'Sites',
    'add-sites':       '+ Sites',
    'neighborhood':    'Voisinage',
    'statistics':      'Statistiques',

    // ── Project menu ─────────────────────────────────────────────────────────
    'proj.save':       'Sauvegarder',
    'proj.open':       'Ouvrir un projet…',
    'proj.new':        'Nouveau projet',
    'proj.export':     'Exporter (.pciproj)',

    // ── Conflict sidebar ──────────────────────────────────────────────────────
    'cf.inter':        'Conflits PCI',
    'cf.intra':        'Optimisation PCI',
    'cf.preventive':   'Prévisionnel',
    'cf.system':       'Reporté par sys',
    'cf.list':         'Liste',
    'cf.analysis':     'Analyse PCI',
    'cf.all':          'Tous',
    'cf.collision':    'Collision',
    'cf.confusion':    'Confusion',
    'cf.optim-pci':    'Optimisation PCI',
    'cf.optim-modulo': 'Optimisation modulo',

    // ── Right panel ───────────────────────────────────────────────────────────
    'rp.sites':        'Sites',
    'rp.new-sites':    '+ Sites',
    'rp.neighborhood': 'Voisinage',
    'rp.clear-all':    'Effacer tout',
    'rp.add':          '+ Ajouter',
    'rp.show':         'Afficher',
    'nb.lines':        'Lignes',
    'nb.common-pci':   'PCI communs',

    // ── Status bar chips ──────────────────────────────────────────────────────
    'sb.conflicts':    'Conflits sys.',
    'sb.intra':        'Intra',
    'sb.radius':       'Rayon',

    // ── Search placeholders ───────────────────────────────────────────────────
    'ph.search-site':   'Rechercher un site…',
    'ph.site-name':     'Nom du site…',
    'ph.filter-site':   'Filtrer par nom du site…',
    'ph.filter-sys':    'Filtrer par site ou PCI…',
    'ph.filter-pci':    'Filtrer par PCI ou nom du site…',
    'ph.proj-name':     'Nom du projet…',

    // ── Legend ────────────────────────────────────────────────────────────────
    'legend.title':       'Légende',
    'legend.incoherent':  'PCI incohérents',
    'legend.site-ok':     'Site OK',
    'legend.sys-cf':      'Conflit système',
    'legend.prev-cf':     'Conflit prévisionnel',

    // ── Empty state ───────────────────────────────────────────────────────────
    'es.sub':    'Analyse des anomalies PCI — réseaux 4G LTE et 5G NR',
    'es.new':    'Nouveau projet',
    'es.open':   'Ouvrir un projet',
    'es.hint':   'Formats supportés : CSV · Excel (.xlsx) · Projet (.pciproj)',

    // ── Charger modal ─────────────────────────────────────────────────────────
    'cm.title':         'Charger les données',
    'cm.add-4g':        '+ Ajouter fichier base 4G',
    'cm.add-kpi-ta':    '+ KPI Timing Advance',
    'cm.add-nr':        '+ Ajouter fichier base 5G',
    'cm.add-details':   '+ Ajouter Détails NR',
    'cm.add-voisins':   '+ Ajouter Voisins NR',
    'cm.add-syscf':     '+ Conflits système',
    'cm.optional':      'optionnel',
    'cm.required':      'obligatoire',
    'cm.cancel':        'Annuler',
    'cm.load':          'Charger',

    // ── Add-site modal ────────────────────────────────────────────────────────
    'as.title-new':     'Nouveau site',
    'as.title-edit':    'Modifier le site',
    'as.name-label':    'Nom du site',
    'as.coord-hint':    'Cliquez sur la carte pour placer le site, ou saisissez les coordonnées ci-dessus.',
    'as.sect':          'Sect.',
    'as.cancel':        'Annuler',
    'as.add':           'Ajouter',
    'as.edit':          'Modifier',
    'as.show':          'Afficher',
    'as.hide':          'Masquer',
    'as.cones':         'Cônes',
    'as.radius':        'Rayon (km)',
    'as.ta-val':        'Valeur TA',
    'as.ta-avg':        'TA moy',
    'as.ta-min':        'TA min',
    'as.ta-max':        'TA max',
    'as.neighbors':     'Propagation voisins 4G',
    'as.no-sites':      'Aucun site ajouté.',
    'as.no-sites-hint': 'Cliquez sur <strong>+ Ajouter un site</strong><br>puis placez-le sur la carte.',
    'as.edit-btn':      'Modifier',
    'as.delete-btn':    'Supprimer',
    'as.place-new':     'Cliquez sur la carte pour placer le nouveau site…',
    'as.move-point':    'Cliquez sur la carte pour repositionner le site…',
    'as.name-required': 'Nom requis',
    'as.name-exists':   '"{name}" existe déjà',
    'as.no-pci':        'Aucun PCI',

    // ── Popup ─────────────────────────────────────────────────────────────────
    'popup.cells':          'Cellules du site',
    'popup.badge-intra':    'Collision intra',
    'popup.badge-warn-pci': 'PCI incohérents',
    'popup.badge-modulo':   'Modulo',
    'popup.badge-nb-cf':    'Pot. conf PCI',
    'popup.badge-sys-cf':   'Conf PCI',
    'popup.tip-nb-cf':      'Conflit PCI détecté dans les voisins déclarés',
    'popup.tip-sys-cf':     'Conflit remonté par le fichier système',
    'popup.hdr-cellname':   'CellName',
    'popup.hdr-cellid':     'Cell ID',
    'popup.hdr-pci':        'PCI',
    'popup.hdr-mode':       'Mode',
    'popup.hdr-mod3':       'mod3',
    'popup.hdr-ta':         'TA moy',
    'popup.hdr-nr-cell':    'Nom cellule',
    'popup.hdr-ssb':        'SSB Freq',
    'popup.gen-filtered':   'Masqué par le filtre de génération',
    'popup.btn-intra-pci':  'Intra PCI',
    'popup.btn-intra-mod':  'Intra Modulo',
    'popup.btn-voisinage':  'Voisinage',
    'popup.btn-prev-cf':    'Conflits prév.',
    'popup.btn-sys-cf':     'Conflits sys.',
    'popup.btn-opti-pci':   'Opti PCI',
    'popup.btn-opti-mod':   'Opti Modulo',
    'popup.sectors':        '{n} secteur(s)',

    // ── Projects modal ────────────────────────────────────────────────────────
    'projects.title':   'Ouvrir un projet',
    'projects.import':  'Importer depuis l\'appareil…',
    'projects.save':    'Sauvegarder l\'état actuel',

    // ── Replace confirm modal ─────────────────────────────────────────────────
    'rc.title':    'Données non sauvegardées',
    'rc.body':     'Les données du projet actuel vont être remplacées. Voulez-vous sauvegarder avant de continuer ?',
    'rc.cancel':   'Annuler',
    'rc.proceed':  'Procéder sans sauvegarder',
    'rc.save':     'Sauvegarder',

    // ── Stats modal ───────────────────────────────────────────────────────────
    'stats.title':        'Tableau de bord réseau',
    'stats.tab-all':      'Tous',
    'stats.total-sites':  'Sites total',
    'stats.sectors-4g':   'Secteurs 4G',
    'stats.sectors-5g':   'Secteurs 5G',
    'stats.sites-5g':     'Sites avec 5G',
    'stats.chart-title':  'Distribution des PCI',
    'stats.zone-lte':     '◄ 4G LTE',
    'stats.zone-nr':      '5G NR ►',
    'stats.no-data':      'Chargez des données PCI avant d\'ouvrir les statistiques.',

    // ── Loading logs (charger modal) ──────────────────────────────────────────
    'log.create-project':   'Création du projet "{name}"…',
    'log.project-created':  'Projet "{name}" créé',
    'log.upload':           'Upload {label} — {n} fichier{s}',
    'log.upload-done':      '{label} chargé',
    'log.upload-details':   'Upload détails 5G NR — {name}',
    'log.details-done':     'Détails 5G NR chargés',
    'log.upload-neighbors': 'Upload voisinage NR — {n} fichier{s}',
    'log.neighbors-done':   'Voisinage chargé — {n} sites',
    'log.upload-kpi':       'Traitement KPI TA — {name}',
    'log.kpi-done':         'KPI TA traité — {n} cellules',
    'log.upload-syscf':     'Upload conflits système — {name}',
    'log.syscf-done':       'Conflits système chargés — {n} entrées',
    'log.analyze':          'Analyse du réseau…',
    'log.analyze-spinner':  'Chargement des cellules…',
    'log.analyze-done':     'Réseau analysé — {n} cellules',
    'log.detect':           'Détection des conflits inter-sites…',
    'log.detect-done':      'Conflits détectés — {n} conflit{s}',
    'log.no-project':       'Aucun projet actif.',
    'log.err-create':       'Erreur création projet',
    'log.err-net':          'Erreur réseau : {msg}',
    'log.err-invalid':      'Réponse invalide',
    'log.err-net-short':    'Erreur réseau',

    // ── Export ────────────────────────────────────────────────────────────────
    'exp.no-data':       'Chargez des données avant d\'exporter un projet.',
    'exp.in-progress':   'Export en cours…',
    'exp.done':          'Projet exporté',
    'exp.error':         'Erreur export',
    'exp.error-msg':     'Erreur export : {msg}',
    'exp.no-conflicts':  'Importez un fichier de conflits avant d\'exporter.',
    'exp.no-excel':      'Librairie Excel non chargée — vérifiez la connexion.',
    'exp.generating':    'Génération du rapport Excel…',
    'exp.done-excel':    'Rapport Excel exporté',

    // ── New project / import ──────────────────────────────────────────────────
    'prj.new-prompt':    'Nom du nouveau projet :',
    'prj.import-prog':   'Import du projet en cours…',
    'prj.import-err':    'Erreur import.',
    'prj.imported':      'Projet "{name}" importé.',
    'prj.file-loaded':   'chargé',
    'prj.file-remove':   'Retirer',
    'prj.kpi-ta-cells':  'KPI TA — {n} cellules chargées',
    'prj.syscf-entries': 'Conflits chargés — {n} entrées',
    'prj.no-base':       'Ajoutez au moins un fichier de base.',
    'prj.nr-required':   'Le fichier Détails 5G NR est obligatoire.',
    'prj.neighbors-ok':  'Voisinage NR chargé : {n} sites',
    'prj.reanalyze-btn': 'Re-analyser les conflits',
    'prj.default-title': 'Nouveau projet',

    // ── Auth / project overlay ────────────────────────────────────────────────
    'auth.loading':         'Chargement…',
    'auth.loading-project': 'Chargement du projet…',
    'auth.overlay-title':   'Chargement du projet',
    'auth.step-network':    'Chargement des données réseau…',
    'auth.net-done':        'Réseau chargé — {n} cellules',
    'auth.step-syscf':      'Conflits système…',
    'auth.syscf-done':      'Conflits système — {n} entrées',
    'auth.syscf-count':     '{n} conflits',
    'auth.step-nb':         'Voisinage NR…',
    'auth.nb-done':         'Voisinage NR — {n} sites',
    'auth.step-kpi':        'KPI Timing Advance…',
    'auth.kpi-done':        'KPI TA restauré',
    'auth.step-new-sites':  'Sites manuels…',
    'auth.new-sites-done':  '{n} site{s} manuel{s} restauré{s}',
    'auth.step-finalize':   'Finalisation…',
    'auth.loaded':          'Projet chargé',
    'auth.no-active':       'Aucun projet actif à sauvegarder.',
    'auth.save-prompt':     'Nom du projet :',
    'auth.save-err':        'Erreur de sauvegarde.',
    'auth.saved':           'Projet "{name}" sauvegardé.',
    'auth.net-err-short':   'Erreur réseau.',
    'auth.proj-load-btn':   'Charger',
    'auth.proj-empty':      'Aucun projet sauvegardé.',
    'auth.proj-load-fail':  'Impossible de charger.',
    'auth.proj-net-err':    'Erreur de chargement.',
    'auth.proj-name-req':   'Donnez un nom au projet.',
    'auth.confirm-delete':  'Supprimer ce projet définitivement ?',
    'auth.delete-err':      'Erreur de suppression.',

    // ── Intra / optim ─────────────────────────────────────────────────────────
    'intra.no-pci':       'Aucune collision PCI intra-site détectée.',
    'intra.no-modulo':    'Aucun conflit de modulo détecté.',
    'intra.chip-col':     'Collision',
    'intra.chip-inc':     'Incohérent',
    'intra.reanalyze-err':'Erreur lors de la ré-analyse.',

    // ── Neighbor PCI conflicts panel ──────────────────────────────────────────
    'nbcf.loading':       'Analyse en cours…',
    'nbcf.no-nb':         'Aucun fichier de voisinage chargé.',
    'nbcf.no-nb-hint':    'Chargez les fichiers via <strong>Charger</strong>.',
    'nbcf.no-analysis':   'Aucune analyse PCI disponible.',
    'nbcf.no-an-hint':    "Chargez des fichiers et lancez l'analyse.",
    'nbcf.error':         'Erreur : {msg}',
    'nbcf.empty':         'Aucun conflit PCI dans les voisins.',
    'nbcf.tab-all':       'Tous',
    'nbcf.tab-collision': 'Collision',
    'nbcf.tab-confusion': 'Confusion',

    // ── Neighbors sidebar ─────────────────────────────────────────────────────
    'nb.no-file':         "Chargez d'abord les fichiers de voisinage via le bouton Charger.",
    'nb.loading':         'Chargement...',
    'nb.net-err':         'Erreur réseau',
    'nb.no-neighbors':    'Aucun voisin trouvé pour ce site.',
    'nb.no-filter':       'Aucun voisin trouvé pour ce filtre.',
    'nb.count':           '{n} site(s) voisin(s)',
    'nb.count-filtered':  '{n} site(s) · S{s}',
    'nb.no-search':       'Aucun site trouvé.',
    'nb.in-analysis':     "Site présent dans l'analyse",
    'nb.not-loaded':      'Site non chargé',
    'nb.reco':            'Reco',

    // ── Measure tool / sites panel ────────────────────────────────────────────
    'meas.click-first':   'Cliquez pour poser le premier point…',
    'meas.click-start':   'Cliquez pour poser le point de départ…',
    'meas.click-end':     "Cliquez sur le point d'arrivée…",
    'meas.distance':      'Distance : {dist} — Cliquez pour une nouvelle mesure indépendante',
    'sp.pci-hint':        'Entrez un numéro de PCI',
    'sp.pci-invalid':     'PCI invalide',
    'sp.no-data':         'Aucune donnée chargée',
    'sp.no-site-pci':     'Aucun site avec PCI {pci}',
    'sp.site-hint':       "Tapez un nom de site pour l'ajouter",

    // ── Analysis status ───────────────────────────────────────────────────────
    'a.applying':      'Application PCI {pci}…',
    'a.applied':       'PCI {pci} appliqué sur {sector}',
    'a.resetting':     'Réinitialisation…',
    'a.reset-done':    'Working set réinitialisé',
    'a.net-err':       'Erreur réseau : {msg}',
    'a.cf-no-analysis':'conflits : non analysés',

    // ── KPI TA panel ──────────────────────────────────────────────────────────
    'ta.no-data':      'Aucune donnée TA pour ce secteur',
    'ta.panel-title':  'TA KPI trend — {site} · {sector}',
    'ta.trend-label':  'Tendance 24h (moyenne par heure)',
    'ta.tip-avg':      'Couverture moy (trend)',
    'ta.tip-min':      'Couverture min (trend)',
    'ta.tip-max':      'Couverture max (trend)',
    'ta.btn-avg':      'moy',
    'ta.btn-min':      'min',
    'ta.btn-max':      'max',

    // ── Sys-conflicts analysis panel ──────────────────────────────────────────
    'sa.loading':        'Calcul en cours…',
    'sa.no-candidates':  'Aucun candidat disponible dans ce modulo',
    'sa.no-pci':         'Aucun PCI disponible dans ce modulo',
    'sa.no-file':        "Importez un fichier de conflits pour voir l'analyse.",
    'sa.no-filter':      'Aucun résultat pour ce filtre.',
    'sa.tab-resume':     'Résumé',
    'sa.tab-solution':   'Solution',
    'sa.applied':        '&#10003;&nbsp;Appliqué',
    'sa.mark-applied':   'Marquer appliqué',
    'sa.off-map':        'hors carte',
    'sa.tag-collision':  'COLLISION',
    'sa.tag-primary':    'PRINCIPALE',
    'sa.tag-secondary':  'SECONDAIRE',
    'sa.sectors-lbl':    'Secteurs : ',
    'sa.bilan-title':    'Bilan général — zone',
    'sa.sites-with-pci': 'Sites avec PCI {pci} ({n})',
    'sa.direct-col':     'Collisions directes',
    'sa.sources-title':  'Sites sources affectés ({n})',
    'sa.candidates':     'Candidats ',
    'sa.no-reco':        'Aucune recommandation calculable.',
    'sa.rc-badge':       'Cause&nbsp;racine',
    'sa.opt-pci-change': 'Changer PCI de',
    'sa.opt-remove':     'Supprimer voisinage de',
    'sa.infeasible-sfx': '— non réalisable',
    'sa.opt-a-remove':   'Option A — Supprimer voisinage',
    'sa.opt-b-pci':      'Option B — Changer PCI de',
    'sa.choose-opt':     "Choisir l'une des 2 options :",
    'sa.resolves':       '&#10003; résout <strong>{n} conflits</strong> ({src} sites sources + collision directe)',
    'sa.rc-info-prefix': 'Cause racine identifiée&nbsp;:',
    'sa.rc-appears':     'apparaît dans',
    'sa.rc-suffix':      'conflits) — changer ce site résoudrait tout le groupe.',
    'sa.distance':       'Distance&nbsp;: <strong>{d}&nbsp;km</strong>',
    'sa.intermediate':   '{n}&nbsp;site{s} intermédiaire{s}',
    'sa.voisins-btn':    'voisins&nbsp;:',
    'sa.col-direct-hdr': 'Collision directe',
    'sa.sys-empty':      'Aucun conflit correspondant.',
    'sa.sys-no-file':    'Importez un fichier de conflits.',
    'sa.n-src-1':        'site source affecté',
    'sa.n-src-n':        'sites sources affectés',
  },

  en: {
    // ── Top bar ──────────────────────────────────────────────────────────────
    'files':           'Files',
    'measure':         'Measure',
    'clear':           'Clear',
    'conflicts':       'Conflicts',
    'optim':           'Optimization',
    'sites':           'Sites',
    'add-sites':       '+ Sites',
    'neighborhood':    'Neighborhood',
    'statistics':      'Statistics',

    // ── Project menu ─────────────────────────────────────────────────────────
    'proj.save':       'Save',
    'proj.open':       'Open project…',
    'proj.new':        'New project',
    'proj.export':     'Export (.pciproj)',

    // ── Conflict sidebar ──────────────────────────────────────────────────────
    'cf.inter':        'PCI Conflicts',
    'cf.intra':        'PCI Optimization',
    'cf.preventive':   'Preventive',
    'cf.system':       'System reported',
    'cf.list':         'List',
    'cf.analysis':     'PCI Analysis',
    'cf.all':          'All',
    'cf.collision':    'Collision',
    'cf.confusion':    'Confusion',
    'cf.optim-pci':    'PCI Optimization',
    'cf.optim-modulo': 'Modulo Optimization',

    // ── Right panel ───────────────────────────────────────────────────────────
    'rp.sites':        'Sites',
    'rp.new-sites':    '+ Sites',
    'rp.neighborhood': 'Neighborhood',
    'rp.clear-all':    'Clear all',
    'rp.add':          '+ Add',
    'rp.show':         'Show',
    'nb.lines':        'Lines',
    'nb.common-pci':   'Common PCI',

    // ── Status bar chips ──────────────────────────────────────────────────────
    'sb.conflicts':    'Sys. conflicts',
    'sb.intra':        'Intra',
    'sb.radius':       'Radius',

    // ── Search placeholders ───────────────────────────────────────────────────
    'ph.search-site':   'Search a site…',
    'ph.site-name':     'Site name…',
    'ph.filter-site':   'Filter by site name…',
    'ph.filter-sys':    'Filter by site or PCI…',
    'ph.filter-pci':    'Filter by PCI or site name…',
    'ph.proj-name':     'Project name…',

    // ── Legend ────────────────────────────────────────────────────────────────
    'legend.title':       'Legend',
    'legend.incoherent':  'Inconsistent PCI',
    'legend.site-ok':     'Site OK',
    'legend.sys-cf':      'System conflict',
    'legend.prev-cf':     'Preventive conflict',

    // ── Empty state ───────────────────────────────────────────────────────────
    'es.sub':    'PCI anomaly analysis — 4G LTE and 5G NR networks',
    'es.new':    'New project',
    'es.open':   'Open project',
    'es.hint':   'Supported formats: CSV · Excel (.xlsx) · Project (.pciproj)',

    // ── Charger modal ─────────────────────────────────────────────────────────
    'cm.title':         'Load data',
    'cm.add-4g':        '+ Add 4G base file',
    'cm.add-kpi-ta':    '+ KPI Timing Advance',
    'cm.add-nr':        '+ Add 5G base file',
    'cm.add-details':   '+ Add NR Details',
    'cm.add-voisins':   '+ Add NR Neighbors',
    'cm.add-syscf':     '+ System conflicts',
    'cm.optional':      'optional',
    'cm.required':      'required',
    'cm.cancel':        'Cancel',
    'cm.load':          'Load',

    // ── Add-site modal ────────────────────────────────────────────────────────
    'as.title-new':     'New site',
    'as.title-edit':    'Edit site',
    'as.name-label':    'Site name',
    'as.coord-hint':    'Click on the map to place the site, or enter the coordinates above.',
    'as.sect':          'Sect.',
    'as.cancel':        'Cancel',
    'as.add':           'Add',
    'as.edit':          'Edit',
    'as.show':          'Show',
    'as.hide':          'Hide',
    'as.cones':         'Cones',
    'as.radius':        'Radius (km)',
    'as.ta-val':        'TA Value',
    'as.ta-avg':        'Avg TA',
    'as.ta-min':        'Min TA',
    'as.ta-max':        'Max TA',
    'as.neighbors':     '4G neighbor propagation',
    'as.no-sites':      'No site added.',
    'as.no-sites-hint': 'Click <strong>+ Add a site</strong><br>then place it on the map.',
    'as.edit-btn':      'Edit',
    'as.delete-btn':    'Delete',
    'as.place-new':     'Click on the map to place the new site…',
    'as.move-point':    'Click on the map to reposition the site…',
    'as.name-required': 'Name required',
    'as.name-exists':   '"{name}" already exists',
    'as.no-pci':        'No PCI',

    // ── Popup ─────────────────────────────────────────────────────────────────
    'popup.cells':          'Site cells',
    'popup.badge-intra':    'Intra collision',
    'popup.badge-warn-pci': 'Inconsistent PCI',
    'popup.badge-modulo':   'Modulo',
    'popup.badge-nb-cf':    'Pot. PCI conflict',
    'popup.badge-sys-cf':   'PCI Conflict',
    'popup.tip-nb-cf':      'PCI conflict detected in declared neighbors',
    'popup.tip-sys-cf':     'Conflict reported by system file',
    'popup.hdr-cellname':   'CellName',
    'popup.hdr-cellid':     'Cell ID',
    'popup.hdr-pci':        'PCI',
    'popup.hdr-mode':       'Mode',
    'popup.hdr-mod3':       'mod3',
    'popup.hdr-ta':         'Avg TA',
    'popup.hdr-nr-cell':    'Cell name',
    'popup.hdr-ssb':        'SSB Freq',
    'popup.gen-filtered':   'Hidden by generation filter',
    'popup.btn-intra-pci':  'Intra PCI',
    'popup.btn-intra-mod':  'Intra Modulo',
    'popup.btn-voisinage':  'Neighborhood',
    'popup.btn-prev-cf':    'Prev. conflicts',
    'popup.btn-sys-cf':     'Sys. conflicts',
    'popup.btn-opti-pci':   'PCI Optim',
    'popup.btn-opti-mod':   'Modulo Optim',
    'popup.sectors':        '{n} sector(s)',

    // ── Projects modal ────────────────────────────────────────────────────────
    'projects.title':   'Open a project',
    'projects.import':  'Import from device…',
    'projects.save':    'Save current state',

    // ── Replace confirm modal ─────────────────────────────────────────────────
    'rc.title':    'Unsaved data',
    'rc.body':     'Current project data will be replaced. Do you want to save before continuing?',
    'rc.cancel':   'Cancel',
    'rc.proceed':  'Proceed without saving',
    'rc.save':     'Save',

    // ── Stats modal ───────────────────────────────────────────────────────────
    'stats.title':        'Network dashboard',
    'stats.tab-all':      'All',
    'stats.total-sites':  'Total sites',
    'stats.sectors-4g':   '4G Sectors',
    'stats.sectors-5g':   '5G Sectors',
    'stats.sites-5g':     'Sites with 5G',
    'stats.chart-title':  'PCI Distribution',
    'stats.zone-lte':     '◄ 4G LTE',
    'stats.zone-nr':      '5G NR ►',
    'stats.no-data':      'Load PCI data before opening statistics.',

    // ── Loading logs (charger modal) ──────────────────────────────────────────
    'log.create-project':   'Creating project "{name}"…',
    'log.project-created':  'Project "{name}" created',
    'log.upload':           'Upload {label} — {n} file{s}',
    'log.upload-done':      '{label} loaded',
    'log.upload-details':   'Upload NR 5G details — {name}',
    'log.details-done':     'NR 5G details loaded',
    'log.upload-neighbors': 'Upload NR neighbors — {n} file{s}',
    'log.neighbors-done':   'Neighbors loaded — {n} sites',
    'log.upload-kpi':       'Processing KPI TA — {name}',
    'log.kpi-done':         'KPI TA processed — {n} cells',
    'log.upload-syscf':     'Upload system conflicts — {name}',
    'log.syscf-done':       'System conflicts loaded — {n} entries',
    'log.analyze':          'Analyzing network…',
    'log.analyze-spinner':  'Loading cells…',
    'log.analyze-done':     'Network analyzed — {n} cells',
    'log.detect':           'Detecting inter-site conflicts…',
    'log.detect-done':      'Conflicts detected — {n} conflict{s}',
    'log.no-project':       'No active project.',
    'log.err-create':       'Error creating project',
    'log.err-net':          'Network error: {msg}',
    'log.err-invalid':      'Invalid response',
    'log.err-net-short':    'Network error',

    // ── Export ────────────────────────────────────────────────────────────────
    'exp.no-data':       'Load data before exporting a project.',
    'exp.in-progress':   'Exporting…',
    'exp.done':          'Project exported',
    'exp.error':         'Export error',
    'exp.error-msg':     'Export error: {msg}',
    'exp.no-conflicts':  'Import a conflict file before exporting.',
    'exp.no-excel':      'Excel library not loaded — check your connection.',
    'exp.generating':    'Generating Excel report…',
    'exp.done-excel':    'Excel report exported',

    // ── New project / import ──────────────────────────────────────────────────
    'prj.new-prompt':    'New project name:',
    'prj.import-prog':   'Importing project…',
    'prj.import-err':    'Import error.',
    'prj.imported':      'Project "{name}" imported.',
    'prj.file-loaded':   'loaded',
    'prj.file-remove':   'Remove',
    'prj.kpi-ta-cells':  'KPI TA — {n} cells loaded',
    'prj.syscf-entries': 'Conflicts loaded — {n} entries',
    'prj.no-base':       'Add at least one base file.',
    'prj.nr-required':   'The NR 5G Details file is required.',
    'prj.neighbors-ok':  'NR neighbors loaded: {n} sites',
    'prj.reanalyze-btn': 'Re-analyze conflicts',
    'prj.default-title': 'New project',

    // ── Auth / project overlay ────────────────────────────────────────────────
    'auth.loading':         'Loading…',
    'auth.loading-project': 'Loading project…',
    'auth.overlay-title':   'Loading project',
    'auth.step-network':    'Loading network data…',
    'auth.net-done':        'Network loaded — {n} cells',
    'auth.step-syscf':      'System conflicts…',
    'auth.syscf-done':      'System conflicts — {n} entries',
    'auth.syscf-count':     '{n} conflicts',
    'auth.step-nb':         'NR neighbors…',
    'auth.nb-done':         'NR neighbors — {n} sites',
    'auth.step-kpi':        'KPI Timing Advance…',
    'auth.kpi-done':        'KPI TA restored',
    'auth.step-new-sites':  'Manual sites…',
    'auth.new-sites-done':  '{n} manual site{s} restored',
    'auth.step-finalize':   'Finalizing…',
    'auth.loaded':          'Project loaded',
    'auth.no-active':       'No active project to save.',
    'auth.save-prompt':     'Project name:',
    'auth.save-err':        'Save error.',
    'auth.saved':           'Project "{name}" saved.',
    'auth.net-err-short':   'Network error.',
    'auth.proj-load-btn':   'Load',
    'auth.proj-empty':      'No saved projects.',
    'auth.proj-load-fail':  'Unable to load.',
    'auth.proj-net-err':    'Loading error.',
    'auth.proj-name-req':   'Enter a project name.',
    'auth.confirm-delete':  'Permanently delete this project?',
    'auth.delete-err':      'Delete error.',

    // ── Intra / optim ─────────────────────────────────────────────────────────
    'intra.no-pci':       'No intra-site PCI collision detected.',
    'intra.no-modulo':    'No modulo conflict detected.',
    'intra.chip-col':     'Collision',
    'intra.chip-inc':     'Inconsistent',
    'intra.reanalyze-err':'Error during re-analysis.',

    // ── Neighbor PCI conflicts panel ──────────────────────────────────────────
    'nbcf.loading':       'Analyzing…',
    'nbcf.no-nb':         'No neighbor file loaded.',
    'nbcf.no-nb-hint':    'Load files via <strong>Load</strong>.',
    'nbcf.no-analysis':   'No PCI analysis available.',
    'nbcf.no-an-hint':    'Load files and run analysis.',
    'nbcf.error':         'Error: {msg}',
    'nbcf.empty':         'No PCI conflict in neighbors.',
    'nbcf.tab-all':       'All',
    'nbcf.tab-collision': 'Collision',
    'nbcf.tab-confusion': 'Confusion',

    // ── Neighbors sidebar ─────────────────────────────────────────────────────
    'nb.no-file':         'Load neighbor files first via the Load button.',
    'nb.loading':         'Loading...',
    'nb.net-err':         'Network error',
    'nb.no-neighbors':    'No neighbor found for this site.',
    'nb.no-filter':       'No neighbor found for this filter.',
    'nb.count':           '{n} neighbor site(s)',
    'nb.count-filtered':  '{n} site(s) · S{s}',
    'nb.no-search':       'No site found.',
    'nb.in-analysis':     'Site in analysis',
    'nb.not-loaded':      'Site not loaded',
    'nb.reco':            'Reco',

    // ── Measure tool / sites panel ────────────────────────────────────────────
    'meas.click-first':   'Click to place the first point…',
    'meas.click-start':   'Click to place the start point…',
    'meas.click-end':     'Click on the end point…',
    'meas.distance':      'Distance: {dist} — Click for a new independent measurement',
    'sp.pci-hint':        'Enter a PCI number',
    'sp.pci-invalid':     'Invalid PCI',
    'sp.no-data':         'No data loaded',
    'sp.no-site-pci':     'No site with PCI {pci}',
    'sp.site-hint':       'Type a site name to add it',

    // ── Analysis status ───────────────────────────────────────────────────────
    'a.applying':      'Applying PCI {pci}…',
    'a.applied':       'PCI {pci} applied to {sector}',
    'a.resetting':     'Resetting…',
    'a.reset-done':    'Working set reset',
    'a.net-err':       'Network error: {msg}',
    'a.cf-no-analysis':'conflicts: not analyzed',

    // ── KPI TA panel ──────────────────────────────────────────────────────────
    'ta.no-data':      'No TA data for this sector',
    'ta.panel-title':  'TA KPI trend — {site} · {sector}',
    'ta.trend-label':  '24h trend (hourly average)',
    'ta.tip-avg':      'Avg coverage (trend)',
    'ta.tip-min':      'Min coverage (trend)',
    'ta.tip-max':      'Max coverage (trend)',
    'ta.btn-avg':      'avg',
    'ta.btn-min':      'min',
    'ta.btn-max':      'max',

    // ── Sys-conflicts analysis panel ──────────────────────────────────────────
    'sa.loading':        'Calculating…',
    'sa.no-candidates':  'No candidate in this modulo',
    'sa.no-pci':         'No PCI available in this modulo',
    'sa.no-file':        'Import a conflict file to see the analysis.',
    'sa.no-filter':      'No result for this filter.',
    'sa.tab-resume':     'Summary',
    'sa.tab-solution':   'Solution',
    'sa.applied':        '&#10003;&nbsp;Applied',
    'sa.mark-applied':   'Mark as applied',
    'sa.off-map':        'off map',
    'sa.tag-collision':  'COLLISION',
    'sa.tag-primary':    'PRIMARY',
    'sa.tag-secondary':  'SECONDARY',
    'sa.sectors-lbl':    'Sectors: ',
    'sa.bilan-title':    'Summary — zone',
    'sa.sites-with-pci': 'Sites with PCI {pci} ({n})',
    'sa.direct-col':     'Direct collisions',
    'sa.sources-title':  'Affected source sites ({n})',
    'sa.candidates':     'Candidates ',
    'sa.no-reco':        'No computable recommendation.',
    'sa.rc-badge':       'Root&nbsp;cause',
    'sa.opt-pci-change': 'Change PCI of',
    'sa.opt-remove':     'Remove neighbor of',
    'sa.infeasible-sfx': '— not feasible',
    'sa.opt-a-remove':   'Option A — Remove neighbor',
    'sa.opt-b-pci':      'Option B — Change PCI of',
    'sa.choose-opt':     'Choose one of the 2 options:',
    'sa.resolves':       '&#10003; resolves <strong>{n} conflicts</strong> ({src} source sites + direct collision)',
    'sa.rc-info-prefix': 'Root cause identified:',
    'sa.rc-appears':     'appears in',
    'sa.rc-suffix':      'conflicts) — changing this site would resolve the whole group.',
    'sa.distance':       'Distance: <strong>{d}&nbsp;km</strong>',
    'sa.intermediate':   '{n}&nbsp;intermediate site{s}',
    'sa.voisins-btn':    'neighbors:',
    'sa.col-direct-hdr': 'Direct collision',
    'sa.sys-empty':      'No matching conflict.',
    'sa.sys-no-file':    'Import a conflict file.',
    'sa.n-src-1':        'affected source site',
    'sa.n-src-n':        'affected source sites',
  },
};

// ── State ─────────────────────────────────────────────────────────────────────
let _i18nLang = localStorage.getItem('pci-lang') || 'fr';

// ── Public API ────────────────────────────────────────────────────────────────

function t(key, params) {
  const str = (TRANSLATIONS[_i18nLang] || TRANSLATIONS.fr)[key] || (TRANSLATIONS.fr[key] || key);
  if (!params) return str;
  return str.replace(/\{(\w+)\}/g, (_, k) => params[k] !== undefined ? String(params[k]) : '{' + k + '}');
}

function toggleLanguage() {
  setLanguage(_i18nLang === 'fr' ? 'en' : 'fr');
}

function setLanguage(lang) {
  if (!TRANSLATIONS[lang]) return;
  _i18nLang = lang;
  localStorage.setItem('pci-lang', lang);

  // Update html[lang] + button label
  document.documentElement.lang = lang;
  const btn = document.getElementById('lang-toggle-btn');
  if (btn) btn.textContent = lang === 'fr' ? 'EN' : 'FR';

  // Apply all DOM updates
  _applyTranslations();

  // Notify other modules so they can re-render dynamic content
  document.dispatchEvent(new CustomEvent('langchange', { detail: { lang } }));
}

// ── DOM helpers ───────────────────────────────────────────────────────────────

function _i18nTxt(id, key) {
  const el = document.getElementById(id);
  if (el) el.textContent = t(key);
}

function _i18nPh(id, key) {
  const el = document.getElementById(id);
  if (el) el.placeholder = t(key);
}

function _i18nNode(el, text) {
  if (!el) return;
  for (const child of el.childNodes) {
    if (child.nodeType === Node.TEXT_NODE && child.textContent.trim()) {
      child.textContent = text + ' ';
      return;
    }
  }
  el.prepend(document.createTextNode(text + ' '));
}

function _i18nNodeById(id, key) {
  _i18nNode(document.getElementById(id), t(key));
}

function _i18nNodeQ(selector, key) {
  _i18nNode(document.querySelector(selector), t(key));
}

function _i18nHtml(id, html) {
  const el = document.getElementById(id);
  if (el) el.innerHTML = html;
}

// ── Full DOM translation pass ─────────────────────────────────────────────────

function _applyTranslations() {
  // ── Top bar buttons ────────────────────────────────────────────────────────
  _i18nTxt('charger-btn',          'files');
  _i18nTxt('measure-btn',          'measure');
  _i18nTxt('measure-clear-btn',    'clear');
  _i18nTxt('conflict-sidebar-btn', 'conflicts');
  _i18nTxt('optim-sidebar-btn',    'optim');
  _i18nTxt('sites-panel-btn',      'sites');
  _i18nTxt('add-site-btn',         'add-sites');
  _i18nTxt('voisinage-panel-btn',  'neighborhood');
  _i18nTxt('stats-btn',            'statistics');

  const mcb = document.getElementById('measure-clear-btn');
  if (mcb) mcb.title = t('clear');

  // ── Project menu dropdown ──────────────────────────────────────────────────
  const pmItems = document.querySelectorAll('#project-dropdown .pm-item');
  if (pmItems[0]) pmItems[0].textContent = t('proj.save');
  if (pmItems[1]) pmItems[1].textContent = t('proj.open');
  if (pmItems[2]) pmItems[2].textContent = t('proj.new');
  if (pmItems[3]) pmItems[3].textContent = t('proj.export');

  // ── Conflict sidebar ───────────────────────────────────────────────────────
  _i18nNodeQ('.cf-main-tab[data-tab="inter"]', 'cf.inter');
  _i18nNodeQ('.cf-main-tab[data-tab="intra"]', 'cf.intra');
  _i18nNodeQ('.cf-inter-tab[data-subtab="nb"]',  'cf.preventive');
  _i18nNodeQ('.cf-inter-tab[data-subtab="sys"]', 'cf.system');
  _i18nNodeQ('.cf-sys-view-tab[data-view="list"]',    'cf.list');
  _i18nNodeQ('.cf-sys-view-tab[data-view="analyse"]', 'cf.analysis');
  _i18nTxtQ('.cf-sys-type-tab[data-type="all"]',       'cf.all');
  _i18nTxtQ('.cf-sys-type-tab[data-type="collision"]', 'cf.collision');
  _i18nTxtQ('.cf-sys-type-tab[data-type="confusion"]', 'cf.confusion');
  _i18nNodeQ('.cf-intra-tab[data-subtab="pci"]',    'cf.optim-pci');
  _i18nNodeQ('.cf-intra-tab[data-subtab="modulo"]', 'cf.optim-modulo');

  // ── Right panel ────────────────────────────────────────────────────────────
  _i18nTxt('rp-tab-sites',     'rp.sites');
  _i18nTxt('rp-tab-new-sites', 'rp.new-sites');
  _i18nTxt('rp-tab-voisinage', 'rp.neighborhood');
  _i18nTxt('sites-panel-clear-btn', 'rp.clear-all');
  _i18nTxt('ns-add-btn', 'rp.add');
  _i18nTxt('nb-lines-toggle',   'nb.lines');
  _i18nTxt('nb-pci-filter-btn', 'nb.common-pci');
  _i18nTxt('neighbors-sidebar-title', 'rp.neighborhood');

  const nsShowSpan = document.querySelector('#ns-show-toggle span');
  if (nsShowSpan) nsShowSpan.textContent = t('rp.show');

  // ── Status bar chips ───────────────────────────────────────────────────────
  const chipLabels = document.querySelectorAll('.sb-chip-label');
  if (chipLabels[0]) chipLabels[0].textContent = 'Sites';
  if (chipLabels[1]) chipLabels[1].textContent = t('sb.conflicts');
  if (chipLabels[2]) chipLabels[2].textContent = t('sb.intra');
  if (chipLabels[3]) chipLabels[3].textContent = t('sb.radius');

  // ── Search placeholders ────────────────────────────────────────────────────
  _i18nPh('site-search',        'ph.search-site');
  _i18nPh('sites-panel-input',  'ph.site-name');
  _i18nPh('cf-intra-search',    'ph.filter-site');
  _i18nPh('sys-conflict-search','ph.filter-sys');
  _i18nPh('sys-analyse-search', 'ph.filter-pci');
  _i18nPh('nb-site-search',     'ph.search-site');
  _i18nPh('project-save-name',  'ph.proj-name');

  // ── Legend ─────────────────────────────────────────────────────────────────
  const legB = document.querySelector('#map-legend b');
  if (legB) legB.textContent = t('legend.title');
  _updateLegend();

  // ── Empty state ────────────────────────────────────────────────────────────
  const esSub = document.querySelector('.es-sub');
  if (esSub) esSub.textContent = t('es.sub');
  const esHint = document.querySelector('.es-hint');
  if (esHint) esHint.textContent = t('es.hint');
  const esPri = document.querySelector('.es-btn-primary');
  if (esPri) _i18nNode(esPri, t('es.new'));
  const esSec = document.querySelector('.es-btn-secondary');
  if (esSec) _i18nNode(esSec, t('es.open'));

  // ── Charger modal ──────────────────────────────────────────────────────────
  const cmTitle = document.querySelector('.cm-title');
  if (cmTitle) cmTitle.textContent = t('cm.title');
  const cmCancel = document.querySelector('.cm-btn-cancel');
  if (cmCancel) cmCancel.textContent = t('cm.cancel');
  const cmLoad = document.querySelector('.cm-btn-load');
  if (cmLoad) cmLoad.textContent = t('cm.load');
  _updateChargerButtons();

  // ── Add-site modal ─────────────────────────────────────────────────────────
  const asCoordHint = document.getElementById('as-coord-hint');
  if (asCoordHint) asCoordHint.textContent = t('as.coord-hint');
  const asNameLabel = document.querySelector('.as-identity-strip .as-label');
  if (asNameLabel) asNameLabel.textContent = t('as.name-label');
  const asCancel = document.querySelector('.as-btn-cancel');
  if (asCancel) asCancel.textContent = t('as.cancel');
  const asStepLbl = document.querySelector('.as-stepper-lbl');
  if (asStepLbl) asStepLbl.textContent = t('as.sect');
  _updateAsNbSection();

  const asTitleEl = document.getElementById('add-site-title');
  if (asTitleEl && asTitleEl.dataset.state !== 'edit') {
    asTitleEl.textContent = t('as.title-new');
  }
  const asSaveBtn = document.getElementById('as-save-btn');
  if (asSaveBtn) {
    asSaveBtn.textContent = asSaveBtn.dataset.mode === 'edit' ? t('as.edit') : t('as.add');
  }

  // Re-render new sites list if visible
  if (typeof _nsRenderList === 'function') _nsRenderList();

  // ── Popup ──────────────────────────────────────────────────────────────────
  const popTitle = document.getElementById('cell-popup-title');
  if (popTitle) popTitle.textContent = t('popup.cells');

  // ── Projects modal ─────────────────────────────────────────────────────────
  const projTitle = document.querySelector('.projects-title');
  if (projTitle) projTitle.textContent = t('projects.title');
  const projImport = document.querySelector('.proj-import-btn');
  if (projImport) projImport.textContent = t('projects.import');
  const projSave = document.querySelector('.proj-save-btn');
  if (projSave) projSave.textContent = t('projects.save');

  // ── Replace confirm modal ──────────────────────────────────────────────────
  const rcTitle = document.querySelector('#replace-confirm-modal .projects-title');
  if (rcTitle) rcTitle.textContent = t('rc.title');
  const rcBody = document.querySelector('.rc-body');
  if (rcBody) rcBody.textContent = t('rc.body');
  const rcBtns = document.querySelectorAll('.rc-btn');
  if (rcBtns[0]) rcBtns[0].textContent = t('rc.cancel');
  if (rcBtns[1]) rcBtns[1].textContent = t('rc.proceed');
  if (rcBtns[2]) rcBtns[2].textContent = t('rc.save');

  // ── Stats modal ────────────────────────────────────────────────────────────
  const statsTitle = document.getElementById('stats-title');
  if (statsTitle) {
    for (const c of statsTitle.childNodes) {
      if (c.nodeType === Node.TEXT_NODE && c.textContent.trim()) {
        c.textContent = ' ' + t('stats.title');
        break;
      }
    }
  }
  const stTabAll = document.querySelector('.st-tab[data-tab="all"]');
  if (stTabAll) stTabAll.textContent = t('stats.tab-all');
  if (document.getElementById('stats-modal')?.classList.contains('open')) {
    if (typeof _renderKpiCards === 'function') _renderKpiCards();
    if (typeof _renderChartArea === 'function') _renderChartArea();
  }

  // ── NB conflicts panel tabs (if rendered) ──────────────────────────────────
  const nbTabs = document.querySelectorAll('#nb-cf-type-tabs .nb-type-tab');
  if (nbTabs.length >= 3) {
    if (nbTabs[0]) _i18nNode(nbTabs[0], t('nbcf.tab-all'));
    if (nbTabs[1]) _i18nNode(nbTabs[1], t('nbcf.tab-collision'));
    if (nbTabs[2]) _i18nNode(nbTabs[2], t('nbcf.tab-confusion'));
  }
}

// ── Helpers for complex elements ──────────────────────────────────────────────

function _i18nTxtQ(selector, key) {
  const el = document.querySelector(selector);
  if (el) el.textContent = t(key);
}

function _updateLegend() {
  const rows = document.querySelectorAll('#map-legend div');
  if (rows[3]) {
    const dot = rows[3].querySelector('.leg-dot');
    rows[3].textContent = '';
    if (dot) rows[3].appendChild(dot);
    rows[3].append(t('legend.incoherent'));
  }
  if (rows[5]) {
    const dot = rows[5].querySelector('.leg-dot');
    rows[5].textContent = '';
    if (dot) rows[5].appendChild(dot);
    rows[5].append(t('legend.site-ok'));
  }
  if (rows[6]) {
    const dot = rows[6].querySelector('.leg-dot');
    rows[6].textContent = '';
    if (dot) rows[6].appendChild(dot);
    rows[6].append(t('legend.sys-cf'));
  }
  if (rows[7]) {
    const dot = rows[7].querySelector('.leg-dot');
    rows[7].textContent = '';
    if (dot) rows[7].appendChild(dot);
    rows[7].append(t('legend.prev-cf'));
  }
}

function _updateChargerButtons() {
  const add4g = document.querySelector('.cm-add-4g');
  if (add4g) add4g.textContent = t('cm.add-4g');
  const addKpi = document.querySelector('.cm-add-kpi-ta');
  if (addKpi) {
    const badge = addKpi.querySelector('.cm-badge-optionnel');
    addKpi.textContent = t('cm.add-kpi-ta') + ' ';
    if (badge) { badge.textContent = t('cm.optional'); addKpi.appendChild(badge); }
  }
  const addNr = document.querySelector('.cm-add-nr');
  if (addNr) addNr.textContent = t('cm.add-nr');
  const addDet = document.querySelector('.cm-add-details');
  if (addDet) {
    const badge = addDet.querySelector('.cm-badge-obligatoire');
    addDet.textContent = t('cm.add-details') + ' ';
    if (badge) { badge.textContent = t('cm.required'); addDet.appendChild(badge); }
  }
  const addVoisins = document.querySelector('.cm-add-voisins');
  if (addVoisins) {
    const badge = addVoisins.querySelector('.cm-badge-optionnel');
    addVoisins.textContent = t('cm.add-voisins') + ' ';
    if (badge) { badge.textContent = t('cm.optional'); addVoisins.appendChild(badge); }
  }
  const addSyscf = document.querySelector('#charger-modal-box .cm-add-btn:last-of-type');
  if (addSyscf) {
    const badge = addSyscf.querySelector('.cm-badge-optionnel');
    addSyscf.textContent = t('cm.add-syscf') + ' ';
    if (badge) { badge.textContent = t('cm.optional'); addSyscf.appendChild(badge); }
  }
}

function _updateAsNbSection() {
  const nbTitle = document.querySelector('.as-nb-title');
  if (nbTitle) nbTitle.textContent = '⬡ ' + t('as.neighbors');
  const nbToggle = document.getElementById('as-nb-toggle-btn');
  if (nbToggle) nbToggle.textContent = t('as.show');
  const radiusLabel = document.querySelector('.as-nb-top-row .as-label:first-child');
  if (radiusLabel) radiusLabel.textContent = t('as.radius');
  const taLabel = document.querySelector('.as-nb-top-row .as-label:last-child');
  if (taLabel) taLabel.textContent = t('as.ta-val');
  const taAvg = document.querySelector('#as-nb-ta-stat option[value="t_avg"]');
  if (taAvg) taAvg.textContent = t('as.ta-avg');
  const taMin = document.querySelector('#as-nb-ta-stat option[value="t_min"]');
  if (taMin) taMin.textContent = t('as.ta-min');
  const taMax = document.querySelector('#as-nb-ta-stat option[value="t_max"]');
  if (taMax) taMax.textContent = t('as.ta-max');
}

// ── Init ──────────────────────────────────────────────────────────────────────

function initI18n() {
  _i18nLang = localStorage.getItem('pci-lang') || 'fr';
  const btn = document.getElementById('lang-toggle-btn');
  if (btn) btn.textContent = _i18nLang === 'fr' ? 'EN' : 'FR';
  document.documentElement.lang = _i18nLang;
  if (_i18nLang !== 'fr') _applyTranslations();
}

window.addEventListener('DOMContentLoaded', initI18n);
