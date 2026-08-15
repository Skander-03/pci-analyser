// ═══ app-conflicts.js — Sidebar conflits, listes intra, lignes conflit ═══

// ── Sidebar conflits ────────────────────────────────────────────────────────
function _syncSidebarTopbarBtns() {
  const open = document.getElementById('conflict-sidebar')?.classList.contains('open') || false;
  document.getElementById('conflict-sidebar-btn')?.classList.toggle('active', open && cfMainTab === 'inter');
  document.getElementById('optim-sidebar-btn')?.classList.toggle('active',    open && cfMainTab === 'intra');
}

function _setConflictSidebarOpen(open) {
  document.getElementById('conflict-sidebar')?.classList.toggle('open', open);
  _syncSidebarTopbarBtns();
  if (typeof _saveUiState === 'function') _saveUiState();
}

function toggleConflictSidebar() {
  const isOpen = document.getElementById('conflict-sidebar')?.classList.contains('open');
  if (!isOpen || cfMainTab !== 'inter') {
    _setConflictSidebarOpen(true);
    setCFMainTab('inter');
  } else {
    _setConflictSidebarOpen(false);
  }
}

function openOptimSidebar() {
  const isOpen = document.getElementById('conflict-sidebar')?.classList.contains('open');
  if (!isOpen || cfMainTab !== 'intra') {
    _setConflictSidebarOpen(true);
    setCFMainTab('intra');
  } else {
    _setConflictSidebarOpen(false);
  }
}


let intraSubTab           = 'pci';   // 'pci' | 'modulo'
let sysConflictTypeFilter = 'all';   // 'all' | 'collision' | 'confusion'
let intraSearchQuery      = '';      // filtre nom du site (onglet Conflits Intra)
const _intraExpandedSites = new Set();

function filterIntraConflicts() {
  intraSearchQuery = (document.getElementById('cf-intra-search')?.value || '').trim().toLowerCase();
  renderIntraPCIList();
  renderIntraModuloList();
  if (typeof _saveUiState === 'function') _saveUiState();
}

async function reanalyzeIntraConflicts() {
  const btn = document.getElementById('cf-intra-reanalyze-btn');
  if (btn) { btn.disabled = true; btn.classList.add('spinning'); }
  const wasConflictsAnalyzed = conflictsAnalyzed;
  try {
    const radiusM = parseInt(document.getElementById('radius-input')?.value, 10) || 10000;
    const res = await pFetch('POST', 'analyze', { conflict_radius_m: radiusM });
    let data = await res.json();
    if (!res.ok) throw new Error(data.detail || data.error || t('intra.reanalyze-err'));

    if (wasConflictsAnalyzed) {
      const cfRes = await pFetch('POST', 'analyze-conflicts', { conflict_radius_m: radiusM });
      if (cfRes.ok) data = await cfRes.json();
    }

    renderAnalysis(data);
    if (data.conflicts && data.conflicts.length) {
      CONFLICTS         = data.conflicts;
      conflictsAnalyzed = true;
    }
    refreshSiteColors();
    setCFMainTab('intra');
    setIntraSubTab(intraSubTab || 'pci');
  } catch (e) {
    alert(e.message || t('intra.reanalyze-err'));
  } finally {
    if (btn) { btn.disabled = false; btn.classList.remove('spinning'); }
  }
}

function _toggleIntraSite(siteId) {
  if (_intraExpandedSites.has(siteId)) _intraExpandedSites.delete(siteId);
  else _intraExpandedSites.add(siteId);
  if (intraSubTab === 'pci')    renderIntraPCIList();
  else                          renderIntraModuloList();
}

function setCFMainTab(tab) {
  cfMainTab = tab;
  document.querySelectorAll('.cf-main-tab').forEach(b => {
    b.classList.toggle('active', b.dataset.tab === tab);
  });
  document.getElementById('cf-panel-inter').style.display = tab === 'inter' ? '' : 'none';
  document.getElementById('cf-panel-intra').style.display = tab === 'intra' ? '' : 'none';
  if (tab === 'intra') { renderIntraPCIList(); renderIntraModuloList(); }
  _syncSidebarTopbarBtns();
  if (typeof _saveUiState === 'function') _saveUiState();
}

function setIntraSubTab(tab) {
  intraSubTab = tab;
  document.querySelectorAll('.cf-intra-tab').forEach(b => {
    b.classList.toggle('active', b.dataset.subtab === tab);
  });
  document.getElementById('cf-intra-panel-pci').style.display    = tab === 'pci'    ? '' : 'none';
  document.getElementById('cf-intra-panel-modulo').style.display = tab === 'modulo' ? '' : 'none';
  if (tab === 'pci')    renderIntraPCIList();
  if (tab === 'modulo') renderIntraModuloList();
  if (typeof _saveUiState === 'function') _saveUiState();
}

function renderIntraPCIList() {
  const el = document.getElementById('intra-pci-list');
  let sites = SITES.filter(s => s.sectors.some(sec => sec.status === 'intra' || sec.status === 'warn_pci'));
  if (cfActiveGen !== 'all') {
    sites = sites.filter(s =>
      s.sectors.some(sec => (sec.status === 'intra' || sec.status === 'warn_pci') && sec.generation === cfActiveGen)
    );
  }
  if (intraSearchQuery) sites = sites.filter(s => s.site_id.toLowerCase().includes(intraSearchQuery));
  if (!sites.length) {
    el.innerHTML = `<div style="padding:14px 12px;font-size:11px;color:var(--muted);line-height:1.6">${t('intra.no-pci')}</div>`;
    return;
  }
  el.innerHTML = sites.map(site => {
    let anomSectors = site.sectors.filter(sec => sec.status === 'intra' || sec.status === 'warn_pci');
    if (cfActiveGen !== 'all') anomSectors = anomSectors.filter(sec => sec.generation === cfActiveGen);
    const isExpanded = _intraExpandedSites.has(site.site_id);
    const hasNR  = anomSectors.some(s => s.generation === 'NR');
    const genBadge = hasNR
      ? '<span class="intra-gen-badge intra-gen-nr">5G</span>'
      : '<span class="intra-gen-badge intra-gen-lte">4G</span>';

    const rowsHtml = anomSectors.map(sec => {
      const pcis      = [...new Set(sec.cells.map(c => c.pci))].join(' · ');
      const isIntra   = sec.status === 'intra';
      const chipLabel = isIntra ? t('intra.chip-col') : t('intra.chip-inc');
      const chipClass = isIntra ? 'intra-cf-chip intra-cf-col' : 'intra-cf-chip intra-cf-inc';
      const dotColor  = sec.cone_color || '#95a5a6';
      return `<div class="intra-sec-row" onclick="flyToSiteFromIntra('${escJsAttr(site.site_id)}','${escJsAttr(sec.id)}')">
        <span class="intra-sec-dot" style="background:${dotColor}"></span>
        <span class="intra-sec-label">${escHtml(sec.label)}</span>
        <span class="intra-sec-pcis">PCI&nbsp;${pcis}</span>
        <span class="${chipClass}">${chipLabel}</span>
      </div>`;
    }).join('');

    return `<div class="intra-item2${isExpanded ? ' intra-item2-open' : ''}">
      <div class="intra-item2-hdr" onclick="_toggleIntraSite('${escJsAttr(site.site_id)}')">
        <span class="intra-item2-caret">${isExpanded ? '▼' : '▶'}</span>
        <span class="intra-item2-name">${escHtml(site.site_id)}</span>
        ${genBadge}
        <span class="intra-item2-count">${anomSectors.length}&nbsp;sect.</span>
      </div>
      ${isExpanded ? `<div class="intra-sec-list">${rowsHtml}</div>` : ''}
    </div>`;
  }).join('');
}

function _getRecoThresholdKm() {
  const v = parseFloat(document.getElementById('reco-threshold-input')?.value);
  return isNaN(v) || v <= 0 ? null : v;
}


function setSysTypeFilter(type) {
  sysConflictTypeFilter = type;
  document.querySelectorAll('.cf-sys-type-tab').forEach(b => {
    b.classList.toggle('active', b.dataset.type === type);
  });
  filterSysConflicts();
  if (typeof _saveUiState === 'function') _saveUiState();
}

function renderIntraModuloList() {
  const el = document.getElementById('intra-modulo-list');
  let sites = SITES.filter(s => s.has_modulo_conflict);
  if (cfActiveGen !== 'all') {
    sites = sites.filter(s =>
      s.sectors.some(sec => sec.has_modulo_conflict && sec.generation === cfActiveGen)
    );
  }
  if (intraSearchQuery) sites = sites.filter(s => s.site_id.toLowerCase().includes(intraSearchQuery));
  if (!sites.length) {
    el.innerHTML = `<div style="padding:14px 12px;font-size:11px;color:var(--muted);line-height:1.6">${t('intra.no-modulo')}</div>`;
    return;
  }

  el.innerHTML = sites.map(site => {
    let modSectors = site.sectors.filter(sec => sec.has_modulo_conflict);
    if (cfActiveGen !== 'all') modSectors = modSectors.filter(sec => sec.generation === cfActiveGen);

    // Index secteur par label pour retrouver le PCI de la cible
    const secByLabel = {};
    site.sectors.forEach(s => { secByLabel[s.label] = s; });

    // Dédupliquer les paires (S1↔S3 == S3↔S1)
    const seen  = new Set();
    const pairs = [];
    modSectors.forEach(sec => {
      (sec.modulo_conflicts || []).forEach(mc => {
        const key = [sec.label, mc.other_label].sort().join('\x00');
        if (seen.has(key)) return;
        seen.add(key);
        const srcPci = [...new Set(sec.cells.map(c => c.pci))].join('/');
        const dstSec = secByLabel[mc.other_label];
        const dstPci = dstSec ? [...new Set(dstSec.cells.map(c => c.pci))].join('/') : '—';
        pairs.push({ srcLabel: sec.label, srcPci, dstLabel: mc.other_label, dstPci, modulo: mc.modulo, secId: sec.id });
      });
    });

    const rowsHtml = pairs.map(p =>
      `<div class="mod-cf-row" onclick="flyToSiteFromIntra('${escJsAttr(site.site_id)}','${escJsAttr(p.secId)}')">
        <span class="mod-cf-chip">mod ${p.modulo}</span>
        <div class="mod-cf-pair">
          <span class="mod-cf-sec">${escHtml(p.srcLabel)}</span>
          <span class="mod-cf-pci">${p.srcPci}</span>
          <span class="mod-cf-arrow">↔</span>
          <span class="mod-cf-sec">${escHtml(p.dstLabel)}</span>
          <span class="mod-cf-pci">${p.dstPci}</span>
        </div>
      </div>`
    ).join('');

    const isExpanded = _intraExpandedSites.has(site.site_id + '__mod');
    const hasNR  = modSectors.some(s => s.generation === 'NR');
    const genBadge = hasNR
      ? '<span class="intra-gen-badge intra-gen-nr">5G</span>'
      : '<span class="intra-gen-badge intra-gen-lte">4G</span>';

    return `<div class="intra-item2${isExpanded ? ' intra-item2-open' : ''}">
      <div class="intra-item2-hdr" onclick="_toggleIntraSite('${escJsAttr(site.site_id + '__mod')}')">
        <span class="intra-item2-caret">${isExpanded ? '▼' : '▶'}</span>
        <span class="intra-item2-name">${escHtml(site.site_id)}</span>
        ${genBadge}
        <span class="intra-item2-count">${pairs.length}&nbsp;paire${pairs.length > 1 ? 's' : ''}</span>
      </div>
      ${isExpanded ? `<div class="intra-sec-list">${rowsHtml}</div>` : ''}
    </div>`;
  }).join('');
}

function flyToSiteFromIntra(siteId, sectorId) {
  const entry = siteIndex[siteId];
  if (!entry) return;
  map.flyTo([entry.site.lat, entry.site.lon], 16, { duration: 1 });
  closePopup();
  setTimeout(() => showPopup(entry.site, sectorId), 1100);
}

function _goToSiteOptim(siteId, type) {
  openOptimSidebar();
  setCFMainTab('intra');
  setIntraSubTab(type);
  const key = type === 'modulo' ? siteId + '__mod' : siteId;
  _intraExpandedSites.add(key);
  if (type === 'pci') renderIntraPCIList();
  else                renderIntraModuloList();
  setTimeout(() => {
    const listId = type === 'pci' ? 'intra-pci-list' : 'intra-modulo-list';
    const list = document.getElementById(listId);
    if (!list) return;
    const nameEl = [...list.querySelectorAll('.intra-item2-name')]
      .find(el => el.textContent.trim() === siteId);
    if (nameEl) nameEl.closest('.intra-item2')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, 120);
}


function _refreshIntraBadges() {
  if (!SITES.length) return;
  const genFilter = (typeof cfActiveGen !== 'undefined' && cfActiveGen !== 'all') ? cfActiveGen : null;
  const intraPCICount = SITES.filter(s =>
    s.sectors.some(sec =>
      (sec.status === 'intra' || sec.status === 'warn_pci') &&
      (!genFilter || sec.generation === genFilter)
    )
  ).length;
  const moduloSiteCount = SITES.filter(s => {
    if (!s.has_modulo_conflict) return false;
    return !genFilter || s.sectors.some(sec => sec.has_modulo_conflict && sec.generation === genFilter);
  }).length;
  document.getElementById('cf-intra-badge').textContent        = intraPCICount + moduloSiteCount;
  document.getElementById('cf-intra-pci-badge').textContent    = intraPCICount;
  document.getElementById('cf-intra-modulo-badge').textContent = moduloSiteCount;
}

function buildConflictPanel() {
  const el = document.getElementById('conflict-count-badge');
  if (el) el.textContent = CONFLICTS.length;
  document.getElementById('cf-inter-badge').textContent = CONFLICTS.length;
  document.getElementById('cf-sys-badge').textContent   = sysConflicts.length;
  _refreshIntraBadges();
  if (cfMainTab === 'intra') { renderIntraPCIList(); renderIntraModuloList(); }
}

// ── Ligne de conflit (stub conservé — appelé par app-map.js et app-analysis.js) ──
function clearConflictLine() {
  if (activeConflictLine) {
    activeConflictLine.remove();
    if (activeConflictLine._label)  activeConflictLine._label.remove();
    if (activeConflictLine._outer)  activeConflictLine._outer.remove();
    if (activeConflictLine._extra)  activeConflictLine._extra.forEach(l => l.remove());
    activeConflictLine = null;
  }
  activeConflictKey   = null;
  activeConflictIndex = null;
}

