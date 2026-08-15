// ═══ app-neighbors.js — Sidebar voisinage NR, lignes voisinage ═══

// ── Voisinage NR ────────────────────────────────────────────────────────────
// (upload déplacé dans le modal Charger — voir openChargerModal / submitCharger)

let _nbSectorFilter = null;   // null = tous, 1/2/3 = secteur source
let _nbLinesVisible = false;  // lignes désactivées par défaut

// Extrait le numéro de secteur source depuis le cell ID (dernier chiffre)
function _srcSector(cellId) {
  const s = String(cellId ?? '');
  return s.length ? parseInt(s[s.length - 1], 10) : 0;
}

// ── Sidebar voisinage ───────────────────────────────────────────────────────
async function openNeighborsSidebar(siteId, sectorFilter = null) {
  if (!neighborsLoaded) {
    setStatus(t('nb.no-file'), 'error');
    return;
  }

  switchRightTab('voisinage', true);
  neighborsSidebarOpen = true;
  neighborsSiteId      = siteId;
  if (typeof _saveUiState === 'function') _saveUiState();
  _nbSectorFilter      = sectorFilter;
  _nbLinesVisible      = false;

  // Préremplir/synchroniser le champ recherche — même effet que si l'utilisateur
  // avait tapé ce site dans la recherche (ouvert depuis le popup ou depuis la recherche).
  const searchEl = document.getElementById('nb-site-search');
  if (searchEl) searchEl.value = siteId;
  _nbHideSearchSuggestions();

  document.getElementById('nb-lines-toggle')?.classList.remove('active');
  document.getElementById('neighbors-sidebar-title').textContent = siteId;
  document.getElementById('neighbors-sidebar-count').textContent = '';
  document.getElementById('nb-sector-tabs').innerHTML = '';
  document.getElementById('neighbors-sidebar-body').innerHTML =
    `<div style="padding:14px 12px;font-size:11px;color:var(--muted)">${t('nb.loading')}</div>`;

  try {
    const res  = await pFetch('GET', `neighbors/${encodeURIComponent(siteId)}`);
    const data = await res.json();
    if (!res.ok) {
      document.getElementById('neighbors-sidebar-body').innerHTML =
        `<div style="padding:14px 12px;font-size:11px;color:var(--danger)">${data.detail || data.error || 'Erreur'}</div>`;
      return;
    }
    lastNeighborsData = data;
    document.getElementById('neighbors-sidebar-count').textContent =
      t('nb.count', {n: data.total});
    renderNeighborsList(data);
    _redrawNeighborLines();
  } catch (err) {
    document.getElementById('neighbors-sidebar-body').innerHTML =
      `<div style="padding:14px 12px;font-size:11px;color:var(--danger)">${t('nb.net-err')}</div>`;
  }
}

function closeNeighborsSidebar() {
  neighborsSiteId   = null;
  lastNeighborsData = null;
  _nbSectorFilter   = null;
  _nbLinesVisible   = true;
  const searchEl = document.getElementById('nb-site-search');
  if (searchEl) searchEl.value = '';
  _nbHideSearchSuggestions();
  if (_rightActiveTab === 'voisinage') {
    switchRightTab(null);   // handles neighborsSidebarOpen + clearNeighborLines
  } else {
    neighborsSidebarOpen = false;
    clearNeighborLines();
  }
}

// ── Recherche de site (section header voisinage) ────────────────────────────
let _nbSearchResults  = [];
let _nbSearchHlIndex  = -1;

function _nbHideSearchSuggestions() {
  const box = document.getElementById('nb-search-suggestions');
  if (box) { box.classList.remove('open'); box.innerHTML = ''; }
  _nbSearchResults = [];
  _nbSearchHlIndex = -1;
}

function _nbSearchInput(value) {
  const q = (value || '').trim().toLowerCase();
  const box = document.getElementById('nb-search-suggestions');
  if (!box) return;
  if (!q) { _nbHideSearchSuggestions(); return; }

  _nbSearchResults = (typeof SITES !== 'undefined' ? SITES : [])
    .filter(s => s.site_id.toLowerCase().includes(q))
    .slice(0, 8);
  _nbSearchHlIndex = -1;

  if (!_nbSearchResults.length) {
    box.innerHTML = `<div class="nb-search-empty">${t('nb.no-search')}</div>`;
    box.classList.add('open');
    return;
  }
  box.innerHTML = _nbSearchResults.map((s, i) => `
    <div class="nb-search-item" data-i="${i}" onclick="_nbSelectSearchResult('${escJsAttr(s.site_id)}')">
      <span>${escHtml(s.site_id)}</span>
      <span class="nb-search-gen">${[...new Set(s.sectors.map(sec => sec.generation))].join('/')}</span>
    </div>
  `).join('');
  box.classList.add('open');
}

function _nbSearchKeydown(e) {
  const box = document.getElementById('nb-search-suggestions');
  if (!box || !box.classList.contains('open') || !_nbSearchResults.length) {
    if (e.key === 'Enter') {
      const val = e.target.value.trim();
      if (val) openNeighborsSidebar(val);
    }
    return;
  }
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    _nbSearchHlIndex = Math.min(_nbSearchHlIndex + 1, _nbSearchResults.length - 1);
    _nbUpdateSearchHl();
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    _nbSearchHlIndex = Math.max(_nbSearchHlIndex - 1, 0);
    _nbUpdateSearchHl();
  } else if (e.key === 'Enter') {
    e.preventDefault();
    const idx = _nbSearchHlIndex >= 0 ? _nbSearchHlIndex : 0;
    const site = _nbSearchResults[idx];
    if (site) _nbSelectSearchResult(site.site_id);
  } else if (e.key === 'Escape') {
    _nbHideSearchSuggestions();
  }
}

function _nbUpdateSearchHl() {
  document.querySelectorAll('#nb-search-suggestions .nb-search-item').forEach((el, i) => {
    el.classList.toggle('hl', i === _nbSearchHlIndex);
  });
}

function _nbSelectSearchResult(siteId) {
  const searchEl = document.getElementById('nb-site-search');
  if (searchEl) searchEl.value = siteId;
  _nbHideSearchSuggestions();
  openNeighborsSidebar(siteId);
}

document.addEventListener('click', e => {
  const wrap = document.getElementById('nb-search-wrap');
  if (wrap && !wrap.contains(e.target)) _nbHideSearchSuggestions();
});

// ── Filtre secteur source ────────────────────────────────────────────────────
function setNbSectorFilter(sector) {
  _nbSectorFilter = (_nbSectorFilter === sector) ? null : sector;
  // Mettre à jour les boutons du filtre
  document.querySelectorAll('.nb-sec-btn').forEach(b => {
    const val = b.dataset.sec === 'all' ? null : parseInt(b.dataset.sec, 10);
    b.classList.toggle('active', val === _nbSectorFilter);
  });
  renderNeighborsList(lastNeighborsData);
  _redrawNeighborLines();
}

// ── Toggle lignes carte ──────────────────────────────────────────────────────
function toggleNbLines() {
  _nbLinesVisible = !_nbLinesVisible;
  document.getElementById('nb-lines-toggle')?.classList.toggle('active', _nbLinesVisible);
  _redrawNeighborLines();
}

// ── Redessiner les lignes selon filtre + visibilité ──────────────────────────
function _redrawNeighborLines() {
  if (!_nbLinesVisible) { clearNeighborLines(); return; }
  if (!lastNeighborsData || !neighborsSiteId) return;
  let sites = lastNeighborsData.neighbors_by_site || [];
  if (_nbSectorFilter !== null) {
    sites = sites.filter(s => s.cells.some(c => _srcSector(c.source_cell_id) === _nbSectorFilter));
  }
  drawNeighborLines(neighborsSiteId, sites);
}

function renderNeighborsList(data) {
  const body    = document.getElementById('neighbors-sidebar-body');
  const tabsEl  = document.getElementById('nb-sector-tabs');

  if (!data || !data.neighbors_by_site || !data.neighbors_by_site.length) {
    if (tabsEl) tabsEl.innerHTML = '';
    body.innerHTML = `<div style="padding:14px 12px;font-size:11px;color:var(--muted)">${t('nb.no-neighbors')}</div>`;
    return;
  }

  // ── Onglets secteur source ─────────────────────────────────────────────────
  const allSrcSectors = [...new Set(
    data.neighbors_by_site.flatMap(s => s.cells.map(c => _srcSector(c.source_cell_id)))
  )].filter(n => n > 0).sort((a, b) => a - b);

  if (tabsEl) {
    if (allSrcSectors.length > 1) {
      const secBtns = allSrcSectors.map(n =>
        `<button class="nb-type-tab${_nbSectorFilter === n ? ' active' : ''}"
          onclick="setNbSectorFilter(${n})">S${n}</button>`
      ).join('');
      const allBtn = `<button class="nb-type-tab${_nbSectorFilter === null ? ' active' : ''}"
        onclick="setNbSectorFilter(null)">Tous</button>`;
      tabsEl.innerHTML = secBtns + allBtn;
      tabsEl.style.display = '';
    } else {
      tabsEl.innerHTML = '';
      tabsEl.style.display = 'none';
    }
  }

  // ── Filtre par secteur source ──────────────────────────────────────────────
  let sites = data.neighbors_by_site;
  if (_nbSectorFilter !== null) {
    sites = sites
      .filter(s => s.cells.some(c => _srcSector(c.source_cell_id) === _nbSectorFilter))
      .map(s => ({ ...s, cells: s.cells.filter(c => _srcSector(c.source_cell_id) === _nbSectorFilter) }));
  }

  if (!sites.length) {
    body.innerHTML = `<div style="padding:14px 12px;font-size:11px;color:var(--muted)">${t('nb.no-filter')}</div>`;
    return;
  }

  // Mettre à jour le compteur avec le nombre de sites filtrés
  const countEl = document.getElementById('neighbors-sidebar-count');
  if (countEl) {
    const total = _nbSectorFilter !== null ? t('nb.count-filtered', {n: sites.length, s: _nbSectorFilter}) : t('nb.count', {n: data.total});
    countEl.textContent = total;
  }

  body.innerHTML = sites.map((site, i) => {
    const inMap   = !!siteIndex[site.canonical_id];
    const dotColor = inMap ? 'var(--ok)' : 'var(--muted)';

    const nbEntry  = siteIndex[site.canonical_id];
    const cellRows = site.cells.map(c => {
      const cellName = c.neighbor_cell_name
        ? `<span class="nb-cell-name">${escHtml(c.neighbor_cell_name)}</span>`
        : `<span class="nb-cell-name" style="color:var(--t-muted)">Cell ${c.neighbor_cell_id}</span>`;
      const srcLabel = c.source_cell_id
        ? `<span class="nb-src-sec">S${_srcSector(c.source_cell_id)}</span><span style="color:var(--t-muted);font-size:10px"> → </span>`
        : '';
      // Lookup PCI depuis les données d'analyse
      const cellData = nbEntry?.site?.sectors
        ?.flatMap(s => s.cells)
        ?.find(cell => c.neighbor_cell_name ? cell.name === c.neighbor_cell_name : cell.id === c.neighbor_cell_id);
      const pciTag = cellData?.pci != null
        ? `<span class="nb-pci-tag">PCI ${cellData.pci}</span>`
        : '';
      return `<div class="nb-cell-row">
        ${srcLabel}<span class="nb-sector-badge">S${c.neighbor_sector}</span>
        ${cellName}${pciTag}
      </div>`;
    }).join('');

    const cellCount = site.cells.length;
    const genBadge  = inMap
      ? (() => {
          const gens = [...new Set(siteIndex[site.canonical_id].site.sectors.map(s => s.generation).filter(Boolean))];
          return gens.includes('NR')
            ? '<span class="nb-gen-badge nb-gen-nr">5G</span>'
            : '<span class="nb-gen-badge nb-gen-lte">4G</span>';
        })()
      : '';

    return `<div class="nb-site-item">
      <div class="nb-site-hdr" id="nbh-${i}" onclick="toggleNbSite(${i})"
           title="${inMap ? t('nb.in-analysis') : t('nb.not-loaded')}">
        <div class="nb-site-hdr-r1">
          <span class="nb-caret">▶</span>
          <span class="nb-site-name" onclick="event.stopPropagation();flyToNeighbor('${escJsAttr(site.canonical_id)}')">${escHtml(site.canonical_id)}</span>
        </div>
        <div class="nb-site-hdr-r2">
          <span class="nb-site-gnb">gnb&nbsp;${site.gnodeb_id}</span>
          ${genBadge}
          <span class="nb-pci-total-badge">${cellCount}&nbsp;cell${cellCount !== 1 ? 's' : ''}</span>
        </div>
      </div>
      <div class="nb-cells-list" id="nbcells-${i}">${cellRows}</div>
    </div>`;
  }).join('');
}

function toggleNbSite(i) {
  const hdr   = document.getElementById(`nbh-${i}`);
  const cells = document.getElementById(`nbcells-${i}`);
  if (!hdr || !cells) return;
  const isOpen = cells.classList.toggle('open');
  hdr.classList.toggle('open', isOpen);
  // Met à jour le caret texte (▶/▼) comme nb-conflicts-panel
  const caret = hdr.querySelector('.nb-caret');
  if (caret) caret.textContent = isOpen ? '▼' : '▶';
  hdr.closest('.nb-site-item')?.classList.toggle('open', isOpen);
}

function flyToNeighbor(siteId) {
  const entry = siteIndex[siteId];
  if (!entry) return;
  map.flyTo([entry.site.lat, entry.site.lon], 15, { duration: 1 });
}

// ── Recommandations conflits système ────────────────────────────────────────
let _sysRecoCache = {};  // key "src|cfPci" -> data

async function toggleSysReco(srcCan, cfPci, btnEl) {
  const key      = `${srcCan}|${cfPci}`;
  const panelId  = `sys-reco-${key.replace(/[^a-zA-Z0-9]/g, '_')}`;
  const existing = document.getElementById(panelId);

  // Toggle fermé
  if (existing) {
    existing.remove();
    btnEl.classList.remove('active');
    return;
  }
  btnEl.classList.add('active');
  btnEl.textContent = '…';

  try {
    let data = _sysRecoCache[key];
    if (!data) {
      const res = await pFetch('POST', 'sys-conflict-recommendations', {
        source_canonical: srcCan, conflict_pci: cfPci,
        threshold_km: _getRecoThresholdKm(),
      });
      data = await res.json();
      if (!res.ok) throw new Error(data.detail || data.error || 'Erreur');
      _sysRecoCache[key] = data;
    }
    btnEl.textContent = t('nb.reco');
    _renderSysRecoPanel(btnEl, panelId, data);
  } catch (err) {
    btnEl.textContent = t('nb.reco');
    btnEl.classList.remove('active');
    setStatus('Erreur recommandation : ' + err.message, 'error');
  }
}

function _renderSysRecoPanel(btnEl, panelId, data) {
  if (data.error) {
    const p = document.createElement('div');
    p.id = panelId;
    p.className = 'sys-reco-panel';
    p.innerHTML = `<span style="color:var(--danger)">${data.error}</span>`;
    btnEl.closest('.sys-conflict-item').appendChild(p);
    return;
  }

  const isCollision = data.conflict_type === 'collision';
  const typeLabel   = isCollision ? 'Collision' : 'Confusion';
  const nSites      = data.unique_conflict_sites?.length || 1;
  const nActions    = data.actions_needed || 1;

  let html = `<div class="sys-reco-header">
    <span class="sys-reco-type ${data.conflict_type}">${typeLabel}</span>
    <span class="sys-reco-subtitle">
      ${nSites} site${nSites > 1 ? 's' : ''} conflictuel${nSites > 1 ? 's' : ''}
      — ${nActions} action${nActions > 1 ? 's' : ''} requise${nActions > 1 ? 's' : ''}
    </span>
  </div>`;

  // ── Banner cause racine ────────────────────────────────────────────────────
  const rc = data.root_cause;
  if (rc && rc.appearances >= 2) {
    const rcTop = rc.pci_options?.[0];
    html += `<div class="sys-reco-rootcause">
      <span class="sys-reco-rc-icon">⚠️</span>
      <span>Cause racine probable : <strong>${escHtml(rc.site)}</strong> (PCI ${rc.current_pci})
      apparaît dans <strong>${rc.appearances}</strong> conflits.
      Fix global -> changer son PCI :
      <strong>${rcTop?.pci ?? '?'}</strong>
      ${rcTop?.min_dist_km ? `(${rcTop.min_dist_km} km)` : '(PCI libre)'}
      </span>
    </div>`;
  }

  // ── Actions ────────────────────────────────────────────────────────────────
  (data.actions || []).forEach((act, idx) => {
    const rm  = act.option_remove;
    const chg = act.option_pci;
    const isRmFeasible = rm?.feasible;

    html += `<div class="sys-reco-action">`;
    if (nActions > 1) html += `<div class="sys-reco-action-num">Action ${idx + 1} — cible : <strong>${escHtml(act.target_site)}</strong></div>`;

    if (!isCollision) {
      // Option A — Supprimer voisinage (confusion uniquement)
      html += `<div class="sys-reco-option ${isRmFeasible ? 'feasible' : 'blocked'}">
        <div class="sys-reco-opt-title">
          <span class="sys-reco-opt-icon">${isRmFeasible ? '✓' : '✕'}</span>
          Supprimer voisinage -> <strong>${escHtml(act.target_site)}</strong>
          <span style="color:var(--muted);font-size:9px;margin-left:4px">
            ${rm.distance_km != null ? rm.distance_km + ' km' : '?'} (seuil ${rm.threshold_km} km)
          </span>
        </div>`;
      if (isRmFeasible && rm.intermediate_sites?.length) {
        html += `<div class="sys-reco-opt-detail">
          Sites intermédiaires : <strong>${escHtml(rm.intermediate_sites.map(s => s.site_id).join(', '))}</strong>
        </div>`;
      } else if (!isRmFeasible && rm.reason) {
        html += `<div class="sys-reco-opt-detail"><em>${rm.reason}</em></div>`;
      }
      html += `</div>`;
    }

    // Option B — Changer PCI (toujours affichée)
    const topPci  = chg.pci_options?.[0];
    const sysPci  = chg.system_pci;
    const pciList = (chg.pci_options || []).map(p =>
      `<span class="sys-reco-pci-chip ${p.safe ? 'safe' : 'risky'}">${p.pci}${p.min_dist_km ? ` (${p.min_dist_km} km)` : ''}</span>`
    ).join(' ');
    const collisionLabel = isCollision ? ' (collision directe)' : '';

    html += `<div class="sys-reco-option feasible">
      <div class="sys-reco-opt-title">
        <span class="sys-reco-opt-icon">⚙</span>
        Changer PCI de <strong>${escHtml(chg.target_site)}</strong>${collisionLabel} :
        <strong>${chg.target_pci}</strong> ->
        <strong style="color:var(--ok)">${topPci?.pci ?? '?'}</strong>
        ${sysPci ? `<span class="sys-reco-sysref">Réf. système : ${sysPci}</span>` : ''}
      </div>
      <div class="sys-reco-opt-detail">
        Candidats (mod ${(chg.target_pci ?? 0) % 3}) : ${pciList || '—'}
        &nbsp;| ${chg.nb_count} voisins configurés
      </div>
    </div>`;

    html += `</div>`; // .sys-reco-action
  });

  const panel = document.createElement('div');
  panel.id        = panelId;
  panel.className = 'sys-reco-panel';
  panel.innerHTML = html;
  btnEl.closest('.sys-conflict-item').appendChild(panel);
}

// ── Lignes voisinage sur la carte ───────────────────────────────────────────
function drawNeighborLines(sourceSiteId, neighborsBySite) {
  clearNeighborLines();
  const srcEntry = siteIndex[sourceSiteId];
  if (!srcEntry || !map) return;

  const COLOR   = '#9b59b6';
  const srcLat  = srcEntry.site.lat;
  const srcLon  = srcEntry.site.lon;

  // Halo + tooltip permanent autour du site source
  const srcHalo = L.circle([srcLat, srcLon], {
    radius: 350, color: COLOR, weight: 3,
    fillColor: COLOR, fillOpacity: 0.18,
    pane: 'siteCirclePane', interactive: true,
  }).addTo(map);
  srcHalo.bindTooltip(escHtml(sourceSiteId), { permanent: true, direction: 'top', className: 'pinned-site-tooltip' });
  srcHalo.on('click', () => showPopup(srcEntry.site));
  neighborLines.push(srcHalo);

  neighborsBySite.forEach(nbSite => {
    const nbEntry = siteIndex[nbSite.canonical_id];
    if (!nbEntry) return;
    const nbLat = nbEntry.site.lat;
    const nbLon = nbEntry.site.lon;

    // Halo + tooltip permanent autour du site voisin
    const halo = L.circle([nbLat, nbLon], {
      radius: 250, color: COLOR, weight: 2,
      fillColor: COLOR, fillOpacity: 0.10,
      pane: 'siteCirclePane', interactive: true,
    }).addTo(map);
    halo.bindTooltip(escHtml(nbSite.canonical_id), { permanent: true, direction: 'top', className: 'pinned-site-tooltip' });
    halo.on('click', () => showPopup(nbEntry.site));

    // Ligne pointillée source -> voisin
    const line = L.polyline([[srcLat, srcLon], [nbLat, nbLon]], {
      color: COLOR, weight: 2, dashArray: '8 4', opacity: 0.8, interactive: false,
    }).addTo(map);

    // Label distance (même style que compare-sites)
    const label = _mapDistLabel(srcLat, srcLon, nbLat, nbLon, COLOR);
    label.addTo(map);

    neighborLines.push(halo, line, label);
  });
}

function clearNeighborLines() {
  neighborLines.forEach(l => { try { l.remove(); } catch (_) {} });
  neighborLines = [];
  if (typeof _clearSysLineHighlights === 'function') _clearSysLineHighlights();
  if (typeof _resetConflictLineKeys  === 'function') _resetConflictLineKeys();
  document.querySelectorAll('.sa-src-active').forEach(el => el.classList.remove('sa-src-active'));
}

