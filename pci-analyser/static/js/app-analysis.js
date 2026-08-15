// ═══ app-analysis.js — Apply-PCI, patch analyse, reset, utilitaires, secteurs ═══

// ── Exports ─────────────────────────────────────────────────────────────────

// ── Appliquer une recommandation PCI ────────────────────────────────────────
async function applyPCI(e, sectorId, newPci) {
  e.stopPropagation();
  const radius = parseInt(document.getElementById('radius-input').value, 10) || 10000;
  showSpinner(t('a.applying', {pci: newPci}));
  try {
    const res  = await pFetch('POST', 'apply-pci', { sector_id: sectorId, new_pci: newPci, conflict_radius_m: radius });
    const data = await res.json();
    hideSpinner();
    if (!res.ok) { setStatus(data.detail || data.error || 'Erreur', 'error'); return; }
    patchAnalysis(data);
    setStatus(t('a.applied', {pci: newPci, sector: sectorId}), 'ok');
  } catch (err) {
    hideSpinner();
    setStatus(t('a.net-err', {msg: err.message}), 'error');
  }
}

// ── Mise à jour partielle après apply-pci ───────────────────────────────────
// Gère deux formats :
//   data.type === 'patch' -> seuls data.changed_sites sont envoyés (rapide)
//   sinon                 -> data.sites complet (fallback)
function patchAnalysis(data) {
  const listEl    = document.getElementById('conflict-list');
  const scrollTop = listEl ? listEl.scrollTop : 0;

  // Construire la map des sites modifiés
  const changedMap = {};
  if (data.type === 'patch') {
    (data.changed_sites || []).forEach(s => { changedMap[s.site_id] = s; });
    // Mettre à jour SITES en remplaçant seulement les sites modifiés
    SITES = SITES.map(s => changedMap[s.site_id] || s);
  } else {
    (data.sites || []).forEach(s => { changedMap[s.site_id] = s; });
    SITES = data.sites || SITES;
  }

  // Stabiliser l'index de conflit actif par contenu (pas par position)
  if (activeConflictKey) {
    const [sa, sb, pciStr] = activeConflictKey.split('|');
    const pci = parseInt(pciStr, 10);
    const newIdx = (data.conflicts || []).findIndex(c =>
      c.pci === pci &&
      ((c.sector_a === sa && c.sector_b === sb) || (c.sector_a === sb && c.sector_b === sa))
    );
    if (newIdx < 0) {
      clearConflictLine();
      activeConflictIndex = null;
    } else {
      activeConflictIndex = newIdx;
    }
  }

  CONFLICTS = data.conflicts || CONFLICTS;
  if (typeof invalidateStatsCache === 'function') invalidateStatsCache();

  // Mettre à jour la référence site (couleurs gérées par refreshSiteColors)
  siteCircles.forEach(entry => {
    const newSite = changedMap[entry.site.site_id];
    if (!newSite) return;
    entry.site = newSite;
    if (siteIndex[newSite.site_id]) siteIndex[newSite.site_id].site = newSite;
  });

  // Mettre à jour couleurs et tooltips des cônes (uniquement les secteurs changed)
  sectorLayers.forEach(sl => {
    const newSite = changedMap[sl.site.site_id];
    if (!newSite) return;
    const newSec = newSite.sectors.find(s => s.id === sl.sector.id);
    if (!newSec) return;
    if (sl.polygon) {
      if (newSec.cone_color !== sl.sector.cone_color)
        sl.polygon.setStyle({ color: newSec.cone_color, fillColor: newSec.cone_color });
      const pciList = [...new Set(newSec.cells.map(c => c.pci))].join(', ');
      sl.polygon.setTooltipContent(`${newSec.label} — Az:${newSec.azimuth}&deg; — PCI: ${pciList}`);
    }
    sl.sector = newSec;
    sl.site   = newSite;
  });

  // Rafraîchir le popup si son site a été modifié
  if (activePopupSiteId && changedMap[activePopupSiteId]) {
    showPopup(changedMap[activePopupSiteId]);
  }

  refreshSiteColors();
  buildConflictPanel();
  if (listEl) listEl.scrollTop = scrollTop;

  updateVisibility();
  updateSectorVisibility();

  const s = data.stats;
  const cfMsg = conflictsAnalyzed ? `${s.total_conflicts} conflits inter` : t('a.cf-no-analysis');
  setStatus(`${s.total_sites} sites | ${s.total_cells} cellules | ${cfMsg} | ${s.sites_with_intra} anomalies intra`, 'ok');
  
  if (data.files) updateFilesChip(data.files);
}

// ── Réinitialiser le working set ────────────────────────────────────────────
async function resetWorking() {
  showSpinner(t('a.resetting'));
  try {
    const res  = await pFetch('POST', 'reset-working');
    const data = await res.json();
    hideSpinner();
    if (!res.ok) { setStatus(data.detail || data.error || 'Erreur', 'error'); return; }
    renderAnalysis(data);
    setStatus(t('a.reset-done'), 'ok');
  } catch (err) {
    hideSpinner();
    setStatus(t('a.net-err', {msg: err.message}), 'error');
  }
}

// ── Utilitaires ─────────────────────────────────────────────────────────────
function setStatus(msg, type = '') {
  const el = document.getElementById('status-msg');
  el.textContent = msg;
  el.className   = 'sb-status-msg' + (type ? ' ' + type : '');
}
function showSpinner(msg = '') {
  document.getElementById('spinner').classList.add('active');
  document.querySelector('#spinner p').textContent = msg;
}
function hideSpinner() {
  document.getElementById('spinner').classList.remove('active');
}

// ── Visibilité secteurs ─────────────────────────────────────────────────────
function updateSectorVisibility() {
  if (!map) return;
  const show = map.getZoom() >= ZOOM_THR;
  sectorLayers.forEach(entry => {
    const { site, sector } = entry;
    const siteOk = siteVisible(site);
    const secOk  = sector.cells.some(c => cellVisible(c, sector));
    const add    = show && siteOk && secOk;
    if (add && !entry.polygon && sector.cone) {
      const coneCol = sector.cone_color || '#95a5a6';
      entry.polygon = L.polygon(sector.cone, {
        color: coneCol, weight: 1.5,
        fillColor: coneCol, fillOpacity: 0.25,
        interactive: true,
      });
      const pciList = [...new Set(sector.cells.map(c => c.pci))].join(', ');
      entry.polygon.bindTooltip(`${escHtml(sector.label)} — Az:${sector.azimuth}&deg; — PCI: ${pciList}`, { direction: 'top' });
      entry.polygon.on('click', e => { L.DomEvent.stopPropagation(e); showPopup(siteIndex[site.site_id].site, sector.id); });
    }
    if (entry.polygon) {
      if (add  && !map.hasLayer(entry.polygon)) entry.polygon.addTo(map);
      if (!add &&  map.hasLayer(entry.polygon)) entry.polygon.remove();
    }
  });
  if (typeof _asUpdateNewSiteVisibility === 'function') _asUpdateNewSiteVisibility();
}

