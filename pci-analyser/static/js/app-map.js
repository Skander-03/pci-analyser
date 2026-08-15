// ═══ app-map.js — Carte Leaflet, filtres, rendu analyse ═══ v21


// ── Zoom classes pour le scaling des labels ─────────────────────────────────
function _updateMapZoomClass() {
  if (!map) return;
  const mc = map.getContainer();
  const z  = map.getZoom();
  mc.classList.remove('z-vlow', 'z-low', 'z-high');
  if (z < 10)      mc.classList.add('z-vlow');
  else if (z < 12) mc.classList.add('z-low');
  else             mc.classList.add('z-high');
}

// ── Init carte Leaflet ──────────────────────────────────────────────────────
function initMap(center) {
  if (map) { map.setView([center.lat, center.lon], 12); _updateMapZoomClass(); return; }
  map = L.map('map').setView([center.lat, center.lon], 12);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    maxZoom: 19,
  }).addTo(map);
  // Pane dédié aux cercles sites : z=450, au-dessus des cônes (overlayPane z=400)
  map.createPane('siteCirclePane');
  map.getPane('siteCirclePane').style.zIndex = 450;
  map.on('zoomend', _updateMapZoomClass);
  map.on('zoomend', updateSectorVisibility);
  map.on('moveend zoomend', () => { if (typeof _saveUiState === 'function') _saveUiState(); });
  _updateMapZoomClass();
  map.on('click', e => {
    if (_asMovingPoint) { _asOnMovePointClick(e.latlng); return; }
    if (addSiteMode)  { onMapClickAddSite(e.latlng); return; }
    if (measureMode)  { onMeasureClick(e.latlng); return; }
    _asDeselectNewSite();
    clearConflictLine();
    clearSysLine();
    activeConflictIndex = null;
    document.querySelectorAll('.conflict-item').forEach(el => el.classList.remove('cf-active'));
  });
}

// ── Filtre protocole ────────────────────────────────────────────────────────
function updateProtoFilter() {
  selectedProtocoles.clear();
  if (document.getElementById('chk-fdd').checked) {
    selectedProtocoles.add('FDD');
    selectedProtocoles.add('OTHER');  // OTHER suit FDD (pas de protocole reconnu)
  }
  if (document.getElementById('chk-tdd').checked) selectedProtocoles.add('TDD');
  updateVisibility();
  if (typeof _saveUiState === 'function') _saveUiState();
}

// ── Filtre génération ───────────────────────────────────────────────────────
function updateGenFilter() {
  selectedGenerations.clear();
  if (document.getElementById('chk-lte').checked) selectedGenerations.add('LTE');
  if (document.getElementById('chk-nr').checked)  selectedGenerations.add('NR');
  // Dériver cfActiveGen pour piloter les filtres du panneau conflits
  const _hasLte = selectedGenerations.has('LTE');
  const _hasNr  = selectedGenerations.has('NR');
  cfActiveGen = (_hasLte && _hasNr) ? 'all' : _hasLte ? 'LTE' : _hasNr ? 'NR' : 'all';
  updateVisibility();
  if (typeof filterSysConflicts     === 'function') filterSysConflicts();
  if (typeof _renderNbConflicts     === 'function') _renderNbConflicts();
  if (typeof _refreshIntraBadges    === 'function') _refreshIntraBadges();
  if (typeof cfMainTab !== 'undefined' && cfMainTab === 'intra') {
    if (typeof renderIntraPCIList    === 'function') renderIntraPCIList();
    if (typeof renderIntraModuloList === 'function') renderIntraModuloList();
  }
  if (typeof _saveUiState === 'function') _saveUiState();
}

// ── Filtre PCI ──────────────────────────────────────────────────────────────
function cellVisible(cell, sector) {
  const pciOk   = activePCIFilter === null || cell.pci === activePCIFilter;
  const protoOk = selectedProtocoles.has(cell.protocole);
  const gen     = cell.generation || (sector && sector.generation) || 'LTE';
  if (gen === 'NR') {
    return pciOk && protoOk && selectedGenerations.has('NR');
  }
  return pciOk && protoOk && selectedGenerations.has('LTE');
}

function siteVisible(site) {
  return site.sectors.some(s => s.cells.some(c => cellVisible(c, s)));
}

function onPCIFilter() {
  const val = document.getElementById('pci-filter-input').value.trim();
  activePCIFilter = val === '' ? null : parseInt(val, 10);
  if (isNaN(activePCIFilter)) activePCIFilter = null;
  updateVisibility();
  if (typeof _saveUiState === 'function') _saveUiState();
}

function onPCIFilterKey(e) {
  if (e.key === 'Escape') clearPCIFilter();
}

function clearPCIFilter() {
  document.getElementById('pci-filter-input').value = '';
  activePCIFilter = null;
  updateVisibility();
  if (typeof _saveUiState === 'function') _saveUiState();
}

// ── Panneau déplaçable ──────────────────────────────────────────────────────
function makeDraggable(el) {
  const header = el.querySelector('header');
  if (!header) return;

  let startX, startY, startLeft, startTop, didDrag = false;

  header.addEventListener('mousedown', e => {
    if (e.button !== 0) return;
    const rect = el.getBoundingClientRect();
    startX    = e.clientX;
    startY    = e.clientY;
    startLeft = rect.left;
    startTop  = rect.top;
    didDrag   = false;

    // Fixer position explicite (retire right/bottom automatiques)
    el.style.right  = 'auto';
    el.style.bottom = 'auto';
    el.style.left   = startLeft + 'px';
    el.style.top    = startTop  + 'px';
    el.style.transition = 'none';

    function onMove(ev) {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) didDrag = true;
      if (didDrag) {
        const W = window.innerWidth, H = window.innerHeight;
        el.style.left = Math.min(W - 60, Math.max(0, startLeft + dx)) + 'px';
        el.style.top  = Math.min(H - 60, Math.max(54, startTop  + dy)) + 'px';
      }
    }
    function onUp() {
      el.style.transition = '';
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup',   onUp);
    }
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup',   onUp);
    e.preventDefault();
  });

  // Toggle collapse uniquement si c'était un clic (pas un drag)
  header.addEventListener('click', () => {
    if (!didDrag) el.classList.toggle('collapsed');
    didDrag = false;
  });
}

// ── Rendu de l'analyse ──────────────────────────────────────────────────────
function renderAnalysis(data) {
  siteCircles.forEach(({ circle }) => circle.remove());
  sectorLayers.forEach(({ polygon }) => polygon && polygon.remove());
  siteCircles  = [];
  sectorLayers = [];
  Object.keys(siteIndex).forEach(k => delete siteIndex[k]);
  if (activeConflictLine) clearConflictLine();

  SITES     = data.sites;
  ALL_PCIS  = data.pcis;
  CONFLICTS = [];               // les conflits inter ne sont pas encore calculés
  conflictsAnalyzed = false;
  cfActiveGen           = 'all';
  sysConflictTypeFilter = 'all';
  intraSearchQuery      = '';
  const intraSearchEl = document.getElementById('cf-intra-search');
  if (intraSearchEl) intraSearchEl.value = '';
  // setCFMainTab/setCFInterTab/setIntraSubTab resynchronisent aussi l'affichage DOM
  // (sinon le panneau resterait visuellement sur l'onglet précédent après un reload).
  setCFMainTab('inter');
  setCFInterTab('nb');
  setIntraSubTab('pci');
  ZOOM_THR  = data.params.zoom_threshold;

  initMap(data.center);
  document.getElementById('empty-state').classList.add('hidden');
  _setDataControlsEnabled(true);
  activePCIFilter = null;
  document.getElementById('pci-filter-input').value = '';
  selectedProtocoles = new Set(['FDD', 'TDD', 'OTHER']);
  document.getElementById('chk-fdd').checked = true;
  document.getElementById('chk-tdd').checked = true;
  selectedGenerations = new Set(['LTE', 'NR']);
  document.getElementById('chk-lte').checked = true;
  document.getElementById('chk-nr').checked  = true;

  SITES.forEach(site => {
    const circle = L.circle([site.lat, site.lon], {
      radius:      60,
      color:       '#4a6890',
      weight:      2,
      fillColor:   '#4a6890',
      fillOpacity: 0.5,
      pane:        'siteCirclePane',
    }).addTo(map);
    circle.bindTooltip(escHtml(site.site_id), { permanent: false, direction: 'top', className: 'site-name-tooltip' });
    circle.on('click', () => showPopup(siteIndex[site.site_id].site));
    const entry = { circle, site, greyed: false };
    circle.on('mouseover', () => { if (!entry.greyed) circle.setStyle({ fillOpacity: 0.8 }); });
    circle.on('mouseout',  () => { if (!entry.greyed) circle.setStyle({ fillOpacity: 0.5 }); });
    siteCircles.push(entry);
    siteIndex[site.site_id] = { site, circle };

    site.sectors.forEach(sec => {
      // Polygon créé paresseusement dans updateSectorVisibility au premier zoom
      sectorLayers.push({ polygon: null, site, sector: sec });
    });
  });

  buildConflictPanel();
  updateVisibility();
  updateSectorVisibility();

  const s = data.stats;
  setStatus(
    `${s.total_cells} cellules chargées`,
    'ok'
  );
  
  if (data.files) updateFilesChip(data.files);

  renderPinnedList();
  renderPinnedLayers();
  refreshSiteColors();
  if (typeof loadKpiTa === 'function') loadKpiTa();
}

// ── Couleurs des cercles selon conflits système / prévisionnel ──────────────
function refreshSiteColors() {
  if (!siteCircles.length) return;

  const sysSiteIds = new Set();
  (sysConflicts || []).forEach(cf => {
    if (cf.source_canonical)   sysSiteIds.add(cf.source_canonical);
    if (cf.conflict_canonical) sysSiteIds.add(cf.conflict_canonical);
  });

  const prevSiteIds = new Set();
  (_nbCfData?.groups || []).forEach(g => {
    if (g.source_canonical) prevSiteIds.add(g.source_canonical);
  });

  siteCircles.forEach(entry => {
    if (sysSiteIds.has(entry.site.site_id)) {
      entry.conflictColor = '#CC4040'; // rouge = Conflit système
    } else if (prevSiteIds.has(entry.site.site_id)) {
      entry.conflictColor = '#C86830'; // orange = Conflit prévisionnel
    } else {
      entry.conflictColor = '#4a6890'; // gris neutre (écrase le site_color backend)
    }
    if (!entry.greyed) {
      entry.circle.setStyle({ color: entry.conflictColor, fillColor: entry.conflictColor });
    }
  });
}

// ── Mise en évidence temporaire de sites sur la carte ──────────────────────
let _highlightLayers = [];
let _highlightBtn    = null;

function highlightNeighborSites(siteIds, btnEl) {
  // Toggle : si déjà actif → effacer (et stopper si c'est le même bouton)
  if (_highlightLayers.length) {
    const wasBtn = _highlightBtn;
    _clearNeighborHighlights();
    if (btnEl === wasBtn) return;
  }
  _highlightBtn = btnEl;
  if (btnEl) btnEl.classList.add('sa-nb-btn-active');

  const bounds = [];
  siteIds.forEach(siteId => {
    const entry = siteIndex[siteId];
    if (!entry?.site) return;
    const { lat, lon } = entry.site;

    const ring = L.circle([lat, lon], {
      radius:      800,
      color:       '#f39c12',
      weight:      3,
      opacity:     0.9,
      fillColor:   '#f39c12',
      fillOpacity: 0.18,
      dashArray:   '6 4',
    }).addTo(map);
    ring.bindTooltip(escHtml(siteId), {
      permanent:  true,
      direction:  'top',
      className:  'nb-highlight-tooltip',
    });
    _highlightLayers.push(ring);
    bounds.push([lat, lon]);
  });

  if (bounds.length) map.fitBounds(bounds, { padding: [80, 80], maxZoom: 13 });
}

function _clearNeighborHighlights() {
  _highlightLayers.forEach(l => l.remove());
  _highlightLayers = [];
  if (_highlightBtn) { _highlightBtn.classList.remove('sa-nb-btn-active'); _highlightBtn = null; }
}

// ── Secteurs conflictuels : highlight par PCI (couleur modulo) ────────────
let _sysLineHighlightedPolygons = [];

function _highlightSectorsForPci(siteIds, cfPci) {
  _clearSysLineHighlights();
  if (!siteIds?.length || cfPci == null || !sectorLayers?.length) return;
  const MOD_COLORS = { 0: '#3498db', 1: '#2ecc71', 2: '#e67e22' };
  const col    = MOD_COLORS[cfPci % 3] || '#8b949e';
  const siteSet = new Set(siteIds);
  sectorLayers.forEach(sl => {
    if (!siteSet.has(sl.site.site_id) || !sl.polygon) return;
    if (!sl.sector.cells.some(c => c.pci === cfPci)) return;
    const orig = {
      color:       sl.polygon.options.color,
      fillColor:   sl.polygon.options.fillColor,
      weight:      sl.polygon.options.weight      ?? 1.5,
      fillOpacity: sl.polygon.options.fillOpacity ?? 0.18,
      opacity:     sl.polygon.options.opacity     ?? 0.8,
      dashArray:   sl.polygon.options.dashArray   ?? null,
    };
    sl.polygon.setStyle({ color: col, fillColor: col, weight: 3.5, fillOpacity: 0.75, opacity: 1, dashArray: null });
    sl.polygon.bringToFront();
    _sysLineHighlightedPolygons.push({ polygon: sl.polygon, origStyle: orig });
  });
}

function _clearSysLineHighlights() {
  _sysLineHighlightedPolygons.forEach(({ polygon, origStyle }) => {
    try { polygon.setStyle(origStyle); } catch (_) {}
  });
  _sysLineHighlightedPolygons = [];
}


