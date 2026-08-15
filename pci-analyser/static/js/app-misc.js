// ═══ app-misc.js — Mesure, sites épinglés, recherche, visibilité globale ═══ v12

// ── Outil de mesure multi-segments ──────────────────────────────────────────
function toggleMeasure() {
  if (!map) return;
  measureMode = !measureMode;
  const btn      = document.getElementById('measure-btn');
  const clearBtn = document.getElementById('measure-clear-btn');
  if (measureMode) {
    btn.classList.add('active');
    if (clearBtn) clearBtn.style.display = '';
    map.getContainer().style.cursor = 'crosshair';
    setStatus(t('meas.click-first'), '');
  } else {
    btn.classList.remove('active');
    if (clearBtn) clearBtn.style.display = 'none';
    map.getContainer().style.cursor = '';
    clearMeasureLayers();
    setStatus('', '');
  }
}

function clearMeasureLayers() {
  measureLayers.forEach(l => { try { l.remove(); } catch (_) {} });
  measureLayers = [];
  measureStart  = null;
  if (measureMode) setStatus(t('meas.click-start'), '');
}

function _distText(m) {
  return m >= 1000 ? `${(m / 1000).toFixed(2)} km` : `${Math.round(m)} m`;
}

// Label de distance au milieu d'une ligne — fond BLANC opaque avec bordure colorée,
// texte sombre : contraste maximal quel que soit le fond de la tuile carte.
// Utilisé par toutes les fonctions qui tracent une ligne avec distance sur la carte.
function _mapDistLabel(latA, lonA, latB, lonB, color) {
  const dist = L.latLng(latA, lonA).distanceTo(L.latLng(latB, lonB));
  const txt  = _distText(dist);
  const mid  = L.latLng((latA + latB) / 2, (lonA + lonB) / 2);
  return L.marker(mid, {
    icon: L.divIcon({
      html: `<div class="dist-label-chip" style="border-color:${color}">${txt}</div>`,
      className: '', iconSize: [0, 0], iconAnchor: [0, 0],
    }),
    interactive: false,
  });
}

// Chaque paire de clics = 1 segment indépendant.
// Clic 1 : pose le point de départ. Clic 2 : trace le segment, remet à zéro -> prêt pour un nouveau segment libre.
function onMeasureClick(latlng) {
  const dot = L.circleMarker(latlng, {
    radius: 5, color: '#fff', weight: 2,
    fillColor: '#e67e22', fillOpacity: 1, interactive: false,
  }).addTo(map);
  measureLayers.push(dot);

  if (!measureStart) {
    // Premier clic du segment — poser le départ
    measureStart = latlng;
    setStatus(t('meas.click-end'), '');
  } else {
    // Deuxième clic — tracer le segment et libérer
    const distText = _distText(measureStart.distanceTo(latlng));

    const line = L.polyline([measureStart, latlng], {
      color: '#e67e22', weight: 2, dashArray: '8 4', opacity: 0.9, interactive: false,
    }).addTo(map);
    const label = _mapDistLabel(measureStart.lat, measureStart.lng, latlng.lat, latlng.lng, '#e67e22').addTo(map);
    measureLayers.push(line, label);
    measureStart = null;   // reset — le prochain clic commencera un nouveau segment indépendant
    setStatus(t('meas.distance', {dist: distText}), 'ok');
  }
}

// Escape quitte le mode mesure
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && measureMode) toggleMeasure();
});

// ── Panneau comparaison sites ───────────────────────────────────────────────
function toggleSitesPanel() { switchRightTab('sites'); }

let _spMode = 'site'; // 'site' | 'pci'

function spSetMode(mode) {
  _spMode = mode;
  document.getElementById('sp-mode-site')?.classList.toggle('active', mode === 'site');
  document.getElementById('sp-mode-pci')?.classList.toggle('active',  mode === 'pci');
  document.getElementById('sp-site-search').style.display    = mode === 'site' ? '' : 'none';
  document.getElementById('sp-pci-search').style.display     = mode === 'pci'  ? '' : 'none';
  document.getElementById('sites-panel-list').style.display  = mode === 'site' ? '' : 'none';
  document.getElementById('sp-pci-results').style.display    = mode === 'pci'  ? '' : 'none';
  document.getElementById('sites-panel-footer').style.display = mode === 'site' ? '' : 'none';
  if (mode === 'pci') {
    document.getElementById('sp-pci-input')?.focus();
    onSpPciSearch();
  }
}

function onSpPciSearch() {
  const el  = document.getElementById('sp-pci-results');
  if (!el) return;
  const val = document.getElementById('sp-pci-input')?.value.trim();
  if (!val) {
    el.innerHTML = `<div style="padding:18px 14px;font-size:11px;color:var(--muted);text-align:center">${t('sp.pci-hint')}</div>`;
    return;
  }
  const pci = parseInt(val, 10);
  if (isNaN(pci) || pci < 0) {
    el.innerHTML = `<div style="padding:18px 14px;font-size:11px;color:var(--muted);text-align:center">${t('sp.pci-invalid')}</div>`;
    return;
  }
  if (!SITES.length) {
    el.innerHTML = `<div style="padding:18px 14px;font-size:11px;color:var(--muted);text-align:center">${t('sp.no-data')}</div>`;
    return;
  }

  const matches = [];
  SITES.forEach(site => {
    const matchSectors = [];
    site.sectors.forEach(sec => {
      const matchCells = sec.cells.filter(c => c.pci === pci);
      if (matchCells.length) matchSectors.push({ sec, cells: matchCells });
    });
    if (matchSectors.length) matches.push({ site, sectors: matchSectors });
  });

  if (!matches.length) {
    el.innerHTML = `<div style="padding:18px 14px;font-size:11px;color:var(--muted);text-align:center">${t('sp.no-site-pci', {pci})}</div>`;
    return;
  }

  const countLte = matches.filter(m => m.sectors.some(({sec}) => (sec.generation || 'LTE') !== 'NR')).length;
  const countNr  = matches.filter(m => m.sectors.some(({sec}) => sec.generation === 'NR')).length;
  const counterHtml = `<div class="sp-pci-counter">
    ${matches.length} site${matches.length > 1 ? 's' : ''}
    <span class="sp-pci-cnt-lte">4G&nbsp;:&nbsp;${countLte}</span>
    <span class="sp-pci-cnt-nr">5G&nbsp;:&nbsp;${countNr}</span>
  </div>`;
  el.innerHTML = counterHtml + matches.map(({ site, sectors }, idx) => {
    const genSet = [...new Set(sectors.map(({sec}) => sec.generation || 'LTE'))];
    const genBadges = genSet.map(g =>
      g === 'NR'
        ? '<span class="nb-gen-badge nb-gen-nr">5G</span>'
        : '<span class="nb-gen-badge nb-gen-lte">4G</span>'
    ).join('');

    const bodyHtml = sectors.map(({ sec, cells }) => {
      const proto      = sec.protocole || (sec.cells[0] && sec.cells[0].protocole) || '';
      const protoColor = proto === 'TDD' ? 'var(--tdd)' : (proto === 'FDD' ? 'var(--fdd)' : 'var(--t-muted)');
      const az         = sec.azimuth != null ? ` · Az ${sec.azimuth}°` : '';
      const label      = sec.label || sec.id || '';
      const protoTag   = proto
        ? `<span class="sp-pci-badge" style="color:${protoColor};border-color:${protoColor}">${proto}</span>`
        : '';
      const cellRows = cells.map(c => `<div class="nb-cell-row">
        <span class="nb-cell-name">${escHtml(c.name)}</span>
        <span class="nb-pci-tag">PCI ${c.pci}</span>
      </div>`).join('');
      return `<div class="sp-pci-sec-hdr">${protoTag}<span>${escHtml(label)}${az}</span></div>${cellRows}`;
    }).join('');

    return `<div class="sp-pci-site-entry" id="spe-${idx}">
      <div class="nb-site-hdr" id="sph-${idx}" onclick="_toggleSpPci(${idx})">
        <div class="nb-site-hdr-r1">
          <span class="nb-caret">▶</span>
          <span class="sp-pci-site-name" onclick="event.stopPropagation();flyToSite('${escJsAttr(site.site_id)}')">${escHtml(site.site_id)}</span>
        </div>
        <div class="nb-site-hdr-r2">
          ${genBadges}
          <span class="nb-pci-total-badge">${sectors.length} sect${sectors.length !== 1 ? 's' : ''}</span>
        </div>
      </div>
      <div class="nb-cells-list" id="spb-${idx}">${bodyHtml}</div>
    </div>`;
  }).join('');
}

function _toggleSpPci(idx) {
  const hdr   = document.getElementById(`sph-${idx}`);
  const body  = document.getElementById(`spb-${idx}`);
  const entry = document.getElementById(`spe-${idx}`);
  if (!hdr || !body) return;
  const isOpen = body.classList.toggle('open');
  hdr.classList.toggle('open', isOpen);
  entry?.classList.toggle('open', isOpen);
  const caret = hdr.querySelector('.nb-caret');
  if (caret) caret.textContent = isOpen ? '▼' : '▶';
}

function onSitesPanelSearch() {
  const q   = document.getElementById('sites-panel-input').value.trim().toLowerCase();
  const res = document.getElementById('sites-panel-results');
  if (!q || !Object.keys(siteIndex).length) { res.style.display = 'none'; res.innerHTML = ''; return; }
  const matches = Object.keys(siteIndex)
    .filter(id => id.toLowerCase().includes(q) && !pinnedSiteIds.includes(id))
    .slice(0, 8);
  if (!matches.length) { res.style.display = 'none'; res.innerHTML = ''; return; }
  res.innerHTML = matches.map(id =>
    `<div class="sites-panel-result-item" onclick="pinSite('${escJsAttr(id)}')">${escHtml(id)}</div>`
  ).join('');
  res.style.display = 'block';
}

function pinSite(siteId) {
  if (!siteIndex[siteId] || pinnedSiteIds.includes(siteId)) return;
  pinnedSiteIds.push(siteId);
  document.getElementById('sites-panel-input').value = '';
  document.getElementById('sites-panel-results').style.display = 'none';
  renderPinnedList();
  renderPinnedLayers();
  if (typeof _saveUiState === 'function') _saveUiState();
}

function unpinSite(siteId) {
  pinnedSiteIds = pinnedSiteIds.filter(id => id !== siteId);
  if (centralSiteId === siteId) centralSiteId = null;
  renderPinnedList();
  renderPinnedLayers();
  if (typeof _saveUiState === 'function') _saveUiState();
}

function clearPinnedSites() {
  pinnedSiteIds = [];
  centralSiteId = null;
  renderPinnedList();
  renderPinnedLayers();
  if (typeof _saveUiState === 'function') _saveUiState();
}

function setCentralSite(siteId) {
  centralSiteId = (centralSiteId === siteId) ? null : siteId;
  renderPinnedList();
  renderPinnedLayers();
  if (typeof _saveUiState === 'function') _saveUiState();
}

function renderPinnedList() {
  const list = document.getElementById('sites-panel-list');
  if (!list) return;
  if (!pinnedSiteIds.length) {
    list.innerHTML = `<div style="padding:18px 14px;font-size:11px;color:var(--muted);text-align:center">${t('sp.site-hint')}</div>`;
    return;
  }
  list.innerHTML = pinnedSiteIds.map((id, i) => {
    const site    = siteIndex[id] ? siteIndex[id].site : null;
    const detail  = site ? `<span style="color:var(--muted);font-size:10px;">${site.sectors.length} sect.</span>` : '';
    const isCentral = centralSiteId === id;
    const idAttr = escJsAttr(id);
    return `<div class="pinned-site-item${isCentral ? ' pinned-central' : ''}">
      <button class="pinned-central-btn${isCentral ? ' active' : ''}"
              onclick="setCentralSite('${idAttr}')" title="Définir comme site central">⊙</button>
      <span class="pinned-site-num">${i + 1}</span>
      <div class="pinned-site-name">
        <span onclick="flyToSite('${idAttr}')">${escHtml(id)}</span><br>${detail}
      </div>
      <button class="pinned-site-remove" onclick="unpinSite('${idAttr}')">&times;</button>
    </div>`;
  }).join('');
}

function renderPinnedLayers() {
  pinnedLayers.forEach(l => { try { l.remove(); } catch (_) {} });
  pinnedLayers = [];
  if (!map) return;

  const sites = pinnedSiteIds
    .map(id => siteIndex[id] ? siteIndex[id].site : null)
    .filter(Boolean);

  if (!sites.length) return;

  // Halos + labels permanents pour tous les sites
  sites.forEach(site => {
    const isCentral = centralSiteId === site.site_id;
    const halo = L.circle([site.lat, site.lon], {
      radius:      isCentral ? 350 : 250,
      color:       '#58a6ff',
      weight:      isCentral ? 3 : 2,
      fillColor:   '#58a6ff',
      fillOpacity: isCentral ? 0.18 : 0.10,
      pane:        'siteCirclePane', interactive: true,
    }).addTo(map);
    halo.bindTooltip(escHtml(site.site_id), {
      permanent: true, direction: 'top', className: 'pinned-site-tooltip',
    });
    halo.on('click', () => showPopup(siteIndex[site.site_id].site));
    pinnedLayers.push(halo);
  });

  const central = centralSiteId ? sites.find(s => s.site_id === centralSiteId) : null;

  if (central) {
    // ── Mode étoile : lignes du site central vers chacun des autres ──────────
    const others = sites.filter(s => s.site_id !== centralSiteId);

    others.forEach(site => {
      // Ligne centrale -> site
      const line = L.polyline([[central.lat, central.lon], [site.lat, site.lon]], {
        color: '#58a6ff', weight: 2, dashArray: '8 4', opacity: 0.8, interactive: false,
      }).addTo(map);
      // Label de distance sur la ligne
      const label = _mapDistLabel(central.lat, central.lon, site.lat, site.lon, '#58a6ff');
      label.addTo(map);
      pinnedLayers.push(line, label);
    });

    // Distances entre sites non-centraux consécutifs — label seul, pas de ligne
    for (let i = 0; i < others.length - 1; i++) {
      const a = others[i], b = others[i + 1];
      const label = _mapDistLabel(a.lat, a.lon, b.lat, b.lon, '#8b949e');
      label.addTo(map);
      pinnedLayers.push(label);
    }
  } else {
    // ── Mode chaîne : lignes entre sites consécutifs ─────────────────────────
    for (let i = 0; i < sites.length - 1; i++) {
      const a = sites[i], b = sites[i + 1];
      const line = L.polyline([[a.lat, a.lon], [b.lat, b.lon]], {
        color: '#58a6ff', weight: 2, dashArray: '8 4', opacity: 0.75, interactive: false,
      }).addTo(map);
      const label = _mapDistLabel(a.lat, a.lon, b.lat, b.lon, '#58a6ff');
      label.addTo(map);
      pinnedLayers.push(line, label);
    }
  }
}

// ── Recherche sites ─────────────────────────────────────────────────────────
function onSiteSearch() {
  const q    = document.getElementById('site-search').value.trim().toLowerCase();
  const res  = document.getElementById('search-results');
  const bar  = document.getElementById('search-bar');
  if (!q) { res.style.display = 'none'; return; }
  const matches = Object.keys(siteIndex).filter(id => id.toLowerCase().includes(q)).slice(0, 10);
  if (!matches.length) { res.style.display = 'none'; return; }
  // Positionner en fixed sous la barre de recherche (pas clippé par overflow:hidden du top-bar)
  const rect = bar.getBoundingClientRect();
  res.style.top  = (rect.bottom + 4) + 'px';
  res.style.left = rect.left + 'px';
  res.innerHTML  = matches.map(id => `<div class="search-result-item" onclick="selectSite('${escJsAttr(id)}')">${escHtml(id)}</div>`).join('');
  res.style.display = 'block';
}

function onSearchKey(e) {
  if (e.key === 'Escape') { document.getElementById('search-results').style.display = 'none'; document.getElementById('site-search').value = ''; }
  if (e.key === 'Enter')  { const f = document.querySelector('.search-result-item'); if (f) f.click(); }
}

function selectSite(siteId) {
  document.getElementById('search-results').style.display = 'none';
  document.getElementById('site-search').value = siteId;
  flyToSite(siteId);
}

// ── Visibilite globale ──────────────────────────────────────────────────────
// Vérifie uniquement les filtres proto + génération, sans le filtre PCI.
function siteVisibleGenProto(site) {
  return site.sectors.some(s => s.cells.some(c => {
    const protoOk = selectedProtocoles.has(c.protocole);
    const gen     = c.generation || s.generation || 'LTE';
    const genOk   = gen === 'NR' ? selectedGenerations.has('NR') : selectedGenerations.has('LTE');
    return protoOk && genOk;
  }));
}

function updateVisibility() {
  if (!map) return;
  let visible = 0;

  siteCircles.forEach(entry => {
    const { circle, site } = entry;
    const passesGenProto = siteVisibleGenProto(site);

    if (activePCIFilter !== null) {
      // Filtre PCI actif : masquer seulement si proto/gen KO,
      // sinon griser les sites sans ce PCI plutôt que les cacher.
      if (!passesGenProto) {
        circle.remove();
        entry.greyed = false;
      } else {
        circle.addTo(map);
        const hasPCI = site.sectors.some(s => s.cells.some(c => c.pci === activePCIFilter));
        entry.greyed = !hasPCI;
        if (hasPCI) {
          visible++;
          const _col1 = entry.conflictColor ?? '#4a6890';
          circle.setStyle({ color: _col1, fillColor: _col1,
                            fillOpacity: 0.5, opacity: 1 });
        } else {
          circle.setStyle({ color: '#4a5568', fillColor: '#4a5568',
                            fillOpacity: 0.12, opacity: 0.35 });
        }
      }
    } else {
      // Comportement normal : afficher / cacher selon proto+gen.
      entry.greyed = false;
      if (passesGenProto) {
        circle.addTo(map);
        visible++;
        const _col2 = entry.conflictColor ?? '#4a6890';
        circle.setStyle({ color: _col2, fillColor: _col2,
                          fillOpacity: 0.5, opacity: 1 });
      } else {
        circle.remove();
      }
    }
  });

  document.getElementById('visible-count').textContent = visible;
  updateSectorVisibility();
}



