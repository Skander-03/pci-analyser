// ═══ app-nb-conflicts.js — Conflits PCI dans les voisins déclarés ═══
//
// Hiérarchie d'affichage :
//   Site  →  [▶ PCI xxx]  →  cellule source → voisins confus/collision
//
// Compteur site = nombre de PCI distincts avec un problème.
// Lignes carte = clic sur la CELLULE SOURCE (pas sur le site entier).

let _nbCfData          = null;
let _nbCfSearch        = '';
let _nbCfTypeFilter    = 'all';   // 'all' | 'collision' | 'confusion'
let _nbCfActiveKey     = null;    // canonical du site actif (highlight)
let _nbCfActiveCell    = null;    // "canonical:nr_cell_id" de la cellule source active sur carte
let _nbCfExpandedSites = new Set();
let _nbCfExpandedPcis  = new Set(); // "canonical:conflict_pci"

// ── Invalidation cache ───────────────────────────────────────────────────────
function invalidateNbCfCache() {
  _nbCfData       = null;
  _nbCfActiveCell = null;
}

// ── Chargement silencieux (dashboard stats) ──────────────────────────────────
async function loadNbCfDataOnly() {
  if (_nbCfData) return _nbCfData;
  try {
    const res  = await pFetch('GET', 'neighbor-pci-conflicts');
    const data = await res.json();
    if (!data || data.error_hint) return null;
    _nbCfData = data;
    const badge = document.getElementById('cf-prev-nb-badge');
    if (badge) badge.textContent = data.stats?.total ?? 0;
    if (typeof refreshSiteColors === 'function') refreshSiteColors();
    return _nbCfData;
  } catch (_) { return null; }
}

// ── Fetch API ────────────────────────────────────────────────────────────────
async function _loadNbPciConflicts() {
  const panel = document.getElementById('nb-conflicts-panel');
  if (!panel) return;
  if (_nbCfData) { _renderNbConflicts(); return; }

  panel.innerHTML = `<div class="nb-cf-loading">${t('nbcf.loading')}</div>`;
  try {
    const res  = await pFetch('GET', 'neighbor-pci-conflicts');
    const data = await res.json();

    if (data.error_hint === 'no_neighbors') {
      panel.innerHTML = `<div class="nb-cf-empty">${t('nbcf.no-nb')}<br><small>${t('nbcf.no-nb-hint')}</small></div>`;
      return;
    }
    if (data.error_hint === 'no_analysis') {
      panel.innerHTML = `<div class="nb-cf-empty">${t('nbcf.no-analysis')}<br><small>${t('nbcf.no-an-hint')}</small></div>`;
      return;
    }

    _nbCfData = data;
    const badge = document.getElementById('cf-prev-nb-badge');
    if (badge) badge.textContent = data.stats?.total ?? 0;
    if (typeof refreshSiteColors === 'function') refreshSiteColors();
    _renderNbConflicts();
  } catch (err) {
    panel.innerHTML = `<div class="nb-cf-empty" style="color:var(--danger)">${t('nbcf.error', {msg: err.message})}</div>`;
  }
}

// ── Helpers ──────────────────────────────────────────────────────────────────
function _htmlEsc(s) {
  return escHtml(s);
}

function _freqLabel(ssb, dup) {
  if (ssb == null) return '';
  const mode = (dup && dup !== 'UNKNOWN') ? dup : '';
  return mode ? `${mode} ${ssb}` : String(ssb);
}

// Nombre de PCI distincts dans les cell_conflicts d'un groupe
function _distinctPciCount(cellConflicts) {
  return new Set(cellConflicts.map(cc => cc.conflict_pci)).size;
}

// ── Rendu principal ──────────────────────────────────────────────────────────
function _renderNbConflicts() {
  const panel = document.getElementById('nb-conflicts-panel');
  if (!panel || !_nbCfData) return;

  const { groups = [] } = _nbCfData;

  const genFilter = (typeof cfActiveGen !== 'undefined') ? cfActiveGen : 'all';
  let filtered = groups;
  if (genFilter === 'LTE') filtered = filtered.filter(g => g.generation === 'LTE');
  if (genFilter === 'NR')  filtered = filtered.filter(g => g.generation === 'NR');
  if (_nbCfTypeFilter !== 'all')
    filtered = filtered.filter(g =>
      _nbCfTypeFilter === 'collision' ? g.collision_count > 0 : g.confusion_count > 0
    );

  if (_nbCfSearch) {
    const q = _nbCfSearch.toLowerCase();
    filtered = filtered.filter(g =>
      g.source_canonical.toLowerCase().includes(q) ||
      g.cell_conflicts.some(cc =>
        String(cc.conflict_pci).includes(q) ||
        (cc.source_cell_name || '').toLowerCase().includes(q) ||
        cc.neighbors.some(n =>
          n.canonical.toLowerCase().includes(q) ||
          (n.cell_name || '').toLowerCase().includes(q)
        )
      )
    );
  }

  const nLTE = groups.filter(g => g.generation === 'LTE').length;
  const nNR  = groups.filter(g => g.generation === 'NR').length;

  let html = `
    <div id="nb-cf-sticky-header">
      <div id="nb-cf-type-tabs">
        <button class="nb-type-tab${_nbCfTypeFilter === 'all'       ? ' active' : ''}" onclick="setNbCfTypeFilter('all')">${t('nbcf.tab-all')}</button>
        <button class="nb-type-tab${_nbCfTypeFilter === 'collision' ? ' active' : ''}" onclick="setNbCfTypeFilter('collision')">${t('nbcf.tab-collision')}</button>
        <button class="nb-type-tab${_nbCfTypeFilter === 'confusion' ? ' active' : ''}" onclick="setNbCfTypeFilter('confusion')">${t('nbcf.tab-confusion')}</button>
      </div>
      <div id="nb-cf-toolbar">
        <span class="nb-cf-count-lbl">${filtered.length} site${filtered.length !== 1 ? 's' : ''}</span>
        <input class="nb-cf-search" type="text"
               placeholder="Site, cellule, PCI…"
               value="${_htmlEsc(_nbCfSearch)}"
               oninput="setNbCfSearch(this.value)">
      </div>
    </div>
    <div id="nb-cf-list">`;

  if (!filtered.length) {
    html += `<div class="nb-cf-empty">${t('nbcf.empty')}</div>`;
  } else {
    filtered.forEach(grp => { html += _renderSiteGroup(grp); });
  }

  html += '</div>';

  const hadFocus  = document.activeElement?.classList?.contains('nb-cf-search');
  const cursorPos = hadFocus ? document.activeElement.selectionStart : null;
  panel.innerHTML = html;
  if (hadFocus) {
    const inp = panel.querySelector('.nb-cf-search');
    if (inp) { inp.focus(); const p = cursorPos ?? inp.value.length; inp.setSelectionRange(p, p); }
  }
}

// ── Groupe site ──────────────────────────────────────────────────────────────
function _renderSiteGroup(grp) {
  const srcCan     = grp.source_canonical;
  const isExpanded = _nbCfExpandedSites.has(srcCan);
  const isActive   = _nbCfActiveKey === srcCan;

  // Nombre de PCI distincts avec un problème (le vrai compteur)
  const pciCount = _distinctPciCount(grp.cell_conflicts);

  const genBadge = grp.generation === 'NR'
    ? '<span class="nb-gen-badge nb-gen-nr">5G</span>'
    : '<span class="nb-gen-badge nb-gen-lte">4G</span>';
  const colBadge = grp.collision_count > 0
    ? `<span class="nb-count-badge nb-count-col">${grp.collision_count} Col.</span>` : '';
  const conBadge = grp.confusion_count > 0
    ? `<span class="nb-count-badge nb-count-con">${grp.confusion_count} Conf.</span>` : '';
  const pciCountBadge = `<span class="nb-pci-total-badge">${pciCount} PCI</span>`;

  let body = '';
  if (isExpanded) {
    // Grouper les cell_conflicts par conflict_pci
    const byPci = new Map();
    grp.cell_conflicts.forEach(cc => {
      const pci = cc.conflict_pci;
      if (!byPci.has(pci)) byPci.set(pci, []);
      byPci.get(pci).push(cc);
    });

    byPci.forEach((ccs, pci) => {
      body += _renderPciGroup(srcCan, pci, ccs);
    });
  }

  return `
    <div class="nb-site-group${isExpanded ? ' nb-site-expanded' : ''}${isActive ? ' nb-site-active' : ''}">
      <div class="nb-site-hdr" onclick="_toggleNbCfSite('${escJsAttr(srcCan)}')" title="${_htmlEsc(srcCan)}">
        <div class="nb-site-hdr-r1">
          <span class="nb-caret">${isExpanded ? '▼' : '▶'}</span>
          <span class="nb-site-name">${_htmlEsc(srcCan)}</span>
        </div>
        <div class="nb-site-hdr-r2">${genBadge}${pciCountBadge}${colBadge}${conBadge}</div>
      </div>
      ${isExpanded ? `<div class="nb-site-body">${body}</div>` : ''}
    </div>`;
}

// ── Groupe PCI (accordion) ───────────────────────────────────────────────────
function _renderPciGroup(srcCan, pci, ccs) {
  const pciKey    = `${srcCan}:${pci}`;
  const isOpen    = _nbCfExpandedPcis.has(pciKey);

  // Déterminer le(s) type(s) de conflit pour ce PCI
  const hasCol  = ccs.some(cc => cc.conflict_type === 'collision');
  const hasCon  = ccs.some(cc => cc.conflict_type === 'confusion');
  const typeChip = hasCol && hasCon
    ? '<span class="nb-pci-chip nb-pci-col">Col.</span><span class="nb-pci-chip nb-pci-con">Conf.</span>'
    : hasCol
      ? '<span class="nb-pci-chip nb-pci-col">Collision</span>'
      : '<span class="nb-pci-chip nb-pci-con">Confusion</span>';

  const cellCount = ccs.length;

  let body = '';
  if (isOpen) {
    ccs.forEach(cc => { body += _renderSourceCell(srcCan, cc); });
  }

  return `
    <div class="nb-pci-group${isOpen ? ' nb-pci-open' : ''}">
      <div class="nb-pci-hdr${isOpen ? ' nb-pci-open' : ''}" onclick="_toggleNbCfPci('${escJsAttr(srcCan)}',${pci})">
        <span class="nb-caret-sm">${isOpen ? '▼' : '▶'}</span>
        <span class="nb-pci-label">PCI&nbsp;${pci}</span>
        ${typeChip}
        <span class="nb-pci-cell-count">${cellCount}&nbsp;cellule${cellCount > 1 ? 's' : ''}</span>
      </div>
      ${isOpen ? `<div class="nb-pci-body">${body}</div>` : ''}
    </div>`;
}

// ── Cellule source + ses voisins ─────────────────────────────────────────────
function _renderSourceCell(srcCan, cc) {
  const cellKey    = `${srcCan}:${cc.conflict_pci}:${cc.source_nr_cell_id}`;
  const isActive   = _nbCfActiveCell === cellKey;
  const cellName   = cc.source_cell_name || `Cell ${cc.source_nr_cell_id}`;
  const freqSrc    = _freqLabel(cc.source_ssb_frequency, cc.source_duplex_mode);
  const isCol      = cc.conflict_type === 'collision';

  // Canonicals des voisins pour cette cellule spécifique
  const nbCansForCell = [...new Set(cc.neighbors.map(n => n.canonical))];
  const nbCansJson    = escJsAttr(JSON.stringify(nbCansForCell));

  const nbRows = cc.neighbors.map(n => {
    const inMap = !!siteIndex[n.canonical];
    const nFreq = _freqLabel(n.ssb_frequency, n.duplex_mode);
    const nName = n.cell_name || `Cell ${n.nr_cell_id}`;
    return `<div class="nb-nb-row${inMap ? '' : ' nb-absent'}">
      <span class="nb-nb-dot"></span>
      <span class="nb-nb-site">${_htmlEsc(n.canonical)}</span>
      <span class="nb-nb-cell" title="${_htmlEsc(nName)}">${_htmlEsc(nName)}</span>
      <span class="nb-nb-cid">Cell&nbsp;${n.nr_cell_id}</span>
      <span class="nb-nb-pci">PCI&nbsp;${n.pci}</span>
      ${nFreq ? `<span class="nb-freq-chip">${_htmlEsc(nFreq)}</span>` : ''}
    </div>`;
  }).join('');

  return `
    <div class="nb-src-block${isActive ? ' nb-cell-active' : ''}"
         onclick="_onNbCfCellClick('${escJsAttr(srcCan)}','${escJsAttr(cellKey)}','${nbCansJson}')">
      <div class="nb-src-row">
        <span class="nb-src-pci-type ${isCol ? 'nb-src-col' : 'nb-src-con'}">▸</span>
        <span class="nb-src-cell" title="${_htmlEsc(cellName)}">${_htmlEsc(cellName)}</span>
        <span class="nb-src-cid">Cell&nbsp;${cc.source_nr_cell_id}</span>
        ${freqSrc ? `<span class="nb-freq-chip">${_htmlEsc(freqSrc)}</span>` : ''}
        <span class="nb-arrow">→&nbsp;${cc.neighbors.length}&nbsp;voisin${cc.neighbors.length > 1 ? 's' : ''}</span>
        <span class="nb-map-hint" title="Afficher sur la carte">⊙</span>
      </div>
      <div class="nb-nb-list">${nbRows}</div>
    </div>`;
}

// ── Toggles ──────────────────────────────────────────────────────────────────
function _toggleNbCfSite(srcCan) {
  if (_nbCfExpandedSites.has(srcCan)) _nbCfExpandedSites.delete(srcCan);
  else _nbCfExpandedSites.add(srcCan);
  _renderNbConflicts();
}

function _toggleNbCfPci(srcCan, pci) {
  const key = `${srcCan}:${pci}`;
  if (_nbCfExpandedPcis.has(key)) _nbCfExpandedPcis.delete(key);
  else _nbCfExpandedPcis.add(key);
  _renderNbConflicts();
}

// ── Clic cellule source → lignes carte ───────────────────────────────────────
function _onNbCfCellClick(srcCan, cellKey, nbCansJson) {
  // Toggle
  if (_nbCfActiveCell === cellKey) {
    _nbCfActiveCell = null;
    _nbCfActiveKey  = null;
    clearNeighborLines();
  } else {
    _nbCfActiveCell = cellKey;
    _nbCfActiveKey  = srcCan;
    let nbCans = [];
    try { nbCans = JSON.parse(nbCansJson); } catch (_) {}
    _drawNbConflictLines(srcCan, nbCans);
  }
  _renderNbConflicts();
}

function setNbCfSearch(val) { _nbCfSearch = val; _renderNbConflicts(); }
function setNbCfTypeFilter(type) { _nbCfTypeFilter = type; _renderNbConflicts(); }

// ── Redirection depuis sidebar voisinage ──────────────────────────────────────
function openNbCfForSite(siteId) {
  if (!siteId) return;
  if (!document.getElementById('conflict-sidebar').classList.contains('open'))
    toggleConflictSidebar();
  setCFMainTab('inter');
  setCFInterTab('nb');
  setTimeout(() => {
    setNbCfSearch(siteId);
    _nbCfExpandedSites.add(siteId);
    _renderNbConflicts();
    setTimeout(() => {
      const grp = document.querySelector('#nb-cf-list .nb-site-group');
      if (grp) grp.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 100);
  }, 200);
}

// ── Redirection vers conflit système ─────────────────────────────────────────
function _nbCfJumpToSys(srcCan, cfCan, srcPci, cfPci) {
  setCFInterTab('sys');
  setSysView('list');
  showSysConflictLine(srcCan, cfCan, srcPci, cfPci, '');
  const key = `${srcCan}|${cfCan}|${srcPci}|${cfPci}`;
  setTimeout(() => {
    const item = document.querySelector(`[data-sys-key="${key}"]`);
    if (item) item.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, 150);
}

// ── Dessin des lignes : source → voisins de la cellule cliquée ──────────────
function _drawNbConflictLines(srcCan, cfCans) {
  clearNeighborLines();
  clearSysLine();
  if (!map) return;

  const RED    = '#e74c3c';
  const ORANGE = '#e67e22';
  const srcE   = siteIndex[srcCan];
  const bounds = [];

  if (srcE) {
    const lat = srcE.site.lat, lon = srcE.site.lon;
    bounds.push([lat, lon]);
    const halo = L.circle([lat, lon], {
      radius: 380, color: ORANGE, weight: 3,
      fillColor: ORANGE, fillOpacity: 0.20,
      pane: 'siteCirclePane', interactive: true,
    }).addTo(map);
    halo.bindTooltip(escHtml(srcCan), { permanent: true, direction: 'top', className: 'pinned-site-tooltip' });
    halo.on('click', () => showPopup(srcE.site));
    neighborLines.push(halo);
  }

  cfCans.forEach(cfCan => {
    const cfE = siteIndex[cfCan];
    if (!cfE || !srcE) return;
    const sLat = srcE.site.lat, sLon = srcE.site.lon;
    const cLat = cfE.site.lat,  cLon = cfE.site.lon;
    bounds.push([cLat, cLon]);

    const outer  = L.polyline([[sLat, sLon], [cLat, cLon]], { color: '#fff', weight: 6, opacity: .3, interactive: false }).addTo(map);
    const line   = L.polyline([[sLat, sLon], [cLat, cLon]], { color: RED,  weight: 3, dashArray: '10 5', opacity: .9, interactive: false }).addTo(map);
    const lbl    = _mapDistLabel(sLat, sLon, cLat, cLon, RED);
    lbl.addTo(map);

    const cfHalo = L.circle([cLat, cLon], {
      radius: 300, color: RED, weight: 3,
      fillColor: RED, fillOpacity: 0.15,
      pane: 'siteCirclePane', interactive: true,
    }).addTo(map);
    cfHalo.bindTooltip(escHtml(cfCan), { permanent: true, direction: 'top', className: 'pinned-site-tooltip' });
    cfHalo.on('click', () => showPopup(cfE.site));
    neighborLines.push(outer, line, lbl, cfHalo);
  });

  if (bounds.length >= 2)       map.fitBounds(bounds, { padding: [80, 80], maxZoom: 15, animate: true });
  else if (bounds.length === 1) map.flyTo(bounds[0], 14, { animate: true });
}
