// ═══ app-sys-lines.js — Lignes conflits système, filtre PCI voisinage ═══

// ── Conflit système : clic -> sidebar voisinage filtré + lignes ─────────────
async function showSysConflictLine(srcCan, cfCan, srcPci, cfPci, type) {
  const key = `${srcCan}|${cfCan}|${srcPci}|${cfPci}`;

  if (activeSysKey === key) {
    // Toggle off
    clearSysLine();
    closeNeighborsSidebar();
    document.querySelectorAll('.sys-conflict-item').forEach(el => el.classList.remove('sys-active'));
    return;
  }

  clearSysLine();
  clearConflictLine();
  activeSysKey = key;

  document.querySelectorAll('.sys-conflict-item').forEach(el => el.classList.remove('sys-active'));
  document.querySelectorAll(`[data-sys-key="${key}"]`).forEach(el => el.classList.add('sys-active'));

  await _openSysNeighborView(srcCan, cfCan, cfPci);
}

async function _openSysNeighborView(srcCan, cfCan, cfPci) {
  switchRightTab('voisinage', true);
  neighborsSidebarOpen = true;
  neighborsSiteId    = srcCan;
  document.getElementById('neighbors-sidebar-title').textContent = srcCan;
  document.getElementById('neighbors-sidebar-count').textContent = `PCI ${cfPci}`;
  document.getElementById('neighbors-sidebar-body').innerHTML =
    `<div style="padding:14px 12px;font-size:11px;color:var(--muted)">Chargement...</div>`;

  // Toujours dessiner la ligne directe + sites avec même PCI (même sans voisinage)
  _drawSysDirectLine(srcCan, cfCan, cfPci);

  if (!neighborsLoaded) {
    document.getElementById('neighbors-sidebar-body').innerHTML =
      `<div style="padding:14px 12px;font-size:11px;color:var(--muted)">
       Chargez les fichiers de voisinage pour voir les liens complets.</div>`;
    return;
  }

  try {
    const res  = await pFetch('GET', `neighbors/${encodeURIComponent(srcCan)}`);
    const data = await res.json();

    if (!res.ok || !data.neighbors_by_site) {
      document.getElementById('neighbors-sidebar-body').innerHTML =
        `<div style="padding:14px 12px;font-size:11px;color:var(--muted)">
         Voisinage non disponible pour ${srcCan}.</div>`;
      return;
    }

    lastNeighborsData = data;

    const pciNeighbors = (data.neighbors_by_site || []).filter(nb => {
      const e = siteIndex[nb.canonical_id];
      return e && e.site.sectors.some(s => s.cells.some(c => c.pci === cfPci));
    });

    document.getElementById('neighbors-sidebar-count').textContent =
      `${pciNeighbors.length} voisin(s) · PCI ${cfPci}`;

    _renderSysNeighborList(pciNeighbors, cfCan, cfPci);
    // Remplacer le dessin par la version complète avec voisins déclarés
    _drawSysNeighborLines(srcCan, pciNeighbors, cfCan, cfPci);

  } catch (err) {
    // Ligne directe déjà visible, juste signaler l'erreur
    document.getElementById('neighbors-sidebar-body').innerHTML =
      `<div style="padding:14px 12px;font-size:11px;color:var(--danger)">Erreur réseau</div>`;
  }
}

// Ligne directe + sites avec même PCI dans les données chargées
function _drawSysDirectLine(srcCan, cfCan, cfPci) {
  clearNeighborLines();
  if (!map) return;

  const RED    = '#e74c3c';
  const ORANGE = '#e67e22';
  const srcE   = siteIndex[srcCan];
  const cfE    = siteIndex[cfCan];

  // Si source hors carte : juste flyTo le site conflit s'il existe
  if (!srcE) {
    if (cfE) map.flyTo([cfE.site.lat, cfE.site.lon], 14, { animate: true });
    return;
  }

  const srcLat = srcE.site.lat, srcLon = srcE.site.lon;
  const bounds = [[srcLat, srcLon]];

  // Halo source (orange)
  const srcHalo = L.circle([srcLat, srcLon], {
    radius: 350, color: ORANGE, weight: 3,
    fillColor: ORANGE, fillOpacity: 0.15, pane: 'siteCirclePane', interactive: true,
  }).addTo(map);
  srcHalo.bindTooltip(escHtml(srcCan), { permanent: true, direction: 'top', className: 'pinned-site-tooltip' });
  srcHalo.on('click', () => showPopup(srcE.site));
  neighborLines.push(srcHalo);

  // Ligne rouge vers le site conflit direct s'il est dans la carte
  if (cfE) {
    const cfLat = cfE.site.lat, cfLon = cfE.site.lon;
    const outer = L.polyline([[srcLat, srcLon], [cfLat, cfLon]], { color:'#fff', weight:6, opacity:.4, interactive:false }).addTo(map);
    const line  = L.polyline([[srcLat, srcLon], [cfLat, cfLon]], { color:RED, weight:3, dashArray:'10 5', opacity:1, interactive:false }).addTo(map);
    const lbl   = _mapDistLabel(srcLat, srcLon, cfLat, cfLon, RED);
    lbl.addTo(map);
    const cfHalo = L.circle([cfLat, cfLon], {
      radius: 300, color: RED, weight: 3,
      fillColor: RED, fillOpacity: 0.15, pane: 'siteCirclePane', interactive: true,
    }).addTo(map);
    cfHalo.bindTooltip(escHtml(cfCan), { permanent: true, direction: 'top', className: 'pinned-site-tooltip' });
    cfHalo.on('click', () => showPopup(cfE.site));
    neighborLines.push(outer, line, lbl, cfHalo);
    bounds.push([cfLat, cfLon]);
  }

  if (bounds.length > 1) {
    map.fitBounds(bounds, { padding: [80, 80], maxZoom: 15, animate: true });
  } else {
    map.flyTo([srcLat, srcLon], 14, { animate: true });
  }

  if (typeof _highlightSectorsForPci === 'function') {
    _highlightSectorsForPci([srcCan, cfCan].filter(Boolean), cfPci);
  }
}

// Liste sidebar filtrée pour conflit système
function _renderSysNeighborList(pciNeighbors, cfCan, cfPci) {
  const body = document.getElementById('neighbors-sidebar-body');
  if (!pciNeighbors.length) {
    body.innerHTML = `<div style="padding:14px 12px;font-size:11px;color:var(--muted)">
      Aucun voisin topologique avec PCI ${cfPci} trouvé dans l'analyse.</div>`;
    return;
  }

  const RED    = '#e74c3c';
  const ORANGE = '#e67e22';

  body.innerHTML = pciNeighbors.map((site, i) => {
    const isDirect = site.canonical_id === cfCan;
    const COLOR    = isDirect ? RED : ORANGE;
    const nbEntry  = siteIndex[site.canonical_id];

    // Distance du site source
    const srcEntry = siteIndex[neighborsSiteId];
    let distTxt = '';
    if (srcEntry && nbEntry) {
      const d = L.latLng(srcEntry.site.lat, srcEntry.site.lon)
                  .distanceTo(L.latLng(nbEntry.site.lat, nbEntry.site.lon));
      distTxt = _distText(d);
    }

    // Cellules du voisin ayant cfPci dans les données d'analyse
    const cfCells = nbEntry
      ? nbEntry.site.sectors.flatMap(s =>
          s.cells.filter(c => c.pci === cfPci).map(c => ({ name: c.name, pci: c.pci, sector: s.label }))
        )
      : [];

    const conflictBadge = isDirect
      ? `<span class="sys-nb-badge-conflit">CONFLIT</span>` : '';

    const cellRows = cfCells.length
      ? cfCells.map(c => `
          <div class="sys-nb-cell-row">
            <span class="nb-sector-badge">${escHtml(c.sector)}</span>
            <span class="sys-nb-cellname">${escHtml(c.name)}</span>
            <span class="sys-nb-pci-badge" style="background:${COLOR}22;color:${COLOR};border:1px solid ${COLOR}44">PCI ${c.pci}</span>
          </div>`).join('')
      : `<div style="padding:4px 0;font-size:10px;color:var(--muted)">PCI ${cfPci} non trouvé dans l'analyse.</div>`;

    return `<div class="sys-nb-item" style="border-left-color:${COLOR}">
      <div class="sys-nb-header" id="sysnbh-${i}" onclick="toggleSysNbItem(${i})">
        <span style="width:8px;height:8px;border-radius:50%;background:${COLOR};flex-shrink:0;display:inline-block;"></span>
        <span class="sys-nb-name"
              onclick="event.stopPropagation();flyToNeighbor('${escJsAttr(site.canonical_id)}')">${escHtml(site.canonical_id)}</span>
        ${conflictBadge}
        <span class="sys-nb-dist">${distTxt}</span>
        <span class="nb-site-caret">▶</span>
      </div>
      <div class="sys-nb-cells" id="sysnbc-${i}">${cellRows}</div>
    </div>`;
  }).join('');
}

function toggleSysNbItem(i) {
  const h = document.getElementById(`sysnbh-${i}`);
  const c = document.getElementById(`sysnbc-${i}`);
  if (!h || !c) return;
  const open = c.classList.toggle('open');
  h.classList.toggle('open', open);
}

// Lignes carte : rouge vers le site en conflit direct, orange vers les autres voisins
function _drawSysNeighborLines(srcCan, pciNeighbors, cfCan, cfPci) {
  clearNeighborLines();
  const srcEntry = siteIndex[srcCan];
  if (!srcEntry || !map) return;

  const RED    = '#e74c3c';
  const ORANGE = '#e67e22';
  const srcLat = srcEntry.site.lat, srcLon = srcEntry.site.lon;
  const bounds = [[srcLat, srcLon]];

  // Halo source
  const srcHalo = L.circle([srcLat, srcLon], {
    radius: 350, color: ORANGE, weight: 3,
    fillColor: ORANGE, fillOpacity: 0.15, pane: 'siteCirclePane', interactive: true,
  }).addTo(map);
  srcHalo.bindTooltip(escHtml(srcCan), { permanent: true, direction: 'top', className: 'pinned-site-tooltip' });
  srcHalo.on('click', () => showPopup(srcEntry.site));
  neighborLines.push(srcHalo);

  // Si cfCan est dans la carte mais pas dans les voisins déclarés → rouge quand même
  const pciNeighborIds = new Set(pciNeighbors.map(nb => nb.canonical_id));
  const cfEntry = siteIndex[cfCan];
  if (cfEntry && !pciNeighborIds.has(cfCan)) {
    const cfLat = cfEntry.site.lat, cfLon = cfEntry.site.lon;
    const outer = L.polyline([[srcLat, srcLon], [cfLat, cfLon]], { color:'#fff', weight:6, opacity:.4, interactive:false }).addTo(map);
    const line  = L.polyline([[srcLat, srcLon], [cfLat, cfLon]], { color:RED, weight:3, dashArray:'10 5', opacity:1, interactive:false }).addTo(map);
    const lbl   = _mapDistLabel(srcLat, srcLon, cfLat, cfLon, RED);
    lbl.addTo(map);
    const cfHalo = L.circle([cfLat, cfLon], {
      radius: 300, color: RED, weight: 3,
      fillColor: RED, fillOpacity: 0.15, pane: 'siteCirclePane', interactive: true,
    }).addTo(map);
    cfHalo.bindTooltip(escHtml(cfCan), { permanent: true, direction: 'top', className: 'pinned-site-tooltip' });
    cfHalo.on('click', () => showPopup(cfEntry.site));
    neighborLines.push(outer, line, lbl, cfHalo);
    bounds.push([cfLat, cfLon]);
  }

  // Voisins déclarés avec le même PCI
  pciNeighbors.forEach(nbSite => {
    const nbEntry = siteIndex[nbSite.canonical_id];
    if (!nbEntry) return;
    const nbLat = nbEntry.site.lat, nbLon = nbEntry.site.lon;
    const isDirect = nbSite.canonical_id === cfCan;
    const C = isDirect ? RED : ORANGE;

    const halo = L.circle([nbLat, nbLon], {
      radius: isDirect ? 300 : 250,
      color: C, weight: isDirect ? 3 : 2,
      fillColor: C, fillOpacity: isDirect ? 0.15 : 0.10,
      pane: 'siteCirclePane', interactive: true,
    }).addTo(map);
    halo.bindTooltip(escHtml(nbSite.canonical_id), { permanent: true, direction: 'top', className: 'pinned-site-tooltip' });
    halo.on('click', () => showPopup(nbEntry.site));

    const line = L.polyline([[srcLat, srcLon], [nbLat, nbLon]], {
      color: C, weight: isDirect ? 3 : 2,
      dashArray: '8 4', opacity: isDirect ? 1 : 0.8, interactive: false,
    }).addTo(map);

    const label = _mapDistLabel(srcLat, srcLon, nbLat, nbLon, C);
    label.addTo(map);

    neighborLines.push(halo, line, label);
    bounds.push([nbLat, nbLon]);
  });

  if (bounds.length > 1) {
    map.fitBounds(bounds, { padding: [60, 60], maxZoom: 14, animate: true });
  } else {
    map.flyTo([srcLat, srcLon], 14, { animate: true });
  }

  if (typeof _highlightSectorsForPci === 'function' && cfPci != null) {
    _highlightSectorsForPci([srcCan, ...pciNeighbors.map(nb => nb.canonical_id)], cfPci);
  }
}

function clearSysLine() {
  // La ligne système utilise maintenant neighborLines — pas de couches séparées
  // Mais on garde les refs pour compatibilité avec _drawSysDirectLine
  if (activeSysLine)      { activeSysLine.remove();      activeSysLine      = null; }
  if (activeSysLineOuter) { activeSysLineOuter.remove();  activeSysLineOuter = null; }
  if (activeSysLineLabel) { activeSysLineLabel.remove();  activeSysLineLabel = null; }
  activeSysKey = null;
}

// ── Visualisation depuis le résumé : source → tous ses sites conflictuels ──

let _activeSrcVisKey = null;

function _showSrcConflictLines(srcCan, cfPci) {
  const key = `${srcCan}|${cfPci}`;

  // Toggle off si déjà actif
  if (_activeSrcVisKey === key) {
    clearNeighborLines();
    _activeSrcVisKey = null;
    document.querySelectorAll('.sa-src-item').forEach(el => el.classList.remove('sa-src-active'));
    return;
  }

  clearNeighborLines();
  clearSysLine();
  _activeSrcVisKey = key;

  // Marquer l'item actif visuellement
  document.querySelectorAll('.sa-src-item').forEach(el => el.classList.remove('sa-src-active'));
  // Trouver et marquer l'élément cliqué (cherche par contenu)
  document.querySelectorAll('.sa-src-item.sa-src-clickable').forEach(el => {
    if (el.querySelector('strong')?.textContent.trim() === srcCan)
      el.classList.add('sa-src-active');
  });

  const srcE = siteIndex[srcCan];
  if (!srcE || !map) return;

  const RED    = '#e74c3c';
  const ORANGE = '#e67e22';
  const srcLat = srcE.site.lat, srcLon = srcE.site.lon;
  const bounds = [[srcLat, srcLon]];

  // Halo source
  const srcHalo = L.circle([srcLat, srcLon], {
    radius: 380, color: ORANGE, weight: 3,
    fillColor: ORANGE, fillOpacity: 0.18, pane: 'siteCirclePane', interactive: true,
  }).addTo(map);
  srcHalo.bindTooltip(escHtml(srcCan), { permanent: true, direction: 'top', className: 'pinned-site-tooltip' });
  srcHalo.on('click', () => showPopup(srcE.site));
  neighborLines.push(srcHalo);

  // Récupérer tous les sites conflictuels pour ce source + cfPci
  const cfCans = [...new Set(
    sysConflicts
      .filter(cf => cf.source_canonical === srcCan && cf.conflict_pci === cfPci)
      .map(cf => cf.conflict_canonical)
      .filter(Boolean)
  )];

  cfCans.forEach(cfCan => {
    const cfE = siteIndex[cfCan];
    if (!cfE) return;
    const cfLat = cfE.site.lat, cfLon = cfE.site.lon;

    const outer = L.polyline([[srcLat, srcLon], [cfLat, cfLon]],
      { color: '#fff', weight: 6, opacity: .4, interactive: false }).addTo(map);
    const line  = L.polyline([[srcLat, srcLon], [cfLat, cfLon]],
      { color: RED, weight: 3, dashArray: '10 5', opacity: 1, interactive: false }).addTo(map);
    const lbl   = _mapDistLabel(srcLat, srcLon, cfLat, cfLon, RED);
    lbl.addTo(map);

    const cfHalo = L.circle([cfLat, cfLon], {
      radius: 300, color: RED, weight: 3,
      fillColor: RED, fillOpacity: 0.15, pane: 'siteCirclePane', interactive: true,
    }).addTo(map);
    cfHalo.bindTooltip(`${escHtml(cfCan)} · PCI ${cfPci}`, { permanent: true, direction: 'top', className: 'pinned-site-tooltip' });
    cfHalo.on('click', () => showPopup(cfE.site));

    neighborLines.push(outer, line, lbl, cfHalo);
    bounds.push([cfLat, cfLon]);
  });

  if (bounds.length > 1) {
    map.fitBounds(bounds, { padding: [80, 80], maxZoom: 15, animate: true });
  } else {
    map.flyTo([srcLat, srcLon], 14, { animate: true });
  }

  if (typeof _highlightSectorsForPci === 'function') {
    _highlightSectorsForPci([srcCan, ...cfCans], cfPci);
  }
}

// ── Visualisation groupe : tous les sites sources + conflictuels pour un PCI ──

let _activeGroupLinesKey = null;
let _groupLinesBtn       = null;

function _drawGroupAllLines(cfSiteIds, srcSiteIds, cfPci, btnEl) {
  const key = [...cfSiteIds, ...srcSiteIds].join('|');

  // Toggle off si déjà actif avec le même groupe
  if (_activeGroupLinesKey === key) {
    clearNeighborLines();
    _activeGroupLinesKey = null;
    if (_groupLinesBtn) { _groupLinesBtn.classList.remove('sa-nb-btn-active'); _groupLinesBtn = null; }
    return;
  }

  clearNeighborLines();
  clearSysLine();
  if (_groupLinesBtn) { _groupLinesBtn.classList.remove('sa-nb-btn-active'); _groupLinesBtn = null; }
  _activeGroupLinesKey = key;
  _groupLinesBtn = btnEl;
  if (btnEl) btnEl.classList.add('sa-nb-btn-active');

  if (!map) return;

  const RED    = '#e74c3c';
  const ORANGE = '#e67e22';
  const bounds = [];
  const cfSet  = new Set(cfSiteIds);
  const srcSet = new Set(srcSiteIds);

  // Halos orange pour les sites sources
  srcSiteIds.forEach(siteId => {
    const entry = siteIndex[siteId];
    if (!entry?.site) return;
    const { lat, lon } = entry.site;
    const halo = L.circle([lat, lon], {
      radius: 380, color: ORANGE, weight: 3,
      fillColor: ORANGE, fillOpacity: 0.15, pane: 'siteCirclePane', interactive: true,
    }).addTo(map);
    halo.bindTooltip(escHtml(siteId), { permanent: true, direction: 'top', className: 'pinned-site-tooltip' });
    halo.on('click', () => showPopup(entry.site));
    neighborLines.push(halo);
    bounds.push([lat, lon]);
  });

  // Halos rouges pour les sites conflictuels (porteurs du PCI)
  cfSiteIds.forEach(siteId => {
    const entry = siteIndex[siteId];
    if (!entry?.site) return;
    const { lat, lon } = entry.site;
    const halo = L.circle([lat, lon], {
      radius: 300, color: RED, weight: 3,
      fillColor: RED, fillOpacity: 0.15, pane: 'siteCirclePane', interactive: true,
    }).addTo(map);
    halo.bindTooltip(escHtml(siteId), { permanent: true, direction: 'top', className: 'pinned-site-tooltip' });
    halo.on('click', () => showPopup(entry.site));
    neighborLines.push(halo);
    bounds.push([lat, lon]);
  });

  // Traits entre chaque paire (source → conflit) trouvée dans sysConflicts
  const drawn = new Set();
  (sysConflicts || []).forEach(cf => {
    const srcCan = cf.source_canonical;
    const cfCan  = cf.conflict_canonical;
    if (!srcSet.has(srcCan) || !cfSet.has(cfCan)) return;
    const pairKey = `${srcCan}|${cfCan}`;
    if (drawn.has(pairKey)) return;
    drawn.add(pairKey);
    const srcE = siteIndex[srcCan];
    const cfE  = siteIndex[cfCan];
    if (!srcE || !cfE) return;
    const srcLat = srcE.site.lat, srcLon = srcE.site.lon;
    const cfLat  = cfE.site.lat,  cfLon  = cfE.site.lon;
    const outer = L.polyline([[srcLat, srcLon], [cfLat, cfLon]],
      { color: '#fff', weight: 6, opacity: .4, interactive: false }).addTo(map);
    const line  = L.polyline([[srcLat, srcLon], [cfLat, cfLon]],
      { color: RED, weight: 2, dashArray: '10 5', opacity: .8, interactive: false }).addTo(map);
    const lbl   = _mapDistLabel(srcLat, srcLon, cfLat, cfLon, RED);
    lbl.addTo(map);
    neighborLines.push(outer, line, lbl);
  });

  if (bounds.length > 1) {
    map.fitBounds(bounds, { padding: [80, 80], maxZoom: 13, animate: true });
  } else if (bounds.length === 1) {
    map.flyTo(bounds[0], 14, { animate: true });
  }

  if (typeof _highlightSectorsForPci === 'function') {
    _highlightSectorsForPci([...cfSiteIds, ...srcSiteIds], cfPci);
  }
}

function _resetConflictLineKeys() {
  _activeSrcVisKey     = null;
  _activeGroupLinesKey = null;
  if (_groupLinesBtn) { _groupLinesBtn.classList.remove('sa-nb-btn-active'); _groupLinesBtn = null; }
}
// ============================================================================
