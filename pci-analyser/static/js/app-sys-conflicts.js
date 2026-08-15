// ═══ app-sys-conflicts.js — Conflits système : upload, analyse, filtre, rendu ═══

// ── État solutions appliquées ─────────────────────────────────────────────────
const appliedSolutions = {}; // "cfPci|targetKey" → { type, description, newPci }
const reservedPcis     = new Set();

// Règle 504 : ON = séparer LTE (0–503) et NR (504–1007) ; OFF = pool complète 0–1007
let _cfRule504 = true;

function _cfToggleRule504() {
  const cb = document.getElementById('cf-rule504-check');
  _cfRule504 = cb ? cb.checked : !_cfRule504;
  _solutionCache = {};
  _solLoadedPanels.clear();
  document.querySelectorAll('.sa-tab-panel[id$="-solution"]:not(.hidden)').forEach(panel => {
    const rid    = panel.id.replace('-solution', '');
    const srcCan = panel.dataset.srcCan || '';
    const cfPci  = parseInt(panel.dataset.cfPci, 10);
    if (cfPci) { document.getElementById(`${rid}-sol`).innerHTML = ''; _saLoadSolution(rid, srcCan, cfPci); }
  });
}

// ── Highlight des secteurs conflictuels sur la carte ─────────────────────────
let _sysHighlightedPolygons = []; // [{polygon, origStyle}]

function _clearSysHighlights() {
  _sysHighlightedPolygons.forEach(({ polygon, origStyle }) => {
    try { polygon.setStyle(origStyle); } catch (_) {}
  });
  _sysHighlightedPolygons = [];
}

function _highlightConflictSectors(siteIds, cfPci) {
  _clearSysHighlights();
  if (!map || !siteIds?.length) return;

  const bounds = [];
  siteIds.forEach(siteId => {
    const entry = siteIndex[siteId];
    if (entry) bounds.push([entry.site.lat, entry.site.lon]);

    sectorLayers.forEach(sl => {
      if (sl.site.site_id !== siteId || !sl.polygon) return;
      if (!sl.sector.cells.some(c => c.pci === cfPci)) return;
      const orig = {
        weight:      sl.polygon.options.weight      ?? 1.5,
        fillOpacity: sl.polygon.options.fillOpacity ?? 0.18,
        opacity:     sl.polygon.options.opacity     ?? 0.8,
        dashArray:   sl.polygon.options.dashArray   ?? null,
      };
      sl.polygon.setStyle({ weight: 4, fillOpacity: 0.55, opacity: 1, dashArray: null });
      sl.polygon.bringToFront();
      _sysHighlightedPolygons.push({ polygon: sl.polygon, origStyle: orig });
    });
  });

  if (bounds.length === 1) {
    map.flyTo(bounds[0], Math.max(map.getZoom(), 14), { duration: 0.8 });
  } else if (bounds.length > 1) {
    try { map.flyToBounds(L.latLngBounds(bounds), { padding: [80, 80], maxZoom: 14, duration: 0.8 }); }
    catch (_) { map.flyTo(bounds[0], 13, { duration: 0.8 }); }
  }
}
let _sysAnalysisNeedsRebuild = true; // reconstruire le DOM analyse uniquement si données changées
const _selectedPcis   = {};          // selId → pci choisi par l'utilisateur (survit aux re-renders)
const _solLoadedPanels = new Set();  // rid des panneaux solution déjà rendus dans le DOM courant
let   _solutionCache   = {};         // cacheKey → {type, data/resA/resB, reservedHash} (chargé depuis serveur)

// Charge les solutions appliquées + le cache de solutions calculées depuis le serveur.
async function loadAppliedSolutions() {
  if (!_currentProjectId) return;
  try {
    const [applRes, cacheRes] = await Promise.all([
      pFetch('GET', 'applied-solutions'),
      pFetch('GET', 'solution-cache'),
    ]);
    // Restaurer les solutions appliquées
    for (const k in appliedSolutions) delete appliedSolutions[k];
    reservedPcis.clear();
    if (applRes && applRes.ok) {
      const applData = await applRes.json();
      for (const [key, val] of Object.entries(applData.solutions || {})) {
        appliedSolutions[key] = val;
        if (val.newPci != null) {
          reservedPcis.add(val.newPci);
          const selId = `sel-${key.replace(/[^a-z0-9]/gi, '_')}`;
          _selectedPcis[selId] = val.newPci;
        }
      }
    }
    // Restaurer le cache des solutions calculées
    _solutionCache = {};
    if (cacheRes && cacheRes.ok) {
      const cacheData = await cacheRes.json();
      _solutionCache = cacheData.cache || {};
    }
    _solLoadedPanels.clear(); // DOM pas encore rendu — sera rendu depuis le cache au prochain clic
    _refreshAppliedButtons();
  } catch (_) {}
}

// Vide les solutions appliquées (appelé lors du changement de projet).
function clearAppliedSolutions() {
  for (const k in appliedSolutions) delete appliedSolutions[k];
  reservedPcis.clear();
  _sysAnalysisNeedsRebuild = true;
  for (const k in _selectedPcis) delete _selectedPcis[k];
  _solutionCache = {};
  _solLoadedPanels.clear();
  _refreshAppliedButtons();
}

// Persiste les solutions appliquées sur le serveur (fire-and-forget).
async function _persistAppliedSolutions() {
  if (!_currentProjectId) return;
  try { await pFetch('POST', 'applied-solutions', { solutions: appliedSolutions }); } catch (_) {}
}


// Persiste le cache des solutions calculées sur le serveur (fire-and-forget).
async function _persistSolutionCache() {
  if (!_currentProjectId) return;
  try { await pFetch('POST', 'solution-cache', { cache: _solutionCache }); } catch (_) {}
}

// Recalcule le panneau solution d'un groupe (bouton ↺).
function _saRefreshSolution(rid, srcCan, cfPci) {
  const solPanel     = document.getElementById(`${rid}-solution`);
  const solContainer = document.getElementById(`${rid}-sol`);
  if (!solPanel || !solContainer) return;
  // Supprimer toutes les clés de cache : ancien format + format avec règle 504
  ['r504', 'rfull'].forEach(rk => {
    delete _solutionCache[`${_solCacheKey(cfPci, srcCan)}|${rk}`];
    delete _solutionCache[`group|${cfPci}|${rk}`];
  });
  delete _solutionCache[_solCacheKey(cfPci, srcCan)];
  delete _solutionCache[`group|${cfPci}`];
  _solLoadedPanels.delete(rid);
  solContainer.innerHTML = '';
  _persistSolutionCache();
  if (!solPanel.classList.contains('hidden')) {
    _saLoadSolution(rid, srcCan, cfPci);
  }
}

function _applyConflictSolution(cfPci, targetKey, type, newPci) {
  const key   = `${cfPci}|${targetKey}`;
  const selId = `sel-${key.replace(/[^a-z0-9]/gi, '_')}`;
  if (appliedSolutions[key]) {
    if (appliedSolutions[key].newPci != null) reservedPcis.delete(appliedSolutions[key].newPci);
    delete appliedSolutions[key];
    delete _selectedPcis[selId];
  } else {
    let desc = '';
    if (type === 'pci-change')        desc = `Changer PCI ${targetKey} : ${cfPci} -> ${newPci ?? '?'}`;
    else if (type === 'remove-neighbor') {
      const p = targetKey.split('__rm__');
      desc = `Supprimer voisinage ${p[0]} <-> ${p[1] || ''}`;
    } else if (type === 'group-remove') {
      const site = targetKey.replace(/^rm\|/, '');
      desc = `Supprimer voisinage avec ${site} (PCI ${cfPci})`;
    }
    appliedSolutions[key] = { type, description: desc, newPci };
    if (newPci != null) {
      reservedPcis.add(newPci);
      _selectedPcis[selId] = newPci;
    }
    // Ne pas vider ni recalculer les panneaux — juste mettre à jour les boutons dans le DOM existant
  }
  _refreshAppliedButtons();
  _persistAppliedSolutions();
}

function _refreshAppliedButtons() {
  document.querySelectorAll('[data-appl-key]').forEach(btn => {
    const applied = !!appliedSolutions[btn.dataset.aplKey || btn.dataset.applKey];
    btn.classList.toggle('sa-appl-active', applied);
    btn.innerHTML = applied ? t('sa.applied') : t('sa.mark-applied');
  });

  // Mettre à jour l'indicateur "traité" dans chaque header de groupe PCI
  document.querySelectorAll('.sa-group[data-pci]').forEach(grpEl => {
    const pci = grpEl.dataset.pci;
    const solved = Object.keys(appliedSolutions).some(k => k.startsWith(`${pci}|`));
    const dot = document.getElementById(`${grpEl.id}-solved`);
    if (dot) dot.classList.toggle('sa-solved-active', solved);
  });

  // Griser les options alternatives dans un même groupe (symmetric : .sa-options-grid)
  document.querySelectorAll('.sa-options-grid').forEach(grid => {
    const blocks = [...grid.querySelectorAll('.sa-option-block')];
    const anyApplied = blocks.some(b => {
      const btn = b.querySelector('[data-appl-key]');
      return btn && !!appliedSolutions[btn.dataset.applKey];
    });
    blocks.forEach(b => {
      const btn = b.querySelector('[data-appl-key]');
      const applied = btn && !!appliedSolutions[btn.dataset.applKey];
      b.classList.toggle('sa-opt-greyed', anyApplied && !applied);
    });
  });

  // Griser les options alternatives dans un même bloc asymétrique (.sa-sol-action)
  document.querySelectorAll('.sa-sol-action').forEach(action => {
    const opts = [...action.querySelectorAll('.sa-sol-opt')];
    const anyApplied = opts.some(o => {
      const btn = o.querySelector('[data-appl-key]');
      return btn && !!appliedSolutions[btn.dataset.applKey];
    });
    opts.forEach(o => {
      const btn = o.querySelector('[data-appl-key]');
      const applied = btn && !!appliedSolutions[btn.dataset.applKey];
      o.classList.toggle('sa-opt-greyed', anyApplied && !applied);
    });
  });

  // Griser les options alternatives dans un groupe confusion (.sa-group-options)
  document.querySelectorAll('.sa-group-options').forEach(grpOpts => {
    const items = [...grpOpts.querySelectorAll('.sa-group-opt-item[data-opt-key]')];
    const anyApplied = items.some(it => !!appliedSolutions[it.dataset.optKey]);
    items.forEach(it => {
      const isAppl = !!appliedSolutions[it.dataset.optKey];
      it.classList.toggle('sa-opt-greyed', anyApplied && !isAppl);
    });
  });
}

// ── Sous-tab Géo / Système (inter-sites) ────────────────────────────────────
function setCFInterTab(tab) {
  cfInterTab = tab;
  document.querySelectorAll('.cf-inter-tab').forEach(b => {
    b.classList.toggle('active', b.dataset.subtab === tab);
  });
  document.getElementById('cf-panel-geo').style.display = tab === 'nb'  ? '' : 'none';
  document.getElementById('cf-panel-sys').style.display = tab === 'sys' ? '' : 'none';
  if (tab === 'nb') _loadNbPciConflicts();
  if (typeof _saveUiState === 'function') _saveUiState();
}

// ── Upload conflits système ─────────────────────────────────────────────────
async function onSysConflictFileSelect(input) {
  const file = input.files[0];
  if (!file) return;
  const info = document.getElementById('sys-conflict-loaded-info');

  const fd = new FormData();
  fd.append('file', file);
  try {
    const res  = await pFetch('POST', 'upload-system-conflicts', fd, true);
    const data = await res.json();
    if (!res.ok) {
      if (info) { info.textContent = data.detail || data.error || 'Erreur'; info.style.color = 'var(--danger)'; }
      return;
    }
    sysConflicts = [];
    sysConflictsLoaded = false;
    const r2 = await pFetch('GET', 'system-conflicts');
    const d2 = await r2.json();
    sysConflicts = d2.conflicts || [];
    sysConflictsLoaded = true;
    _sysAnalysisNeedsRebuild = true; // nouveau fichier chargé → rebuild l'analyse
    refreshSiteColors();

    if (info) { info.textContent = `${sysConflicts.length} conflits — ${file.name}`; info.style.color = 'var(--ok)'; }
    document.getElementById('cf-sys-badge').textContent = sysConflicts.length;
    document.getElementById('conflict-count-badge').textContent =
      CONFLICTS.length + sysConflicts.length;
    filterSysConflicts();
  } catch (err) {
    info.textContent = 'Erreur r&eacute;seau';
    info.style.color = 'var(--danger)';
  }
  input.value = '';
}

// ── Vue Analyse PCI ─────────────────────────────────────────────────────────

let sysView = 'list';

function setSysView(view) {
  sysView = view;
  document.querySelectorAll('.cf-sys-view-tab').forEach(b =>
    b.classList.toggle('active', b.dataset.view === view));
  document.getElementById('cf-sys-list-view').style.display    = view === 'list'    ? '' : 'none';
  document.getElementById('cf-sys-analyse-view').style.display = view === 'analyse' ? '' : 'none';
  document.getElementById('cf-sys-type-tabs').style.display    = view === 'list'    ? '' : 'none';
  if (view === 'analyse' && _sysAnalysisNeedsRebuild) renderSysAnalysis();
  if (typeof _saveUiState === 'function') _saveUiState();
}

function _haversineKmClient(lat1, lon1, lat2, lon2) {
  const R = 6371, p = Math.PI / 180;
  const a = Math.sin((lat2-lat1)*p/2)**2
          + Math.cos(lat1*p)*Math.cos(lat2*p)*Math.sin((lon2-lon1)*p/2)**2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a)) * 100) / 100;
}

function _siteDistKm(can1, can2) {
  const s1 = siteIndex[can1]?.site, s2 = siteIndex[can2]?.site;
  if (!s1 || !s2) return null;
  return _haversineKmClient(s1.lat, s1.lon, s2.lat, s2.lon);
}

// ── Helpers région ──────────────────────────────────────────────────────────

function _siteRegion(canonical) {
  return (canonical || '').split('_')[0].toUpperCase();
}

// Composantes connexes de régions : si SOU↔BAR et SOU↔SOU coexistent,
// SOU et BAR sont dans le même cluster → tout va dans "BAR-SOU"
function _getRegionClusters(grp) {
  const allRegions = new Set();
  const edges = [];
  for (const cf of grp.all) {
    const r1 = _siteRegion(cf.source_canonical);
    const r2 = _siteRegion(cf.conflict_canonical);
    if (r1) allRegions.add(r1);
    if (r2) allRegions.add(r2);
    if (r1 && r2 && r1 !== r2) edges.push([r1, r2]);
  }
  // Union-Find
  const parent = {};
  for (const r of allRegions) parent[r] = r;
  function find(x) { return parent[x] === x ? x : (parent[x] = find(parent[x])); }
  function union(x, y) { parent[find(x)] = find(y); }
  for (const [r1, r2] of edges) union(r1, r2);
  // Grouper par racine
  const map = {};
  for (const r of allRegions) {
    const root = find(r);
    if (!map[root]) map[root] = [];
    map[root].push(r);
  }
  return Object.values(map).map(regs => regs.sort()).sort((a, b) => a[0].localeCompare(b[0]));
}

function _clusterLabel(clusterRegs) {
  return clusterRegs.join('-');
}

function _filterGroupByCluster(grp, clusterRegs) {
  const regSet = new Set(clusterRegs);
  const filtered = grp.all.filter(cf =>
    regSet.has(_siteRegion(cf.source_canonical)) ||
    regSet.has(_siteRegion(cf.conflict_canonical))
  );
  return {
    pci:        grp.pci,
    all:        filtered,
    collisions: filtered.filter(cf => cf.source_pci === cf.conflict_pci),
    confusions: filtered.filter(cf => cf.source_pci !== cf.conflict_pci),
  };
}

// ── Helpers groupage ────────────────────────────────────────────────────────

function _groupByCfPci(conflicts) {
  const map = {};
  for (const cf of conflicts) {
    const pci = cf.conflict_pci;
    if (pci == null) continue;
    if (!map[pci]) map[pci] = { pci, collisions: [], confusions: [], all: [] };
    const isCol = cf.source_pci === cf.conflict_pci;
    map[pci].all.push(cf);
    if (isCol) map[pci].collisions.push(cf); else map[pci].confusions.push(cf);
  }
  return Object.values(map).sort((a, b) => b.all.length - a.all.length);
}

function _buildGroupDetails(grp) {
  const cfSiteMap = {};
  for (const cf of grp.all) {
    const can = cf.conflict_canonical; if (!can) continue;
    if (!cfSiteMap[can]) cfSiteMap[can] = { count: 0, cells: new Set() };
    cfSiteMap[can].count++;
    if (cf.conflict_cell_name) cfSiteMap[can].cells.add(cf.conflict_cell_name);
  }
  const cfSites = Object.entries(cfSiteMap)
    .sort((a, b) => b[1].count - a[1].count)
    .map(([can, info]) => ({
      canonical: can,
      count:     info.count,
      cells:     [...info.cells].sort(),
      inMap:     !!siteIndex[can],
    }));

  const colPairMap = {};
  for (const cf of grp.collisions) {
    const key = [cf.source_canonical, cf.conflict_canonical].sort().join('|');
    if (!colPairMap[key]) colPairMap[key] = {
      siteA: cf.source_canonical, cellA: cf.source_cell_name,
      siteB: cf.conflict_canonical, cellB: cf.conflict_cell_name,
      dist:  _siteDistKm(cf.source_canonical, cf.conflict_canonical),
    };
  }
  const colPairs = Object.values(colPairMap);

  const srcMap = {};
  for (const cf of grp.all) {
    const src = cf.source_canonical; if (!src) continue;
    if (!srcMap[src]) srcMap[src] = { cellDetails: {}, dates: [] };
    const cell = cf.source_cell_name;
    if (cell) {
      if (!srcMap[src].cellDetails[cell])
        srcMap[src].cellDetails[cell] = { sourcePcis: new Set(), cfSites: new Set() };
      if (cf.source_pci != null) srcMap[src].cellDetails[cell].sourcePcis.add(cf.source_pci);
      if (cf.conflict_canonical) srcMap[src].cellDetails[cell].cfSites.add(cf.conflict_canonical);
    }
    if (cf.date) srcMap[src].dates.push(cf.date);
  }

  const allDates = grp.all.map(c => c.date).filter(Boolean).sort().reverse();
  const latestDate = allDates[0]?.split(' ')[0] || '&mdash;';

  return { cfSites, colPairs, srcMap, latestDate };
}

// ── Builders HTML résumé (réutilisables par région) ──────────────────────────

function _buildCausesHtml(cfSites, grp, colPairs) {
  return cfSites.map((cs, i) => {
    const distFromFirst = (i > 0 && cfSites[0].inMap && cs.inMap)
      ? _siteDistKm(cfSites[0].canonical, cs.canonical) : null;
    const pct = Math.round(cs.count / grp.all.length * 100);
    const isCollider = colPairs.some(p => p.siteA === cs.canonical || p.siteB === cs.canonical);
    return `<div class="sa-cause-item">
      <div class="sa-cause-header">
        <span class="sa-cause-rank">${i+1}.</span>
        <strong>${escHtml(cs.canonical)}</strong>
        ${!cs.inMap ? `<span class="sa-offmap">${t('sa.off-map')}</span>` : ''}
        ${isCollider
          ? `<span class="sa-cause-tag collision">${t('sa.tag-collision')}</span>`
          : (i===0 ? `<span class="sa-cause-tag primary">${t('sa.tag-primary')}</span>` : `<span class="sa-cause-tag secondary">${t('sa.tag-secondary')}</span>`)}
        <span class="sa-cause-stat">${cs.count} conflits (${pct}%)</span>
        ${distFromFirst !== null
          ? `<span class="sa-cause-dist">&harr; ${escHtml(cfSites[0].canonical)} : <strong>${distFromFirst} km</strong></span>`
          : ''}
      </div>
      ${cs.cells.length
        ? `<div class="sa-cause-cells">${t('sa.sectors-lbl')}${cs.cells.map(c=>`<span class="sa-cell-chip">${escHtml(c)}</span>`).join('')}</div>`
        : ''}
    </div>`;
  }).join('');
}

let _activeColVisKey = null;

function _showColLine(siteA, siteB, cfPci) {
  const key = `${siteA}|${siteB}|${cfPci}`;
  if (_activeColVisKey === key) {
    clearNeighborLines();
    _activeColVisKey = null;
    return;
  }
  _activeColVisKey = key;
  _drawSysDirectLine(siteA, siteB, cfPci);
}

function _buildColHtml(colPairs, cfPci) {
  return colPairs.map(col =>
    `<div class="sa-collision-block">
      <div class="sa-col-r1">
        <strong>${escHtml(col.siteA)}</strong> &harr; <strong>${escHtml(col.siteB)}</strong>
        ${col.dist !== null ? `&mdash; <strong>${col.dist}&nbsp;km</strong>` : ''}
        <span class="sa-src-map-btn" onclick="_showColLine('${escJsAttr(col.siteA)}','${escJsAttr(col.siteB)}',${cfPci})" title="Visualiser sur la carte">&#8599;</span>
      </div>
      ${col.cellA || col.cellB ? `<div class="sa-cause-cells">
        <span class="sa-cell-chip">${escHtml(col.cellA||'?')}</span> &harr; <span class="sa-cell-chip">${escHtml(col.cellB||'?')}</span>
      </div>` : ''}
    </div>`
  ).join('');
}

function _buildSrcHtml(srcMap, cfPci) {
  return Object.entries(srcMap).map(([src, info]) => {
    const cellEntries = Object.entries(info.cellDetails);
    const lastDate    = info.dates.sort().reverse()[0]?.split(' ')[0] || '';
    const inMap       = !!siteIndex[src];
    const itemId      = `sa-src-${src.replace(/[^a-zA-Z0-9]/g,'_')}-${cfPci}`;

    const cellRowsHtml = cellEntries.map(([cell, det]) =>
      `<div class="sa-src-cell-row">
        <span class="sa-cell-chip">${escHtml(cell)}</span>
        <span class="sa-src-pci">PCI src : ${[...det.sourcePcis].join(', ')}</span>
        <span class="sa-src-cf">cf : ${escHtml([...det.cfSites].join(', '))}</span>
      </div>`
    ).join('');

    return `<div class="sa-src-item">
      <div class="sa-src-acc-hdr" onclick="_saSrcToggle('${itemId}')">
        <span class="sa-src-acc-caret" id="${itemId}-caret">▶</span>
        <span class="sa-src-acc-name">${escHtml(src)}</span>
        ${inMap ? `<span class="sa-src-map-btn" onclick="event.stopPropagation();_showSrcConflictLines('${escJsAttr(src)}',${cfPci})" title="Voir sur la carte">&#8599;</span>` : ''}
        <span class="sa-src-acc-count">${cellEntries.length}&nbsp;cell.</span>
        ${lastDate ? `<span class="sa-src-acc-date">${lastDate}</span>` : ''}
      </div>
      <div class="sa-src-acc-body" id="${itemId}-body">${cellRowsHtml}</div>
    </div>`;
  }).join('');
}

function _saSrcToggle(id) {
  const body  = document.getElementById(`${id}-body`);
  const caret = document.getElementById(`${id}-caret`);
  if (!body) return;
  const open = body.classList.toggle('open');
  if (caret) caret.textContent = open ? '▼' : '▶';
}

// ── Render analyse PCI avec régions ─────────────────────────────────────────

function renderSysAnalysis() {
  const panel  = document.getElementById('sys-analysis-panel');
  const groups = _groupByCfPci(sysConflicts);
  if (!groups.length) {
    _sysAnalysisNeedsRebuild = false;
    panel.innerHTML = `<div style="padding:14px 12px;font-size:11px;color:var(--muted)">${t('sa.no-file')}</div>`;
    return;
  }

  _sysAnalysisNeedsRebuild = false;
  panel.innerHTML = _renderSysAnalysisGroups(groups);
  _applySysAnalysisFilter();
  // Resynchroniser les indicateurs ✓ avec appliedSolutions (déjà chargé depuis le
  // serveur) — sinon les dots restent inactifs jusqu'au prochain clic sur "Solution".
  _refreshAppliedButtons();
}

let sysAnalyseSearchQuery = '';

function filterSysAnalysis() {
  sysAnalyseSearchQuery = (document.getElementById('sys-analyse-search')?.value || '').trim().toLowerCase();
  _applySysAnalysisFilter();
}

function _applySysAnalysisFilter() {
  const panel = document.getElementById('sys-analysis-panel');
  if (!panel) return;
  const groups = panel.querySelectorAll('.sa-group');
  let anyVisible = false;
  groups.forEach(g => {
    const pci   = (g.dataset.pci   || '').toLowerCase();
    const sites = (g.dataset.sites || '');
    const match = !sysAnalyseSearchQuery || pci.includes(sysAnalyseSearchQuery) || sites.includes(sysAnalyseSearchQuery);
    g.style.display = match ? '' : 'none';
    if (match) anyVisible = true;
  });
  let emptyMsg = panel.querySelector('.sa-search-empty');
  if (!anyVisible && groups.length) {
    if (!emptyMsg) {
      emptyMsg = document.createElement('div');
      emptyMsg.className = 'sa-search-empty';
      emptyMsg.style.cssText = 'padding:14px 12px;font-size:11px;color:var(--muted)';
      emptyMsg.textContent = t('sa.no-filter');
      panel.appendChild(emptyMsg);
    }
    emptyMsg.style.display = '';
  } else if (emptyMsg) {
    emptyMsg.style.display = 'none';
  }
}

function _renderSysAnalysisGroups(groups) {
  return groups.map((grp, gi) => {
    const gid     = `sa-g-${gi}`;
    const clusters = _getRegionClusters(grp);
    const { latestDate } = _buildGroupDetails(grp);

    const chips = [
      grp.collisions.length ? `<span class="sa-count-chip sa-count-collision">${grp.collisions.length} Collision${grp.collisions.length>1?'s':''}</span>` : '',
      grp.confusions.length ? `<span class="sa-count-chip sa-count-confusion">${grp.confusions.length} Confusion${grp.confusions.length>1?'s':''}</span>` : '',
    ].filter(Boolean).join('');

    // Mini chips clusters dans le header
    const regionChips = clusters.map(c =>
      `<span class="sa-reg-mini">${_clusterLabel(c)}</span>`
    ).join('');

    // Onglets clusters (seulement si > 1 cluster)
    const regionTabsHtml = clusters.length > 1
      ? `<div class="sa-region-tabs" id="${gid}-rtabs">
          ${clusters.map((c, ci) => {
            const label  = _clusterLabel(c);
            const regSet = new Set(c);
            const rCount = grp.all.filter(cf =>
              regSet.has(_siteRegion(cf.source_canonical)) ||
              regSet.has(_siteRegion(cf.conflict_canonical))
            ).length;
            return `<button class="sa-region-tab${ci === 0 ? ' active' : ''}" data-region="${label}"
                     onclick="_saRegionTab('${gid}','${label}')">
              ${label}<span class="sa-region-count">${rCount}</span>
            </button>`;
          }).join('')}
        </div>`
      : (clusters.length === 1 ? `<div class="sa-single-region-label">${_clusterLabel(clusters[0])}</div>` : '');

    // Panneaux par cluster
    const regionPanelsHtml = clusters.map((clusterRegs, ci) => {
      const r       = _clusterLabel(clusterRegs);
      const rid     = `${gid}-rp-${r}`;
      const rGrp    = _filterGroupByCluster(grp, clusterRegs);
      const rDetails  = _buildGroupDetails(rGrp);
      const rSources  = Object.keys(rDetails.srcMap);
      const rSrcFirst = rSources[0] || '';

      const causesHtml = _buildCausesHtml(rDetails.cfSites, rGrp, rDetails.colPairs);
      const colHtml    = _buildColHtml(rDetails.colPairs, grp.pci);
      const srcHtml    = _buildSrcHtml(rDetails.srcMap, grp.pci);

      // Bilan général en tête du panneau
      const rcCluster = _rootCauseClient(rGrp);
      const cfSiteIds  = rDetails.cfSites.map(s => s.canonical);
      const bilanHtml = `<div class="sa-bilan">
        <div class="sa-bilan-title">${t('sa.bilan-title')} <strong>${r}</strong></div>
        <div class="sa-bilan-stats">
          <span class="sa-bilan-stat"><strong>${rGrp.all.length}</strong> conflits</span>
          <span class="sa-bilan-sep">&middot;</span>
          <span class="sa-bilan-stat"><strong>${rGrp.collisions.length}</strong> collision${rGrp.collisions.length!==1?'s':''}</span>
          <span class="sa-bilan-sep">&middot;</span>
          <span class="sa-bilan-stat"><strong>${rGrp.confusions.length}</strong> confusion${rGrp.confusions.length!==1?'s':''}</span>
          <span class="sa-bilan-sep">&middot;</span>
          <span class="sa-bilan-stat"><strong>${rSources.length}</strong> site${rSources.length!==1?'s':''} source${rSources.length!==1?'s':''}</span>
        </div>
      </div>`;

      return `<div class="sa-region-panel${ci > 0 ? ' hidden' : ''}" id="${rid}">
        <div class="sa-inner-tabs">
          <button class="sa-inner-tab active" onclick="_saTab('${rid}','resume')">${t('sa.tab-resume')}</button>
          <button class="sa-inner-tab"        onclick="_saTab('${rid}','solution')">${t('sa.tab-solution')}</button>
          <button class="sa-carte-btn"
            data-cf-sites='${JSON.stringify(cfSiteIds)}'
            data-src-sites='${JSON.stringify(rSources)}'
            onclick="event.stopPropagation();_drawGroupAllLines(JSON.parse(this.dataset.cfSites),JSON.parse(this.dataset.srcSites),${grp.pci},this)"
            title="Afficher tous les sites sur la carte">&#9673;</button>
          <button class="sa-refresh-btn" title="Recalculer les propositions"
                  onclick="event.stopPropagation();_saRefreshSolution('${rid}','${rSrcFirst}',${grp.pci})">&#8635;</button>
        </div>

        <div class="sa-tab-panel" id="${rid}-resume">
          ${bilanHtml}
          <div class="sa-section-title">${t('sa.sites-with-pci', {pci: grp.pci, n: rDetails.cfSites.length})}</div>
          <div class="sa-causes-list">${causesHtml}</div>

          ${colHtml ? `<div class="sa-section-title" style="margin-top:8px">${t('sa.direct-col')}</div>${colHtml}` : ''}

          <div class="sa-section-title" style="margin-top:8px">
            ${t('sa.sources-title', {n: rSources.length})}
            <span style="font-weight:400;color:var(--muted)"> &mdash; ${rGrp.all.length} conflits &middot; dernier : ${rDetails.latestDate}</span>
          </div>
          <div class="sa-src-list">${srcHtml}</div>
        </div>

        <div class="sa-tab-panel hidden" id="${rid}-solution"
             data-src-can="${rSrcFirst}" data-cf-pci="${grp.pci}">
          <div id="${rid}-sol"></div>
        </div>
      </div>`;
    }).join('');

    const siteSet = new Set();
    grp.all.forEach(cf => {
      if (cf.source_canonical)   siteSet.add(cf.source_canonical.toLowerCase());
      if (cf.conflict_canonical) siteSet.add(cf.conflict_canonical.toLowerCase());
    });

    return `<div class="sa-group" id="${gid}" data-pci="${grp.pci}" data-sites="${[...siteSet].join(' ')}">
      <div class="sa-group-header" onclick="_saToggle('${gid}')">
        <div class="sa-hdr-r1">
          <span class="sa-caret" id="${gid}-arrow">▶</span>
          <span class="sa-pci-label">PCI&nbsp;${grp.pci}</span>
          <span class="sa-solved-dot" id="${gid}-solved" title="Solution appliquée">✓</span>
          <span class="sa-date-info">${latestDate}</span>
        </div>
        <div class="sa-hdr-r2">
          ${chips}
          ${regionChips ? `<span class="sa-region-mini-wrap">${regionChips}</span>` : ''}
        </div>
      </div>
      <div class="sa-group-body" id="${gid}-body">
        ${regionTabsHtml}
        ${regionPanelsHtml}
      </div>
    </div>`;
  }).join('');
}

function _saToggle(gid) {
  const body  = document.getElementById(`${gid}-body`);
  const arrow = document.getElementById(`${gid}-arrow`);
  const grp   = document.getElementById(gid);
  const open  = body.classList.toggle('open');
  arrow.classList.toggle('open', open);
  if (grp) grp.classList.toggle('sa-open', open);

  if (open && grp) {
    const cfPci   = parseInt(grp.dataset.pci, 10);
    const siteIds = (grp.dataset.sites || '').split(' ').filter(Boolean);
    _highlightConflictSectors(siteIds, cfPci);
  } else {
    _clearSysHighlights();
    if (typeof _clearNeighborHighlights === 'function') _clearNeighborHighlights();
    if (typeof clearNeighborLines      === 'function') clearNeighborLines();
    _activeColVisKey = null;
  }
}

function _saTab(rid, tab) {
  document.querySelectorAll(`#${rid} .sa-inner-tab`).forEach((b, i) =>
    b.classList.toggle('active', i === (tab === 'resume' ? 0 : 1)));
  document.getElementById(`${rid}-resume`).classList.toggle('hidden', tab !== 'resume');
  const solPanel = document.getElementById(`${rid}-solution`);
  solPanel.classList.toggle('hidden', tab !== 'solution');
  if (tab === 'solution' && !_solLoadedPanels.has(rid)) {
    const srcCan = solPanel.dataset.srcCan || '';
    const cfPci  = parseInt(solPanel.dataset.cfPci, 10);
    _saLoadSolution(rid, srcCan, cfPci);
  }
}

function _saRegionTab(gid, region) {
  document.querySelectorAll(`#${gid}-body .sa-region-tab`).forEach(b =>
    b.classList.toggle('active', b.dataset.region === region));
  document.querySelectorAll(`#${gid}-body .sa-region-panel`).forEach(p =>
    p.classList.toggle('hidden', p.id !== `${gid}-rp-${region}`));
}

// ── Redirection liste → analyse ─────────────────────────────────────────────

function _jumpToAnalysis(cfPci, srcCan, cfCan) {
  setSysView('analyse');
  // Trouver le cluster auquel appartient srcCan ou cfCan pour ce PCI
  const grp = _groupByCfPci(sysConflicts).find(g => g.pci === cfPci);
  let clusterLabel = null;
  if (grp) {
    const r1 = _siteRegion(srcCan);
    const r2 = _siteRegion(cfCan || '');
    const clusters = _getRegionClusters(grp);
    const match = clusters.find(c => c.includes(r1) || (r2 && c.includes(r2)));
    if (match) clusterLabel = _clusterLabel(match);
  }
  setTimeout(() => {
    const grpEl = document.querySelector(`.sa-group[data-pci="${cfPci}"]`);
    if (!grpEl) return;
    const gid  = grpEl.id;
    const body = document.getElementById(`${gid}-body`);
    if (body && !body.classList.contains('open')) _saToggle(gid);
    if (clusterLabel) {
      const regionTab = document.querySelector(`#${gid}-body .sa-region-tab[data-region="${clusterLabel}"]`);
      if (regionTab) _saRegionTab(gid, clusterLabel);
    }
    setTimeout(() => grpEl.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  }, 150);
}

// ── Chargement solution ─────────────────────────────────────────────────────

// Clé de cache pour un panneau solution.
function _solCacheKey(cfPci, srcCan) { return `${cfPci}|${srcCan}`; }

// Render depuis une entrée de cache (données calculées par le serveur, pas de nouvel appel API).
function _saRenderFromCache(container, cfPci, cached) {
  const grp = _groupByCfPci(sysConflicts).find(g => g.pci === cfPci);
  const { cfSites, colPairs, srcMap } = grp
    ? _buildGroupDetails(grp) : { cfSites: [], colPairs: [], srcMap: {} };
  const totalSrc = Object.keys(srcMap).length;

  if (cached.type === 'symmetric') {
    _saRenderSymmetricCollision(container, cfPci,
      cached.siteA,
      cfSites.find(s => s.canonical === cached.siteA) || { canonical: cached.siteA, count: 0, cells: [], inMap: false },
      cached.resA,
      cached.siteB,
      cfSites.find(s => s.canonical === cached.siteB) || { canonical: cached.siteB, count: 0, cells: [], inMap: false },
      cached.resB,
      colPairs, totalSrc, grp?.all?.length ?? 0);
  } else if (cached.type === 'group') {
    _saRenderGroupSolution(container, cached.data);
  } else {
    _saRenderSolution(container, cached.data, totalSrc);
  }
}

// Retourne les champs pci_min/pci_max à inclure dans les appels API selon la règle 504
function _cfPciRangePayload() {
  return _cfRule504 ? {} : { pci_min: 0, pci_max: 1007 };
}

async function _saLoadSolution(rid, srcCan, cfPci) {
  const container = document.getElementById(`${rid}-sol`);
  if (!container) return;

  const grp = _groupByCfPci(sysConflicts).find(g => g.pci === cfPci);
  const { cfSites, colPairs, srcMap } = grp
    ? _buildGroupDetails(grp) : { cfSites: [], colPairs: [], srcMap: {} };
  const totalSrc = Object.keys(srcMap).length;

  const isSymmetric = colPairs.length > 0 && cfSites.length >= 2 &&
    cfSites.slice(0, 2).every(s => colPairs.some(p => p.siteA === s.canonical || p.siteB === s.canonical));

  // Clé de cache : inclut l'état de la règle 504 pour éviter les conflits de cache
  const ruleKey  = _cfRule504 ? 'r504' : 'rfull';
  const cacheKey = isSymmetric ? `${_solCacheKey(cfPci, srcCan)}|${ruleKey}` : `group|${cfPci}|${ruleKey}`;

  // ── Cache hit : afficher directement sans appel API ───────────────────────
  if (_solutionCache[cacheKey]) {
    _saRenderFromCache(container, cfPci, _solutionCache[cacheKey]);
    _solLoadedPanels.add(rid);
    _refreshAppliedButtons();
    return;
  }

  // ── Cache miss : calculer côté serveur puis sauvegarder ───────────────────
  container.innerHTML = `<div class="sa-sol-loading">${t('sa.loading')}</div>`;

  const rangePayload = _cfPciRangePayload();

  try {
    if (isSymmetric) {
      const [siteA, siteB] = [cfSites[0].canonical, cfSites[1].canonical];
      const _rsvd = [...reservedPcis];
      const [resA, resB] = await Promise.all([
        pFetch('POST', 'pci-options', { site_id: siteA, current_pci: cfPci, threshold_km: _getRecoThresholdKm(), reserved_pcis: _rsvd, ...rangePayload }).then(r => r.json()),
        pFetch('POST', 'pci-options', { site_id: siteB, current_pci: cfPci, threshold_km: _getRecoThresholdKm(), reserved_pcis: _rsvd, ...rangePayload }).then(r => r.json()),
      ]);
      if (reservedPcis.size) {
        resA.options = (resA.options || []).filter(o => !reservedPcis.has(o.pci));
        resB.options = (resB.options || []).filter(o => !reservedPcis.has(o.pci));
      }
      _saRenderSymmetricCollision(container, cfPci, siteA, cfSites[0], resA,
                                                    siteB, cfSites[1], resB,
                                                    colPairs, totalSrc, grp?.all?.length ?? 0);
      _solutionCache[cacheKey] = { type: 'symmetric', siteA, siteB, resA, resB };
    } else {
      // Confusion : solution globale au niveau du groupe PCI (pas par site source)
      const res  = await pFetch('POST', 'sys-conflict-recommendations', {
        conflict_pci:  cfPci,
        threshold_km:  _getRecoThresholdKm(),
        reserved_pcis: [...reservedPcis],
        ...rangePayload,
      });
      const data = await res.json();
      if (reservedPcis.size) {
        (data.options || []).forEach(opt => {
          if (opt.pci_options)
            opt.pci_options = opt.pci_options.filter(o => !reservedPcis.has(o.pci));
        });
      }
      _saRenderGroupSolution(container, data);
      _solutionCache[cacheKey] = { type: 'group', data };
    }
    _solLoadedPanels.add(rid);
    _refreshAppliedButtons();
    _persistSolutionCache(); // sauvegarder en DB (fire-and-forget)
  } catch (err) {
    container.innerHTML = `<div style="color:var(--danger);font-size:10px">${err.message}</div>`;
    _solLoadedPanels.add(rid);
  }
}

// ── Refresh solutions après changement de seuil ──────────────────────────────
function _sysThresholdRefresh() {
  if (typeof _clearNeighborHighlights === 'function') _clearNeighborHighlights();
  // Réinitialiser tous les choix appliqués + tout le cache → recalcul complet
  for (const k in appliedSolutions) delete appliedSolutions[k];
  reservedPcis.clear();
  for (const k in _selectedPcis) delete _selectedPcis[k];
  _solutionCache = {};
  _solLoadedPanels.clear();
  document.querySelectorAll('[id$="-sol"]').forEach(el => { el.innerHTML = ''; });
  _refreshAppliedButtons(); // remet à jour les indicateurs ✓ dans les headers
  _persistAppliedSolutions();
  _persistSolutionCache();
  // Si un panneau solution est actuellement visible, le recalculer immédiatement
  document.querySelectorAll('.sa-tab-panel[id$="-solution"]:not(.hidden)').forEach(panel => {
    const rid    = panel.id.replace('-solution', '');
    const srcCan = panel.dataset.srcCan || '';
    const cfPci  = parseInt(panel.dataset.cfPci, 10);
    if (cfPci) _saLoadSolution(rid, srcCan, cfPci);
  });
  const btn = document.getElementById('sys-threshold-refresh-btn');
  if (btn) { btn.classList.add('spinning'); setTimeout(() => btn.classList.remove('spinning'), 700); }
}

function _pciSelect(options, selectId) {
  if (!options?.length)
    return `<span class="sa-no-candidates">${t('sa.no-candidates')}</span>`;
  const saved = _selectedPcis[selectId];
  const opts = options.map(p => {
    const dist = p.min_dist_km ? `${p.min_dist_km} km` : 'libre';
    const site = p.using_site  ? ` — ${p.using_site}` : '';
    const alt  = p.from_fallback ? ' ⚠' : '';
    const tip  = p.reason || '';
    const sel  = (saved != null && p.pci === saved) ? ' selected' : '';
    return `<option value="${p.pci}"${sel} title="${tip}">${p.pci}${alt} (${dist}${site})</option>`;
  }).join('');
  return `<select class="sa-pci-select" id="${selectId}"
          onchange="_selectedPcis['${selectId}']=parseInt(this.value)">${opts}</select>`;
}

// ── Sélecteur multi-modulo (3 lignes, une par modulo) ────────────────────────
function _pciMultiModSelect(optsByMod, primaryMod, baseKey) {
  const safe = s => s.replace(/[^a-z0-9]/gi, '_');
  const pickerId = `picker-${safe(baseKey)}`;
  const mods = [primaryMod, ...[0, 1, 2].filter(m => m !== primaryMod)];

  const primaryOpts = optsByMod[primaryMod] || optsByMod[String(primaryMod)] || [];
  const initPci     = primaryOpts[0]?.pci ?? '';
  const MOD_COL     = ['#3498db', '#2ecc71', '#e67e22'];

  let rows = '';
  mods.forEach((mod, idx) => {
    const opts  = optsByMod[mod] || optsByMod[String(mod)] || [];
    const selId = `sel-${safe(baseKey)}-m${mod}`;
    const isPrimary = mod === primaryMod;
    const isActive  = idx === 0;
    const col  = MOD_COL[mod] ?? '#7E8EA8';
    const icon = isPrimary
      ? `<span class="sa-mod-dot" style="color:${col}">&#9733;</span>`
      : `<span class="sa-mod-dot" style="color:${col}">&#9679;</span>`;
    const label = `${icon} Mod <strong>${mod}</strong>`;

    if (!opts.length) {
      rows += `<div class="sa-mod-row${isActive ? ' sa-mod-active' : ''}">
        <span class="sa-mod-lbl">${label}</span>
        <span class="sa-no-candidates">${t('sa.no-candidates')}</span>
      </div>`;
      return;
    }

    const saved     = _selectedPcis[selId];
    const optsHtml  = opts.map((p, pi) => {
      const dist = p.min_dist_km != null ? `${p.min_dist_km} km` : 'libre';
      const site = p.using_site  ? ` — ${p.using_site}` : '';
      const warn = p.from_fallback ? ' ⚠' : '';
      const tip  = p.reason || '';
      const isSel = saved !== undefined ? p.pci === saved : pi === 0;
      return `<option value="${p.pci}"${isSel ? ' selected' : ''} title="${tip}">${p.pci}${warn} (${dist}${site})</option>`;
    }).join('');

    rows += `<div class="sa-mod-row${isActive ? ' sa-mod-active' : ''}" data-selid="${selId}"
               onclick="_saPickerRowClick('${pickerId}',this)">
      <span class="sa-mod-lbl">${label}</span>
      <select id="${selId}" class="sa-pci-select"
              onchange="_saPickerSelectChange('${pickerId}',this)"
              onclick="event.stopPropagation()">${optsHtml}</select>
    </div>`;
  });

  return `<div class="sa-mod-picker" id="${pickerId}" data-sel-pci="${initPci}">${rows}</div>`;
}

function _saPickerRowClick(pickerId, rowEl) {
  const picker = document.getElementById(pickerId);
  if (!picker) return;
  picker.querySelectorAll('.sa-mod-row').forEach(r => r.classList.remove('sa-mod-active'));
  rowEl.classList.add('sa-mod-active');
  const sel = document.getElementById(rowEl.dataset.selid);
  if (sel) {
    picker.dataset.selPci = sel.value;
    _selectedPcis[sel.id] = parseInt(sel.value);
  }
}

function _saPickerSelectChange(pickerId, selectEl) {
  const picker = document.getElementById(pickerId);
  if (!picker) return;
  picker.dataset.selPci = selectEl.value;
  _selectedPcis[selectEl.id] = parseInt(selectEl.value);
  const row = selectEl.closest('.sa-mod-row');
  if (row) {
    picker.querySelectorAll('.sa-mod-row').forEach(r => r.classList.remove('sa-mod-active'));
    row.classList.add('sa-mod-active');
  }
}

function _pciChips(options) {
  if (!options?.length)
    return `<span class="sa-no-candidates">${t('sa.no-candidates')}</span>`;
  return options.map(p => {
    const dist = p.min_dist_km ? ` (${p.min_dist_km} km)` : ' (libre)';
    const site = p.using_site  ? `<span class="sa-chip-site">${p.using_site}</span>` : '';
    const alt  = p.from_fallback ? `<span class="sa-fallback-tag">alt</span>` : '';
    const tip  = p.reason || '';
    return `<span class="sys-reco-pci-chip" title="${tip}">${p.pci}${dist}${site}${alt}</span>`;
  }).join(' ');
}

function _pciArrow(top) {
  return top
    ? `&rarr; <strong style="color:var(--ok)">${top.pci}</strong>`
    : `<span class="sa-no-candidates">${t('sa.no-pci')}</span>`;
}

const _DEFAULT_THRESHOLD_KM = 8;
function _thresholdLabel() {
  const v = _getRecoThresholdKm() ?? _DEFAULT_THRESHOLD_KM;
  return `<span class="sa-threshold-pill">rayon&nbsp;${v}&nbsp;km</span>`;
}

function _siteSectorCellsInfo(siteId, pci) {
  const site = siteIndex[siteId]?.site;
  if (!site || pci == null) return { inline: '', detail: '' };
  const matches = [];
  site.sectors.forEach(sec => {
    const cells = sec.cells.filter(c => c.pci === pci);
    if (cells.length) matches.push({ sec, cells });
  });
  if (!matches.length) return { inline: '', detail: '' };
  const inline = '&thinsp;&mdash;&thinsp;secteur ' + matches.map(m => `<strong>${m.sec.label}</strong>`).join(', ');
  const detail = `<div class="sa-sector-cells-block">${matches.map(({ sec, cells }) => {
    const genTag  = sec.generation === 'NR'
      ? '<span class="intra-gen-badge intra-gen-nr">5G</span>'
      : '<span class="intra-gen-badge intra-gen-lte">4G</span>';
    const az      = sec.azimuth != null ? `<span class="sa-az-tag">Az&nbsp;${sec.azimuth}&deg;</span>` : '';
    const chips   = cells.map(c => `<span class="sa-cell-chip">${c.name}</span>`).join(' ');
    return `<span class="sa-sec-info-row"><strong>${sec.label}</strong>${genTag}${az}${chips}</span>`;
  }).join('')}</div>`;
  return { inline, detail };
}

function _siteOptimBadges(siteId, cfPci) {
  const site = siteIndex[siteId]?.site;
  if (!site) return '';
  const hasPci = site.sectors.some(s => s.status === 'intra' || s.status === 'warn_pci');
  // Modulo : uniquement si le secteur porteur du cfPci a lui-même un conflit modulo
  const hasMod = cfPci != null
    ? site.sectors.some(sec => sec.cells.some(c => c.pci === cfPci) && !!sec.has_modulo_conflict)
    : !!site.has_modulo_conflict;
  const sid = siteId.replace(/'/g, "\\'");
  return (hasPci ? `<button class="sa-optim-badge sa-optim-pci" onclick="event.stopPropagation();_goToSiteOptim('${sid}','pci')" title="Voir dans Optimisation PCI">&#9888;&nbsp;Optim&nbsp;PCI</button>` : '')
       + (hasMod ? `<button class="sa-optim-badge sa-optim-mod" onclick="event.stopPropagation();_goToSiteOptim('${sid}','modulo')" title="Voir dans Optimisation modulo">&#9888;&nbsp;Optim&nbsp;modulo</button>` : '');
}

function _saRenderSymmetricCollision(container, cfPci, siteA, infoA, resA,
                                                   siteB, infoB, resB,
                                                   colPairs, totalSrc, totalConflicts) {
  const primaryMod = cfPci % 3;
  const optsByModA = resA.options_by_mod || { [primaryMod]: resA.options || [] };
  const optsByModB = resB.options_by_mod || { [primaryMod]: resB.options || [] };
  const topA = (optsByModA[primaryMod] || optsByModA[String(primaryMod)] || [])[0];
  const topB = (optsByModB[primaryMod] || optsByModB[String(primaryMod)] || [])[0];
  const col  = colPairs[0];
  const dist = col ? _siteDistKm(siteA, siteB) : null;

  const optionBlock = (site, info, optsByMod, top, label) => {
    const resolves  = totalConflicts;
    const applKey   = `${cfPci}|${site}`;
    const isApplied = !!appliedSolutions[applKey];
    const hasTop    = !!top;
    const pickerId  = `picker-${applKey.replace(/[^a-z0-9]/gi,'_')}`;
    const { inline: secIn, detail: secDetail } = _siteSectorCellsInfo(site, cfPci);
    return `<div class="sa-option-block">
      <div class="sa-option-label">
        ${label}${_siteOptimBadges(site, cfPci)}
      </div>
      <div class="sa-option-title"><strong>${escHtml(site)}</strong></div>
      ${secDetail}
      <div class="sa-pci-change-line"><strong>${cfPci}</strong> ${_pciArrow(top)}</div>
      <div class="sa-cand-hdr">${t('sa.candidates')}${_thresholdLabel()}</div>
      ${_pciMultiModSelect(optsByMod, primaryMod, applKey)}
      ${hasTop ? `
      <div class="sa-option-impact">${t('sa.resolves', {n: resolves, src: totalSrc})}</div>
      <button class="sa-appl-btn${isApplied ? ' sa-appl-active' : ''}"
              data-appl-key="${escHtml(applKey)}"
              onclick="_applyConflictSolution(${cfPci},'${escJsAttr(site)}','pci-change',parseInt(document.getElementById('${pickerId}').dataset.selPci))">
        ${isApplied ? t('sa.applied') : t('sa.mark-applied')}
      </button>` : ''}
    </div>`;
  };

  const recB = infoA.count >= infoB.count;

  container.innerHTML = `
    <div class="sa-collision-plan-header">
      <span>Collision directe <strong>${escHtml(siteA)}</strong> &harr; <strong>${escHtml(siteB)}</strong>
      ${dist !== null ? `&mdash; <strong>${dist} km</strong>` : ''}
      &nbsp;|&nbsp; ${t('sa.choose-opt')}</span>
    </div>
    <div class="sa-options-grid">
      ${optionBlock(siteA, infoA, optsByModA, topA, 'Option A')}
      ${optionBlock(siteB, infoB, optsByModB, topB, 'Option B')}
    </div>`;
}

// ── Rendu solution groupe (confusion) ────────────────────────────────────────
function _saRenderGroupSolution(container, data) {
  if (data.error) { container.innerHTML = `<div style="color:var(--danger)">${data.error}</div>`; return; }

  const cfPci = data.conflict_pci;
  const opts  = data.options || [];
  const nSrc  = data.n_source_sites ?? 0;

  const feasibleRm   = opts
    .filter(o => o.remove_option?.feasible)
    .sort((a, b) => (b.remove_option?.distance_km ?? 0) - (a.remove_option?.distance_km ?? 0));
  const infeasibleRm = opts.filter(o => !o.remove_option?.feasible);

  let labelIdx = 0;
  let html = `<div class="sa-group-options">
    <div class="sa-sol-plan-hdr">
      PCI&nbsp;<strong>${cfPci}</strong> &mdash;
      ${nSrc} ${nSrc > 1 ? t('sa.n-src-n') : t('sa.n-src-1')}
      &mdash; choisir <strong>une</strong> option&nbsp;:
    </div>`;

  // ── 1. Suppressions de voisinage faisables (en premier) ──────────────────
  feasibleRm.forEach(opt => {
    const label     = String.fromCharCode(65 + labelIdx++);
    const rm        = opt.remove_option;
    const rmKey     = `rm|${opt.site}`;
    const rmApplKey = `${cfPci}|${rmKey}`;
    const rmAppl    = !!appliedSolutions[rmApplKey];
    const interCnt  = rm.intermediate_sites?.length || 0;

    html += `<div class="sa-group-opt-item" data-opt-key="${escHtml(rmApplKey)}">
      <div class="sa-sol-opt">
        <span class="sa-sol-opt-label">
            Option ${label} &mdash; ${t('sa.opt-remove')} <strong>${escHtml(opt.site)}</strong>
            ${opt.is_root_cause ? `<span class="sa-rc-badge">${t('sa.rc-badge')}</span>` : ''}
            <span class="sa-muted-chip">${opt.appearances}&nbsp;conflit${opt.appearances>1?'s':''}</span>
            ${_siteOptimBadges(opt.site, cfPci)}
          </span><br>
          ${t('sa.distance', {d: rm.distance_km})}
          &mdash; ${t('sa.intermediate', {n: interCnt, s: interCnt!==1?'s':''})}
          ${interCnt ? `<button class="sa-neighbors-btn" title="Afficher sur la carte"
            data-sites='${JSON.stringify(rm.intermediate_sites.map(s=>s.site_id))}'
            onclick="highlightNeighborSites(JSON.parse(this.dataset.sites),this)">
            &#9679; ${t('sa.voisins-btn')} ${escHtml(rm.intermediate_sites.map(s=>s.site_id).join(', '))}
          </button>` : ''}
          <br><button class="sa-appl-btn${rmAppl ? ' sa-appl-active' : ''}"
            data-appl-key="${escHtml(rmApplKey)}"
            onclick="_applyConflictSolution(${cfPci},'${escJsAttr(rmKey)}','group-remove',null)">
            ${rmAppl ? t('sa.applied') : t('sa.mark-applied')}
          </button>
      </div>
    </div>`;
  });

  // ── 2. Changements PCI (tous les sites conflictuels) ─────────────────────
  opts.forEach(opt => {
    const label      = String.fromCharCode(65 + labelIdx++);
    const pciKey     = `${cfPci}|${opt.site}`;
    const pciAppl    = !!appliedSolutions[pciKey];
    const primaryMod = cfPci % 3;
    const optsByMod  = opt.pci_options_by_mod || { [primaryMod]: opt.pci_options || [] };
    const top        = (optsByMod[primaryMod] || optsByMod[String(primaryMod)] || [])[0];
    const pickerId   = `picker-${pciKey.replace(/[^a-z0-9]/gi, '_')}`;
    const { inline: secIn, detail: secDetail } = _siteSectorCellsInfo(opt.site, cfPci);

    html += `<div class="sa-group-opt-item" data-opt-key="${escHtml(pciKey)}">
      <div class="sa-sol-opt sa-sol-opt-alt">
        <span class="sa-sol-opt-label">
          Option ${label} &mdash; ${t('sa.opt-pci-change')} <strong>${escHtml(opt.site)}</strong>
          ${opt.is_root_cause ? `<span class="sa-rc-badge">${t('sa.rc-badge')}</span>` : ''}
          <span class="sa-muted-chip">${opt.appearances}&nbsp;conflit${opt.appearances>1?'s':''}</span>
          ${_siteOptimBadges(opt.site, cfPci)}
        </span>
        ${secDetail}
        <div class="sa-pci-change-line"><strong>${cfPci}</strong> ${_pciArrow(top)}</div>
        <div class="sa-cand-hdr">${t('sa.candidates')}${_thresholdLabel()}</div>
        ${_pciMultiModSelect(optsByMod, primaryMod, pciKey)}
        ${top ? `<button class="sa-appl-btn${pciAppl ? ' sa-appl-active' : ''}"
          data-appl-key="${escHtml(pciKey)}"
          onclick="_applyConflictSolution(${cfPci},'${escJsAttr(opt.site)}','pci-change',parseInt(document.getElementById('${pickerId}').dataset.selPci))">
          ${pciAppl ? t('sa.applied') : t('sa.mark-applied')}
        </button>` : ''}
      </div>
    </div>`;
  });

  // ── 3. Suppressions non faisables (informatif, en bas) ───────────────────
  infeasibleRm.forEach(opt => {
    const rm = opt.remove_option;
    html += `<div class="sa-sol-opt sa-sol-opt-no">
      <span class="sa-sol-opt-label">
        ${t('sa.opt-remove')} <strong>${escHtml(opt.site)}</strong> ${t('sa.infeasible-sfx')}
        ${_siteOptimBadges(opt.site, cfPci)}
      </span><br>
      ${rm?.reason || 'Non applicable'}
    </div>`;
  });

  html += `</div>`;
  container.innerHTML = html;
}

function _saRenderSolution(container, data, totalSrc) {
  if (data.error) { container.innerHTML = `<div style="color:var(--danger)">${data.error}</div>`; return; }
  const rc = data.root_cause;
  let html = '';

  // Root cause info — affiché uniquement comme contexte, sans bouton dupliqué
  if (rc && rc.appearances >= 2) {
    html += `<div class="sa-rc-info">
      &#9432; ${t('sa.rc-info-prefix')} <strong>${escHtml(rc.site)}</strong>
      (PCI&nbsp;${data.conflict_pci} ${t('sa.rc-appears')} <strong>${rc.appearances}</strong> ${t('sa.rc-suffix')}
    </div>`;
  }

  (data.actions || []).forEach(act => {
    const chg = act.option_pci, rm = act.option_remove;
    if (!chg) return;
    const top    = chg.pci_options?.[0];
    const hasTop = !!top;

    // Option A — Supprimer voisinage
    const optAClass  = rm?.feasible ? '' : 'sa-sol-opt-no';
    const optABody   = rm?.feasible
      ? `${t('sa.opt-remove')} <strong>${escHtml(data.source_canonical)}</strong> &harr; <strong>${escHtml(act.target_site)}</strong>
         &mdash; <strong>${rm.distance_km} km</strong>
         &mdash; ${t('sa.intermediate', {n: rm.intermediate_sites?.length || 0, s: (rm.intermediate_sites?.length||0)!==1?'s':''})}
         ${rm.intermediate_sites?.length ? `<button class="sa-neighbors-btn" title="Afficher sur la carte"
           data-sites='${JSON.stringify(rm.intermediate_sites.map(s=>s.site_id))}'
           onclick="highlightNeighborSites(JSON.parse(this.dataset.sites),this)">
           &#9679; ${t('sa.voisins-btn')} ${escHtml(rm.intermediate_sites.map(s=>s.site_id).join(', '))}
         </button>` : ''}`
      : `Suppression non recommand&eacute;e &mdash; ${escHtml(rm?.reason || 'non applicable')}`;

    const rmKey      = `${data.conflict_pci}|${data.source_canonical}__rm__${act.target_site}`;
    const chgKey     = `${data.conflict_pci}|${chg.target_site}`;
    const rmApplied  = !!appliedSolutions[rmKey];
    const chgApplied = !!appliedSolutions[chgKey];

    // Option B — Changer PCI
    const primaryMod = (chg.target_pci ?? 0) % 3;
    const optsByMod  = chg.pci_options_by_mod || { [primaryMod]: chg.pci_options || [] };
    const pickerId   = `picker-${chgKey.replace(/[^a-z0-9]/gi,'_')}`;
    const { detail: chgSecDetail } = _siteSectorCellsInfo(chg.target_site, chg.target_pci);
    const optBBody   = `${chgSecDetail}
      <div class="sa-pci-change-line"><strong>${chg.target_pci}</strong> ${_pciArrow(top)}</div>
      <div class="sa-cand-hdr">${t('sa.candidates')}${_thresholdLabel()}</div>
      ${_pciMultiModSelect(optsByMod, primaryMod, chgKey)}`;

    html += `<div class="sa-sol-action">
      <div class="sa-sol-action-src">Pour <strong>${escHtml(data.source_canonical)}</strong>${_siteOptimBadges(data.source_canonical, data.conflict_pci)} vis-&agrave;-vis de <strong>${escHtml(act.target_site)}</strong>${_siteOptimBadges(act.target_site, data.conflict_pci)} :</div>
      <div class="sa-sol-opt ${optAClass}">
        <span class="sa-sol-opt-label">${t('sa.opt-a-remove')}</span><br>${optABody}
        ${rm?.feasible ? `<br><button class="sa-appl-btn${rmApplied ? ' sa-appl-active' : ''}"
          data-appl-key="${escHtml(rmKey)}"
          onclick="_applyConflictSolution(${data.conflict_pci},'${escJsAttr(data.source_canonical + '__rm__' + act.target_site)}','remove-neighbor',null)">
          ${rmApplied ? t('sa.applied') : t('sa.mark-applied')}
        </button>` : ''}
      </div>
      <div class="sa-sol-opt sa-sol-opt-alt">
        <span class="sa-sol-opt-label">${t('sa.opt-b-pci')} <strong>${escHtml(chg.target_site)}</strong></span><br>${optBBody}
        ${hasTop ? `<button class="sa-appl-btn${chgApplied ? ' sa-appl-active' : ''}"
          data-appl-key="${escHtml(chgKey)}"
          onclick="_applyConflictSolution(${data.conflict_pci},'${escJsAttr(chg.target_site)}','pci-change',parseInt(document.getElementById('${pickerId}').dataset.selPci))">
          ${chgApplied ? t('sa.applied') : t('sa.mark-applied')}
        </button>` : ''}
      </div>
    </div>`;
  });

  if (!html) html = `<div style="color:var(--muted)">${t('sa.no-reco')}</div>`;
  container.innerHTML = html;
}

// ── Export rapport Excel ─────────────────────────────────────────────────────

async function exportSysReport() {
  if (!sysConflicts.length) {
    setStatus(t('exp.no-conflicts'), 'error');
    return;
  }
  if (typeof ExcelJS === 'undefined') {
    setStatus(t('exp.no-excel'), 'error');
    return;
  }

  setStatus(t('exp.generating'), 'ok');

  const groups    = _groupByCfPci(sysConflicts);
  const today     = new Date().toLocaleDateString('fr-FR');
  const nbResolus = groups.filter(g =>
    Object.keys(appliedSolutions).some(k => k.startsWith(`${g.pci}|`))
  ).length;

  // ── Helpers ─────────────────────────────────────────────────────────────────
  const sv = v => v ?? '';

  function siteGen(canonical) {
    const site = siteIndex[canonical]?.site;
    if (!site) return '';
    return [...new Set(site.sectors.map(s => s.generation).filter(Boolean))].join('/');
  }

  function appliedForPci(pci) {
    return Object.entries(appliedSolutions).filter(([k]) => k.startsWith(`${pci}|`));
  }

  // Construit "SITE_A (cell1, cell2)\nSITE_B (cell3)" depuis une liste de conflits
  function siteCellsText(conflicts, siteField, cellField) {
    const map = new Map();
    for (const cf of conflicts) {
      const site = cf[siteField];
      const cell = cf[cellField];
      if (!site) continue;
      if (!map.has(site)) map.set(site, new Set());
      if (cell) map.get(site).add(cell);
    }
    return [...map.entries()]
      .map(([site, cells]) => cells.size ? `${site} (${[...cells].join(', ')})` : site)
      .join('\n');
  }

  // ── Helpers recommandations texte (plain) ────────────────────────────────────
  // "S1: cell1, cell2 | S2: cell3" pour un site portant un PCI donné
  function siteSecCellsText(siteId, pci) {
    const site = siteIndex[siteId]?.site;
    if (!site || pci == null) return '';
    const parts = [];
    site.sectors.forEach(sec => {
      const cells = sec.cells.filter(c => c.pci === pci);
      if (cells.length) parts.push(`${sec.label}: ${cells.map(c => c.name).join(', ')}`);
    });
    return parts.join(' | ');
  }

  function siteHasMod(siteId, cfPci) {
    const site = siteIndex[siteId]?.site;
    if (!site) return false;
    return cfPci != null
      ? site.sectors.some(sec => sec.cells.some(c => c.pci === cfPci) && !!sec.has_modulo_conflict)
      : !!site.has_modulo_conflict;
  }

  function _fmtSite(site, cfPci) {
    const cells = siteSecCellsText(site, cfPci);
    return cells ? `${site} [${cells}]` : site;
  }

  function _modOptionsStr(byMod) {
    return [0, 1, 2].map(m => {
      const opts = (byMod[String(m)] || byMod[m] || []);
      if (!opts.length) return null;
      const pcis = opts.map(o => (o !== null && typeof o === 'object') ? o.pci : o);
      return `Mod${m}: ${pcis.join(', ')}`;
    }).filter(Boolean).join(' | ');
  }

  function recoTextPlain(cfPci, grp) {
    const lines = [];

    // PCI recommandés dans le fichier importé (champ "Recommended PCI" du CSV Huawei)
    const importedRecos = [...new Set(
      grp.all.map(c => c.recommended_pci).filter(v => v != null && v !== '')
    )];
    if (importedRecos.length) {
      lines.push(`Recommande (fichier): ${importedRecos.join(', ')}`);
    }

    const gc = _solutionCache[`group|${cfPci}`];
    if (gc?.type === 'group' && gc.data?.options?.length) {
      gc.data.options.filter(o => o.remove_option?.feasible).forEach(o => {
        const d = o.remove_option.distance_km != null ? ` (${o.remove_option.distance_km} km)` : '';
        lines.push(`Supprimer voisinage : ${o.site}${d}`);
      });
      gc.data.options.forEach(o => {
        const modStr = _modOptionsStr(o.pci_options_by_mod || {});
        lines.push(`Changer PCI ${_fmtSite(o.site, cfPci)} : ${cfPci}`);
        if (modStr) lines.push(`  Options: ${modStr}`);
        if (siteHasMod(o.site, cfPci)) lines.push(`  Optimisation modulo`);
      });
      return lines.join('\n') || 'Non calculee';
    }
    for (const src of _uniqueSources(grp)) {
      const sc = _solutionCache[`${cfPci}|${src}`];
      if (sc?.type === 'symmetric') {
        for (const [site, res] of [[sc.siteA, sc.resA], [sc.siteB, sc.resB]]) {
          if (!site) continue;
          const byMod = {};
          (res?.options || []).forEach(o => {
            const m = String(o.mod3 ?? (o.pci % 3));
            if (!byMod[m]) byMod[m] = [];
            byMod[m].push(o.pci);
          });
          const modStr = _modOptionsStr(byMod);
          lines.push(`Changer PCI ${_fmtSite(site, cfPci)} : ${cfPci}`);
          if (modStr) lines.push(`  Options: ${modStr}`);
          if (siteHasMod(site, cfPci)) lines.push(`  Optimisation modulo`);
        }
        return lines.filter(Boolean).join('\n');
      }
    }
    return lines.join('\n') || 'Non calculee';
  }

  function actionTextPlain(cfPci, applied) {
    return applied.map(([key, val]) => {
      const site = key.split('|')[1];
      if (val.type === 'pci-change') {
        return `Changer PCI ${_fmtSite(site, cfPci)} : ${cfPci} -> ${val.newPci ?? '?'}`;
      }
      return val.description;
    }).join('\n');
  }

  function resoluTextPlain(cfPci, applied, cfSites) {
    const isApplied     = applied.length > 0;
    const modChanged    = isApplied && applied.some(([, v]) =>
      v.newPci != null && Number(v.newPci) % 3 !== Number(cfPci) % 3);
    const modReco       = cfSites.some(s => siteHasMod(s, cfPci));
    const modNotApplied = modReco && !modChanged;
    let text = isApplied ? 'Oui' : 'Non';
    if (modChanged)    text += ' (modulo change)';
    if (modNotApplied) text += '\nOptimisation modulo recommandee non appliquee';
    return text;
  }

  // ── Workbook ─────────────────────────────────────────────────────────────────
  const wb     = new ExcelJS.Workbook();
  wb.creator   = 'PCI Analyser';
  wb.created   = new Date();
  wb.modified  = new Date();

  // ═══════════════════════════════════════════════════════════════════════════
  // Feuille 1 — Résumé par PCI
  // ═══════════════════════════════════════════════════════════════════════════
  const ws1 = wb.addWorksheet('Resume par PCI');
  ws1.columns = [
    { width: 8  }, // PCI
    { width: 22 }, // Type
    { width: 12 }, // Génération
    { width: 12 }, // Nb Conflits
    { width: 14 }, // Nb Collisions
    { width: 14 }, // Nb Confusions
    { width: 52 }, // Sites + Cellules Conflictuels
    { width: 10 }, // Nb Sources
    { width: 52 }, // Sites + Cellules Sources
    { width: 65 }, // Recommandation Système
    { width: 60 }, // Action Retenue
    { width: 22 }, // Résolu
  ];

  ws1.addRow([
    'PCI', 'Type', 'Generation', 'Nb Conflits', 'Nb Collisions', 'Nb Confusions',
    'Sites + Cellules Conflictuels (porteurs du PCI)', 'Nb Sources', 'Sites + Cellules Sources',
    'Recommandation Systeme', 'Action Retenue', 'Resolu',
  ]);

  for (const grp of groups) {
    const hasCol  = grp.collisions.length > 0;
    const hasCon  = grp.confusions.length > 0;
    const type    = hasCol && hasCon ? 'Collision + Confusion'
                  : hasCol ? 'Collision' : 'Confusion';
    const cfSites      = [...new Set(grp.all.map(c => c.conflict_canonical).filter(Boolean))];
    const srcSites     = _uniqueSources(grp);
    const gen          = [...new Set([...cfSites, ...srcSites].map(siteGen).filter(Boolean))].join('/');
    const applied      = appliedForPci(grp.pci);
    const reco         = recoTextPlain(grp.pci, grp);
    const action       = actionTextPlain(grp.pci, applied);
    const resolu       = resoluTextPlain(grp.pci, applied, cfSites);
    const cfSiteCells  = siteCellsText(grp.all, 'conflict_canonical', 'conflict_cell_name');
    const srcSiteCells = siteCellsText(grp.all, 'source_canonical',   'source_cell_name');

    const dr = ws1.addRow(safeRow([
      grp.pci, type, gen,
      grp.all.length, grp.collisions.length, grp.confusions.length,
      cfSiteCells, srcSites.length, srcSiteCells,
      reco, action, resolu,
    ]));
    dr.getCell(7).alignment  = { wrapText: true, vertical: 'top' };
    dr.getCell(9).alignment  = { wrapText: true, vertical: 'top' };
    dr.getCell(10).alignment = { wrapText: true, vertical: 'top' };
    dr.getCell(11).alignment = { wrapText: true, vertical: 'top' };
    dr.getCell(12).alignment = { wrapText: true, vertical: 'top' };
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // Feuille 2 — Détail des conflits
  // ═══════════════════════════════════════════════════════════════════════════
  const ws2 = wb.addWorksheet('Detail des conflits');
  ws2.columns = [
    { width: 8  }, // PCI
    { width: 14 }, // Type
    { width: 12 }, // Région
    { width: 18 }, // Site Source
    { width: 24 }, // Cellule Source
    { width: 10 }, // PCI Source
    { width: 18 }, // Site Conflictuel
    { width: 24 }, // Cellule Conflictuelle
    { width: 12 }, // Génération
    { width: 14 }, // Distance (km)
    { width: 14 }, // Date Détection
    { width: 14 }, // PCI Recommande (fichier)
    { width: 55 }, // Action Retenue
    { width: 22 }, // Résolu
  ];

  ws2.addRow([
    'PCI', 'Type', 'Region', 'Site Source', 'Cellule Source', 'PCI Source',
    'Site Conflictuel', 'Cellule Conflictuelle', 'Generation', 'Distance (km)',
    'Date Detection', 'PCI Recommande (fichier)', 'Action Retenue', 'Resolu',
  ]);

  for (const cf of sysConflicts) {
    const cfPci = cf.conflict_pci;
    if (cfPci == null) continue;
    const type    = cf.source_pci === cfPci ? 'Collision' : 'Confusion';
    const dist    = _siteDistKm(cf.source_canonical, cf.conflict_canonical);
    const dateStr = cf.date ? cf.date.split(' ')[0] : '';
    const gen     = siteGen(cf.source_canonical) || siteGen(cf.conflict_canonical);
    const applied = appliedForPci(cfPci);
    const cfSites = [cf.conflict_canonical].filter(Boolean);
    const action  = actionTextPlain(cfPci, applied);
    const resolu  = resoluTextPlain(cfPci, applied, cfSites);

    const dr = ws2.addRow(safeRow([
      cfPci, type, _siteRegion(cf.source_canonical),
      sv(cf.source_canonical), sv(cf.source_cell_name), sv(cf.source_pci),
      sv(cf.conflict_canonical), sv(cf.conflict_cell_name),
      gen, dist !== null ? dist : '', dateStr,
      cf.recommended_pci != null ? cf.recommended_pci : '',
      action, resolu,
    ]));
    dr.getCell(13).alignment = { wrapText: true, vertical: 'top' };
    dr.getCell(14).alignment = { wrapText: true, vertical: 'top' };
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // Feuille 3 — Actions retenues
  // ═══════════════════════════════════════════════════════════════════════════
  const ws3        = wb.addWorksheet('Actions retenues');
  const allApplied = Object.entries(appliedSolutions);
  ws3.columns = [
    { width: 8  }, // PCI
    { width: 65 }, // Description
    { width: 14 }, // Nouveau PCI
    { width: 22 }, // Type
  ];

  if (!allApplied.length) {
    ws3.addRow(['Aucune action selectionnee pour ce projet.']);
  } else {
    ws3.addRow(['PCI', 'Description', 'Nouveau PCI', 'Type']);
    for (const [key, val] of allApplied) {
      const cfPci = parseInt(key.split('|')[0], 10);
      const desc  = val.type === 'pci-change'
        ? actionTextPlain(cfPci, [[key, val]])
        : sv(val.description);
      ws3.addRow(safeRow([cfPci, desc, sv(val.newPci), sv(val.type)]));
    }
  }

  // ── Génération et téléchargement ─────────────────────────────────────────────
  const buffer = await wb.xlsx.writeBuffer();
  const blob   = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a   = document.createElement('a'); a.href = url;
  a.download = `rapport_conflits_pci_${new Date().toISOString().slice(0, 10)}.xlsx`;
  a.click();
  URL.revokeObjectURL(url);
  setStatus(t('exp.done-excel'), 'ok');
}

function _rootCauseClient(group) {
  const cnt = {};
  for (const cf of group.all) {
    const c = cf.conflict_canonical; if (c) cnt[c] = (cnt[c] || 0) + 1;
  }
  const entries = Object.entries(cnt).sort((a, b) => b[1] - a[1]);
  if (!entries.length || entries[0][1] < 2) return null;
  return { site: entries[0][0], appearances: entries[0][1] };
}

function _uniqueSources(group) {
  return [...new Set(group.all.map(cf => cf.source_canonical).filter(Boolean))];
}

// ── Filtrage et rendu liste ──────────────────────────────────────────────────

function filterSysConflicts() {
  const q = (document.getElementById('sys-conflict-search')?.value || '').toLowerCase();
  const filtered = sysConflicts.filter(cf => {
    if (q && !(cf.source_canonical.toLowerCase().includes(q) ||
               cf.conflict_canonical.toLowerCase().includes(q) ||
               String(cf.source_pci).includes(q) ||
               String(cf.conflict_pci).includes(q))) return false;

    if (cfActiveGen !== 'all') {
      const srcSite = siteIndex[cf.source_canonical]?.site;
      const cfSite  = siteIndex[cf.conflict_canonical]?.site;
      const srcMatch = srcSite?.sectors?.some(s => s.generation === cfActiveGen);
      const cfMatch  = cfSite?.sectors?.some(s => s.generation === cfActiveGen);
      if ((srcSite || cfSite) && !srcMatch && !cfMatch) return false;
    }

    if (sysConflictTypeFilter !== 'all') {
      if (cf.source_pci == null || cf.conflict_pci == null) return false;
      const computed = cf.source_pci === cf.conflict_pci ? 'collision' : 'confusion';
      if (computed !== sysConflictTypeFilter) return false;
    }

    return true;
  });
  renderSysConflicts(filtered);
  if (typeof _saveUiState === 'function') _saveUiState();
}

// ── Dédoublonnage liste ──────────────────────────────────────────────────────

function _deduplicateSysConflicts(list) {
  const map = new Map();
  list.forEach(cf => {
    const key = `${cf.source_canonical}|${cf.conflict_canonical}|${cf.source_pci ?? ''}|${cf.conflict_pci ?? ''}`;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(cf);
  });
  return [...map.values()].map(items => ({ primary: items[0], count: items.length, all: items }));
}

function _toggleSysDupDetails(id) {
  document.getElementById(id)?.classList.toggle('open');
}

// ── Lazy loading état ────────────────────────────────────────────────────────
let _sysCfAllGroups   = [];   // liste complète après dédup
let _sysCfRendered    = 0;    // nombre d'items actuellement dans le DOM
let _sysCfObserver    = null; // IntersectionObserver actif
const _SYS_CF_PAGE    = 80;   // items par page

function _renderSysConflictItemHtml(group, i) {
  const cf       = group.primary;
  const count    = group.count;
  const key      = `${cf.source_canonical}|${cf.conflict_canonical}|${cf.source_pci}|${cf.conflict_pci}`;
  const isActive = activeSysKey === key;
  const srcInMap = !!siteIndex[cf.source_canonical];
  const cfInMap  = !!siteIndex[cf.conflict_canonical];

  const rawType     = (cf.conflict_type || '').toLowerCase();
  const computedType = rawType.includes('collision') ? 'Collision'
                     : rawType.includes('confusion')  ? 'Confusion'
                     : (cf.source_pci != null && cf.conflict_pci != null)
                       ? (cf.source_pci === cf.conflict_pci ? 'Collision' : 'Confusion')
                       : '';

  const typeClass = computedType === 'Collision' ? 'sys-cf-type-collision'
                  : computedType === 'Confusion' ? 'sys-cf-type-confusion' : '';
  const typeHtml  = computedType ? `<span class="sys-cf-type ${typeClass}">${computedType}</span>` : '';
  const recoHtml  = cf.recommended_pci != null
    ? `<span class="sys-cf-reco-val">&rarr; ${cf.recommended_pci}</span>` : '';
  const dateStr   = cf.date ? cf.date.split(' ')[0] : '';
  const dateHtml  = dateStr ? `<span class="sys-cf-date-val">${dateStr}</span>` : '';
  const notInMap  = (!srcInMap || !cfInMap)
    ? `<span style="font-size:9px;color:var(--muted);flex-shrink:0">${t('sa.off-map')}</span>` : '';

  const dupId      = `sys-dup-${i}`;
  const countBadge = count > 1
    ? `<span class="sys-cf-count-badge" title="${count} occurrences"
         onclick="event.stopPropagation();_toggleSysDupDetails('${dupId}')">&times;${count}</span>`
    : '';

  const dupDetailsHtml = count > 1 ? `
    <div class="sys-dup-details" id="${dupId}">
      ${group.all.map((item, j) => {
        const d = item.date ? item.date.split(' ')[0] : '&mdash;';
        return `<div class="sys-dup-row">
          <span class="sys-dup-idx">#${j+1}</span>
          <span class="sys-dup-cell">${item.source_cell_name ? escHtml(item.source_cell_name) : '&mdash;'}</span>
          <span class="sys-dup-date">${d}</span>
        </div>`;
      }).join('')}
    </div>` : '';

  const jumpBtn = `<span class="sys-cf-jump-btn" title="Voir dans Analyse PCI"
    onclick="event.stopPropagation();_jumpToAnalysis(${cf.conflict_pci},'${escJsAttr(cf.source_canonical)}','${escJsAttr(cf.conflict_canonical)}')">&#8599;</span>`;

  return `<div class="sys-conflict-item${isActive ? ' sys-active' : ''}"
       data-sys-key="${escHtml(key)}"
       onclick="showSysConflictLine('${escJsAttr(cf.source_canonical)}','${escJsAttr(cf.conflict_canonical)}',${cf.source_pci},${cf.conflict_pci},'${escJsAttr(cf.conflict_type || '')}')">
    <div class="sys-cf-r1">
      <span class="sys-cf-src${!srcInMap ? ' sys-cf-offmap' : ''}">${escHtml(cf.source_canonical)}</span>
      <span class="sys-cf-arrow">&rarr;</span>
      <span class="sys-cf-dst${!cfInMap ? ' sys-cf-offmap' : ''}">${escHtml(cf.conflict_canonical)}</span>
      <span class="sys-cf-r1-end">${countBadge}${jumpBtn}${notInMap}</span>
    </div>
    <div class="sys-cf-r2">
      <span class="sys-cf-pci-val">${cf.source_pci ?? '?'}</span>
      <span class="sys-cf-swap">&harr;</span>
      <span class="sys-cf-pci-val${computedType === 'Collision' ? ' sys-cf-pci-col' : computedType === 'Confusion' ? ' sys-cf-pci-con' : ''}">${cf.conflict_pci ?? '?'}</span>
      ${typeHtml}${recoHtml}${dateHtml}
      <span class="sys-cf-cell-name">${escHtml(cf.source_cell_name || '')}</span>
    </div>
    ${dupDetailsHtml}
  </div>`;
}

function _sysCfAppendChunk(el) {
  const end  = Math.min(_sysCfRendered + _SYS_CF_PAGE, _sysCfAllGroups.length);
  const html = _sysCfAllGroups.slice(_sysCfRendered, end)
    .map((g, j) => _renderSysConflictItemHtml(g, _sysCfRendered + j))
    .join('');
  el.insertAdjacentHTML('beforeend', html);
  _sysCfRendered = end;
}

function _sysCfSetupSentinel(el) {
  if (_sysCfObserver) { _sysCfObserver.disconnect(); _sysCfObserver = null; }
  if (_sysCfRendered >= _sysCfAllGroups.length) return;

  const sentinel = document.createElement('div');
  sentinel.className = 'sys-cf-sentinel';
  el.appendChild(sentinel);

  _sysCfObserver = new IntersectionObserver(entries => {
    if (!entries[0].isIntersecting) return;
    sentinel.remove();
    _sysCfAppendChunk(el);
    _sysCfSetupSentinel(el);   // repose un sentinel si encore des items
  }, { rootMargin: '200px' });

  _sysCfObserver.observe(sentinel);
}

function renderSysConflicts(list) {
  const el = document.getElementById('sys-conflict-list');
  if (!list.length) {
    if (_sysCfObserver) { _sysCfObserver.disconnect(); _sysCfObserver = null; }
    el.innerHTML = `<div style="padding:14px 12px;font-size:11px;color:var(--muted);line-height:1.6">${
      sysConflictsLoaded ? t('sa.sys-empty') : t('sa.sys-no-file')
    }</div>`;
    return;
  }

  _sysCfAllGroups = _deduplicateSysConflicts(list);
  _sysCfRendered  = 0;
  if (_sysCfObserver) { _sysCfObserver.disconnect(); _sysCfObserver = null; }
  el.innerHTML = '';

  _sysCfAppendChunk(el);       // première page immédiate
  _sysCfSetupSentinel(el);     // lazy load du reste
}
