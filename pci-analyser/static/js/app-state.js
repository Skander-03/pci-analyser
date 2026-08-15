// ═══ app-state.js — Variables globales et constantes ═══

// ── Projet courant ──────────────────────────────────────────────────────────
// Toutes les requêtes API sont scopées à un projet.
let _currentProjectId = null;

/**
 * Construit une URL d'API scopée au projet courant.
 * Ex : pUrl('analyze') → '/api/projects/3/analyze'
 */
function pUrl(path) {
  if (!_currentProjectId) throw new Error('Aucun projet actif');
  return `/api/projects/${_currentProjectId}/${path}`;
}

/**
 * Fetch scopé au projet courant.
 */
async function pFetch(method, path, body, isFormData = false) {
  const url  = pUrl(path);
  const opts = { method, credentials: 'include' };
  if (body && !isFormData) {
    opts.headers = { 'Content-Type': 'application/json' };
    opts.body    = JSON.stringify(body);
  } else if (body && isFormData) {
    opts.body = body;   // FormData — pas de Content-Type manuel
  }
  return fetch(url, opts);
}

/**
 * Active/désactive les contrôles qui n'ont pas de sens sans données chargées
 * (filtres, recherche, outils, légende, barre de statut).
 */
function _setDataControlsEnabled(enabled) {
  document.body.classList.toggle('no-data-loaded', !enabled);
}

/**
 * Persistance de l'état d'interface (panneaux ouverts, onglets actifs, position
 * de la carte) à travers un rechargement de page — comme les sites pro (sessionStorage,
 * survit au F5 mais pas à la fermeture de l'onglet). Aucune action utilisateur requise.
 */
function _saveUiState() {
  try {
    const state = {
      conflictOpen: document.getElementById('conflict-sidebar')?.classList.contains('open') || false,
      cfMainTab:    typeof cfMainTab       !== 'undefined' ? cfMainTab       : null,
      cfInterTab:   typeof cfInterTab      !== 'undefined' ? cfInterTab      : null,
      intraSubTab:  typeof intraSubTab     !== 'undefined' ? intraSubTab     : null,
      rightTab:     typeof _rightActiveTab !== 'undefined' ? _rightActiveTab : null,
      mapCenter:    (typeof map !== 'undefined' && map) ? [map.getCenter().lat, map.getCenter().lng] : null,
      mapZoom:      (typeof map !== 'undefined' && map) ? map.getZoom() : null,
      cfActiveGen:        typeof cfActiveGen           !== 'undefined' ? cfActiveGen           : 'all',
      pciFilter:          typeof activePCIFilter       !== 'undefined' ? activePCIFilter       : null,
      chkFdd:             document.getElementById('chk-fdd')?.checked ?? true,
      chkTdd:             document.getElementById('chk-tdd')?.checked ?? true,
      chkLte:             document.getElementById('chk-lte')?.checked ?? true,
      chkNr:              document.getElementById('chk-nr')?.checked  ?? true,
      sysView:            typeof sysView               !== 'undefined' ? sysView               : 'list',
      sysTypeFilter:      typeof sysConflictTypeFilter !== 'undefined' ? sysConflictTypeFilter : 'all',
      sysSearch:          document.getElementById('sys-conflict-search')?.value ?? '',
      intraSearch:        document.getElementById('cf-intra-search')?.value    ?? '',
      neighborsSiteId:    typeof neighborsSiteId       !== 'undefined' ? neighborsSiteId       : null,
      activePopupSiteId:  typeof activePopupSiteId     !== 'undefined' ? activePopupSiteId     : null,
      pinnedSiteIds:      typeof pinnedSiteIds         !== 'undefined' ? [...pinnedSiteIds]    : [],
      centralSiteId:      typeof centralSiteId         !== 'undefined' ? centralSiteId         : null,
      taPanelSite:        typeof _taActiveSite         !== 'undefined' ? _taActiveSite         : null,
      taPanelSector:      typeof _taActiveSectorId     !== 'undefined' ? _taActiveSectorId     : null,
    };
    sessionStorage.setItem('pci-ui-state', JSON.stringify(state));
  } catch (_) {}
}

/**
 * Vide l'état UI propre à un projet (sessionStorage + panneaux/onglets DOM) —
 * appelé quand on quitte le projet courant pour un autre (nouveau / chargé /
 * importé) ou quand le serveur a redémarré. Effacer juste sessionStorage ne
 * suffit pas : les panneaux (sidebar conflits, panneau droit) restent ouverts
 * tels qu'ils étaient car rien ne les referme tout seul — il faut donc forcer
 * leur fermeture explicitement, en plus de vider le cache de restauration.
 */
function _resetProjectUiState() {
  document.title = 'PCI Analyser';
  try { sessionStorage.removeItem('pci-ui-state'); } catch (_) {}
  // Fermer popup flottant et modal ajout de site (appellent _saveUiState via leurs handlers)
  if (typeof closePopup         === 'function') closePopup();
  if (typeof closeAddSiteModal  === 'function') closeAddSiteModal();
  if (typeof _setConflictSidebarOpen === 'function') _setConflictSidebarOpen(false);
  if (typeof switchRightTab === 'function') switchRightTab(null, true);
  // Désactiver l'outil de mesure si actif
  if (typeof measureMode !== 'undefined' && measureMode && typeof toggleMeasure === 'function') toggleMeasure();
  // Tout ce qui précède peut ré-écrire pci-ui-state via _saveUiState —
  // on le revide donc une seconde fois pour ne rien laisser à restaurer au prochain F5.
  try { sessionStorage.removeItem('pci-ui-state'); } catch (_) {}
  // Supprimer les couches Leaflet des nouveaux sites (spécifiques au projet sortant)
  if (typeof _asNewLayers !== 'undefined') {
    _asNewLayers.forEach(e => (e.layers || []).forEach(l => { try { l.remove(); } catch (_) {} }));
    _asNewLayers.length = 0;
  }
  if (typeof _asNewSites !== 'undefined') _asNewSites.length = 0;
  // Fermer le panel TA et vider toutes les données TA du projet sortant
  if (typeof closeTaPanel === 'function') closeTaPanel();
  if (typeof _taClearLocal === 'function') _taClearLocal(); // supprime les clés localStorage de l'ancien projet
  // Réassignation directe pour vider _kpiTaData en mémoire
  if (typeof _kpiTaData !== 'undefined') _kpiTaData = {};
}

function _restoreUiState(preCapturedState) {
  // Si un état pré-capturé est fourni (avant que renderAnalysis() ne réinitialise
  // les onglets/la carte et n'écrase sessionStorage), on l'utilise tel quel plutôt
  // que de relire sessionStorage — qui contiendrait alors déjà les valeurs par défaut.
  let state = preCapturedState;
  if (state === undefined) {
    try { state = JSON.parse(sessionStorage.getItem('pci-ui-state') || 'null'); } catch (_) { state = null; }
  }
  if (!state) return;

  if (state.cfMainTab   && typeof setCFMainTab   === 'function') setCFMainTab(state.cfMainTab);
  if (state.cfInterTab  && typeof setCFInterTab  === 'function') setCFInterTab(state.cfInterTab);
  if (state.intraSubTab && typeof setIntraSubTab === 'function') setIntraSubTab(state.intraSubTab);
  if (state.conflictOpen && typeof _setConflictSidebarOpen === 'function') _setConflictSidebarOpen(true);
  if (state.rightTab && typeof switchRightTab === 'function') switchRightTab(state.rightTab, true);

  // Filtres topbar proto
  const chkFdd = document.getElementById('chk-fdd');
  const chkTdd = document.getElementById('chk-tdd');
  if (chkFdd && state.chkFdd !== undefined) chkFdd.checked = state.chkFdd;
  if (chkTdd && state.chkTdd !== undefined) chkTdd.checked = state.chkTdd;
  if (typeof updateProtoFilter === 'function') updateProtoFilter();

  // Filtres topbar génération
  const chkLte = document.getElementById('chk-lte');
  const chkNr  = document.getElementById('chk-nr');
  if (chkLte && state.chkLte !== undefined) chkLte.checked = state.chkLte;
  if (chkNr  && state.chkNr  !== undefined) chkNr.checked  = state.chkNr;
  if (typeof updateGenFilter === 'function') updateGenFilter();

  // Filtre PCI
  if (state.pciFilter != null) {
    const inp = document.getElementById('pci-filter-input');
    if (inp) { inp.value = state.pciFilter; if (typeof onPCIFilter === 'function') onPCIFilter(); }
  }

  // Vue sys conflicts (list / analyse) + filtre type collision/confusion
  if (state.sysView && typeof setSysView === 'function') setSysView(state.sysView);
  if (state.sysTypeFilter && state.sysTypeFilter !== 'all' && typeof setSysTypeFilter === 'function')
    setSysTypeFilter(state.sysTypeFilter);

  // Champ recherche sys conflicts
  if (state.sysSearch) {
    const sysSearchEl = document.getElementById('sys-conflict-search');
    if (sysSearchEl) { sysSearchEl.value = state.sysSearch; if (typeof filterSysConflicts === 'function') filterSysConflicts(); }
  }

  // Champ recherche intra
  if (state.intraSearch) {
    const intraSearchEl = document.getElementById('cf-intra-search');
    if (intraSearchEl) {
      intraSearchEl.value = state.intraSearch;
      if (typeof filterIntraConflicts === 'function') filterIntraConflicts();
    }
  }

  // Sites épinglés
  if (state.pinnedSiteIds && state.pinnedSiteIds.length) {
    pinnedSiteIds = state.pinnedSiteIds.filter(id => !!siteIndex[id]);
    if (state.centralSiteId && siteIndex[state.centralSiteId]) centralSiteId = state.centralSiteId;
    if (typeof renderPinnedList   === 'function') renderPinnedList();
    if (typeof renderPinnedLayers === 'function') renderPinnedLayers();
  }

  // Popup site ouvert
  if (state.activePopupSiteId && siteIndex[state.activePopupSiteId]) {
    showPopup(siteIndex[state.activePopupSiteId].site);
  }

  // Sidebar voisinage (seulement si les voisins sont chargés)
  if (state.neighborsSiteId && typeof neighborsLoaded !== 'undefined' && neighborsLoaded
      && typeof openNeighborsSidebar === 'function') {
    openNeighborsSidebar(state.neighborsSiteId);
  }

  if (map && state.mapCenter && state.mapZoom != null) {
    map.setView(state.mapCenter, state.mapZoom);
  }
}

// ── Etat global ─────────────────────────────────────────────────────────────
let SITES = [], ALL_PCIS = [], CONFLICTS = [], ZOOM_THR = 14;
let activePCIFilter     = null;   // null = tout afficher, sinon entier = PCI exact
let selectedProtocoles  = new Set(['FDD', 'TDD', 'OTHER']);
let selectedGenerations = new Set(['LTE', 'NR']);
let siteCircles         = [];
let sectorLayers        = [];
const siteIndex         = {};
let activeConflictLine  = null;
let activeConflictIndex = null;
let activeConflictKey   = null;   // "sectorA|sectorB|pci" — stable même après réindexation
let activePopupSiteId   = null;   // site_id du popup ouvert (pour le rafraîchir après patch)
let conflictsAnalyzed   = false;   // true après le premier /analyze-conflicts
let cfActiveGen         = 'all';   // 'all' | 'LTE' | 'NR'
let cfMainTab           = 'inter'; // 'inter' | 'intra'
let neighborsLoaded      = false;  // true après upload-neighbors réussi
let neighborLines        = [];     // couches Leaflet des lignes de voisinage
let neighborsSidebarOpen = false;
let neighborsSiteId      = null;
let lastNeighborsData    = null;   // cache dernière réponse /api/neighbors
let cfInterTab           = 'nb';   // sous-tab inter-sites : 'nb' | 'sys'
let sysConflicts         = [];     // conflits système importés
let sysConflictsLoaded   = false;
let activeSysLine        = null;   // ligne active conflit système
let activeSysLineOuter   = null;
let activeSysLineLabel   = null;
let activeSysKey         = null;   // "srcCan|cfCan|srcPci|cfPci"
let measureMode         = false;
let measureStart        = null;   // L.LatLng du début du segment en cours (null = prêt pour un nouveau)
let measureLayers       = [];     // tous les marqueurs + lignes + labels affichés
let pinnedSiteIds       = [];     // site_id[] épinglés dans le panneau de comparaison
let pinnedLayers        = [];     // couches Leaflet des halos + lignes épinglés
let centralSiteId       = null;   // site_id du site central (mode étoile)
let selectedRegions     = new Set();
let map                 = null;

const PALETTE = ['#e74c3c','#3498db','#2ecc71','#9b59b6','#e67e22','#1a5276','#16a085','#d35400','#8e44ad','#27ae60','#2980b9','#c0392b'];
const pciColor = pci => PALETTE[pci % PALETTE.length];

// ── Correspondance protocole -> couleur affichage ───────────────────────────
const PROTO_BG  = { FDD: 'rgba(52,152,219,.2)', TDD: 'rgba(46,204,113,.2)', NR700: 'rgba(230,126,34,.2)' };
const PROTO_COL = { FDD: '#3498db',             TDD: '#2ecc71',             NR700: '#e67e22' };
