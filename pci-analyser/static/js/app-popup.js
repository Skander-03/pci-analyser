// ═══ app-popup.js — Popup cellules, navigation, draggable ═══

// ── Popup cellules ──────────────────────────────────────────────────────────
function switchPopupTab(tabId) {
  document.querySelectorAll('.popup-tab').forEach(b => {
    b.classList.toggle('active', b.dataset.tab === tabId);
  });
  document.querySelectorAll('.popup-tab-panel').forEach(p => {
    p.style.display = p.id === tabId ? '' : 'none';
  });
  // Afficher uniquement les boutons d'action du tab actif
  document.querySelectorAll('#cell-popup-actions [data-tab-group]').forEach(btn => {
    btn.style.display = btn.dataset.tabGroup === tabId ? '' : 'none';
  });
}

function showPopup(site, focusSectorId) {
  document.getElementById('cell-popup-title').textContent =
    `${site.site_id}${site.gnodeb_id != null ? ' · gNB ' + site.gnodeb_id : ''} — ${t('popup.sectors', {n: site.sectors.length})}`;

  const lteActive  = selectedGenerations.has('LTE');
  const nrActive   = selectedGenerations.has('NR');

  // Toutes les sections du site (pour savoir quels onglets afficher)
  const allLTE = site.sectors.filter(s => s.generation !== 'NR');
  const allNR  = site.sectors.filter(s => s.generation === 'NR');
  const hasLTEData = allLTE.length > 0;
  const hasNRData  = allNR.length > 0;

  // Sections visibles selon le filtre global de génération
  const lteSectors = lteActive ? allLTE : [];
  const nrSectors  = nrActive  ? allNR  : [];
  const hasBoth    = hasLTEData && hasNRData;

  // ── Tableau LTE unifié (un seul tableau, row de séparation par secteur) ──
  function makeLTETable(sectors) {
    let rows = '';
    sectors.forEach(sec => {
      if (!sec.cells.length) return;
      const coneCol     = sec.cone_color || '#95a5a6';
      const badgeClass  = { intra:'s-intra', warn_pci:'s-wpci' }[sec.status] || '';
      const badgeLabel  = { intra: t('popup.badge-intra'), warn_pci: t('popup.badge-warn-pci') }[sec.status] || '';
      const moduloBadge = sec.has_modulo_conflict
        ? ` <span class="status-badge s-modulo" title="${escHtml((sec.modulo_conflicts||[]).map(m=>`${m.other_label} (mod ${m.modulo})`).join(', '))}">${t('popup.badge-modulo')}</span>` : '';
      const inNbCf = !!(_nbCfData && _nbCfData.groups && _nbCfData.groups.some(g =>
        g.source_canonical === site.site_id && g.generation === sec.generation &&
        g.source_sectors.length > 0 && g.source_sectors.includes(sec.label)
      ));
      const potBadge = inNbCf
        ? ` <span class="status-badge s-nb-cf" title="${t('popup.tip-nb-cf')}">${t('popup.badge-nb-cf')}</span>` : '';
      const secPcis = new Set(sec.cells.map(c => c.pci).filter(p => p != null));
      const inSysCf = (sysConflicts || []).some(cf =>
        cf.source_canonical === site.site_id && cf.source_pci != null && secPcis.has(cf.source_pci));
      const sysBadge = inSysCf
        ? ` <span class="status-badge s-sys-cf" title="${t('popup.tip-sys-cf')}">${t('popup.badge-sys-cf')}</span>` : '';
      const az = sec.azimuth != null ? ` · Az ${sec.azimuth}°` : '';

      rows += `<tr class="pop-sec-row" data-sec-id="${sec.id}"><td colspan="6">
        <span class="pop-sec-dot" style="background:${coneCol}"></span>
        <strong>${escHtml(sec.label)}</strong>${az}
        ${badgeLabel ? `<span class="status-badge ${badgeClass}">${badgeLabel}</span>` : ''}${moduloBadge}${potBadge}${sysBadge}
      </td></tr>`;

      sec.cells.forEach(c => {
        const pci  = c.pci  != null ? c.pci : '—';
        const cid  = c.cell_id != null ? c.cell_id : '—';
        const mode = (c.duplex_mode && c.duplex_mode !== 'UNKNOWN')
          ? c.duplex_mode : (c.protocole || '—');
        const taD    = (typeof _kpiTaData !== 'undefined') ? _kpiTaData[c.name] : null;
        const secEsc = escJsAttr(sec.id);
        const sidEsc = escJsAttr(site.site_id);
        // Utiliser t_avg (moyenne de la tendance) = même valeur que le bouton "moy" du panel
        const taAvg  = taD ? (taD.t_avg ?? taD.avg) : null;
        const taMin  = taD ? (taD.t_min ?? taD.min) : null;
        const taMax  = taD ? (taD.t_max ?? taD.max) : null;
        const taCell = taAvg != null
          ? `<span class="ta-clickable" title="min ${taMin.toFixed(3)} · max ${taMax.toFixed(3)} — cliquer pour voir le graphique" onclick="openTaChart('${sidEsc}','${secEsc}')">${taAvg.toFixed(3)}</span>`
          : '<span class="ta-chip-none">—</span>';
        rows += `<tr class="${c.dup_intra ? 'row-danger' : ''}">
          <td class="pop-td-sm pop-td-ellipsis" title="${escHtml(c.name)}">${escHtml(c.name)}</td>
          <td class="pop-td-sm pop-td-muted">${cid}</td>
          <td>${pci}</td>
          <td class="pop-td-sm">${mode}</td>
          <td class="pop-td-sm pop-td-muted">${c.pci != null ? c.pci % 3 : '—'}</td>
          <td class="pop-td-sm">${taCell}</td>
        </tr>`;
      });
    });
    const hasTa = (typeof _kpiTaData !== 'undefined') && Object.keys(_kpiTaData).length > 0;
    return `<table class="pop-unified-table">
      <thead><tr><th>${t('popup.hdr-cellname')}</th><th>${t('popup.hdr-cellid')}</th><th>${t('popup.hdr-pci')}</th><th>${t('popup.hdr-mode')}</th><th>${t('popup.hdr-mod3')}</th><th>${t('popup.hdr-ta')}</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>`;
  }

  // ── Tableau NR unifié ──
  function makeNRTable(sectors) {
    let rows = '';
    sectors.forEach(sec => {
      if (!sec.cells.length) return;
      const coneCol    = sec.cone_color || '#95a5a6';
      const badgeClass = { intra:'s-intra', warn_pci:'s-wpci' }[sec.status] || '';
      const badgeLabel = { intra: t('popup.badge-intra'), warn_pci: t('popup.badge-warn-pci') }[sec.status] || '';
      const az = sec.azimuth != null ? ` · Az ${sec.azimuth}°` : '';

      rows += `<tr class="pop-sec-row" data-sec-id="${sec.id}"><td colspan="6">
        <span class="pop-sec-dot" style="background:${coneCol}"></span>
        <strong>${escHtml(sec.label)}</strong>${az}
        ${badgeLabel ? `<span class="status-badge ${badgeClass}">${badgeLabel}</span>` : ''}
      </td></tr>`;

      sec.cells.forEach(c => {
        const pci    = c.pci != null ? c.pci : '—';
        const duplex = c.duplex_mode && c.duplex_mode !== 'UNKNOWN' ? c.duplex_mode : '—';
        const ssb    = c.ssb_frequency != null ? c.ssb_frequency.toLocaleString() : '—';
        const band   = c.frequency_band
          ? `<span class="pop-td-band">${escHtml(c.frequency_band)}</span>` : '';
        rows += `<tr class="${c.dup_intra ? 'row-danger' : ''}">
          <td class="pop-td-sm pop-td-ellipsis" title="${escHtml(c.name)}">${escHtml(c.name)}</td>
          <td class="pop-td-sm pop-td-muted">${c.cell_id}</td>
          <td>${pci}</td>
          <td class="pop-td-sm">${duplex}</td>
          <td class="pop-td-sm pop-td-sec">${ssb}${band}</td>
          <td class="pop-td-sm pop-td-muted">${c.pci != null ? c.pci % 3 : '—'}</td>
        </tr>`;
      });
    });
    return `<table class="pop-unified-table">
      <thead><tr><th>${t('popup.hdr-nr-cell')}</th><th>${t('popup.hdr-cellid')}</th><th>${t('popup.hdr-pci')}</th><th>${t('popup.hdr-mode')}</th><th>${t('popup.hdr-ssb')}</th><th>${t('popup.hdr-mod3')}</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>`;
  }

  const focusInNR = focusSectorId && allNR.some(s => s.id === focusSectorId);
  const lteFirst  = !focusInNR || !hasNRData;

  let tabsHtml = '<div class="popup-tabs">';
  if (hasLTEData) {
    const active = !hasBoth || lteFirst;
    tabsHtml += `<button class="popup-tab lte-tab${active ? ' active' : ''}${!hasBoth ? ' solo' : ''}" data-tab="tab-lte" onclick="switchPopupTab('tab-lte')">
      <span class="tab-dot tab-dot-lte"></span>LTE 4G
    </button>`;
  }
  if (hasNRData) {
    const active = !hasBoth || !lteFirst;
    tabsHtml += `<button class="popup-tab nr-tab${active ? ' active' : ''}${!hasBoth ? ' solo' : ''}" data-tab="tab-nr" onclick="switchPopupTab('tab-nr')">
      <span class="tab-dot tab-dot-nr"></span>NR 5G
    </button>`;
  }
  // Actions intégrées dans la barre d'onglets (à droite), remplies juste après
  tabsHtml += '<div id="cell-popup-actions" class="popup-tabs-actions"></div>';
  tabsHtml += '</div>';

  let html = tabsHtml;
  if (hasLTEData) {
    const hidden  = hasBoth && !lteFirst ? ' style="display:none"' : '';
    const content = lteSectors.length
      ? makeLTETable(lteSectors)
      : `<div class="popup-gen-filtered">${t('popup.gen-filtered')}</div>`;
    html += `<div id="tab-lte" class="popup-tab-panel"${hidden}>${content}</div>`;
  }
  if (hasNRData) {
    const hidden  = hasBoth && lteFirst ? ' style="display:none"' : '';
    const content = nrSectors.length
      ? makeNRTable(nrSectors)
      : `<div class="popup-gen-filtered">${t('popup.gen-filtered')}</div>`;
    html += `<div id="tab-nr" class="popup-tab-panel"${hidden}>${content}</div>`;
  }

  const body = document.getElementById('cell-popup-body');
  body.innerHTML = html;

  const sid = site.site_id;

  // Intra / modulo par génération
  const hasIntraLTE  = allLTE.some(s => s.status === 'intra' || s.status === 'warn_pci');
  const hasModuloLTE = allLTE.some(s => !!s.has_modulo_conflict);
  const hasIntraNR   = allNR.some(s => s.status === 'intra' || s.status === 'warn_pci');
  const hasModuloNR  = allNR.some(s => !!s.has_modulo_conflict);

  const hasSysConflict  = sysConflicts.some(cf =>
    cf.source_canonical === sid || cf.conflict_canonical === sid
  );
  const hasPrevConflict = !!(_nbCfData?.groups?.some(g => g.source_canonical === sid));

  // Tab actuellement actif (pour l'affichage initial des boutons)
  const activeTab = (!hasBoth || lteFirst) ? 'tab-lte' : 'tab-nr';

  const actionsEl = document.getElementById('cell-popup-actions');
  if (actionsEl) {
    let btns = '';
    const _hide  = tab => activeTab !== tab ? ' style="display:none"' : '';
    const sidAtt = escJsAttr(sid);

    // ── Boutons LTE 4G ────────────────────────────────────────────────────
    if (hasIntraLTE) {
      btns += `<button class="popup-cf-btn popup-cf-intra" data-tab-group="tab-lte"${_hide('tab-lte')}
        onclick="openIntraConflictsForSite('${sidAtt}','pci')">${t('popup.btn-intra-pci')}</button>`;
    }
    if (hasModuloLTE) {
      btns += `<button class="popup-cf-btn popup-cf-intra" data-tab-group="tab-lte"${_hide('tab-lte')}
        onclick="openIntraConflictsForSite('${sidAtt}','modulo')">${t('popup.btn-intra-mod')}</button>`;
    }

    // ── Boutons NR 5G ────────────────────────────────────────────────────
    if (allNR.length > 0) {
      btns += `<button class="voisinage-btn" data-tab-group="tab-nr"${_hide('tab-nr')}
        onclick="openNeighborsSidebar('${sidAtt}')">${t('popup.btn-voisinage')}</button>`;
    }
    if (hasPrevConflict) {
      btns += `<button class="popup-cf-btn popup-cf-geo" data-tab-group="tab-nr"${_hide('tab-nr')}
        onclick="openNbCfForSite('${sidAtt}')">${t('popup.btn-prev-cf')}</button>`;
    }
    if (hasSysConflict) {
      btns += `<button class="popup-cf-btn popup-cf-sys" data-tab-group="tab-nr"${_hide('tab-nr')}
        onclick="openSysConflictsForSite('${sidAtt}')">${t('popup.btn-sys-cf')}</button>`;
    }
    if (hasIntraNR) {
      btns += `<button class="popup-cf-btn popup-cf-intra" data-tab-group="tab-nr"${_hide('tab-nr')}
        onclick="openIntraConflictsForSite('${sidAtt}','pci')">${t('popup.btn-opti-pci')}</button>`;
    }
    if (hasModuloNR) {
      btns += `<button class="popup-cf-btn popup-cf-intra" data-tab-group="tab-nr"${_hide('tab-nr')}
        onclick="openIntraConflictsForSite('${sidAtt}','modulo')">${t('popup.btn-opti-mod')}</button>`;
    }

    actionsEl.innerHTML = btns;
  }

  const popup = document.getElementById('cell-popup');
  activePopupSiteId = site.site_id;
  if (typeof _saveUiState === 'function') _saveUiState();
  if (!popup.classList.contains('visible')) {
    popup.style.left = popup.style.top = popup.style.bottom = popup.style.right = popup.style.transform = '';
  }
  popup.classList.add('visible');
  if (focusSectorId) {
    setTimeout(() => {
      const target = body.querySelector(`[data-sec-id="${focusSectorId}"]`);
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 50);
  }
}

function closePopup() {
  const popup = document.getElementById('cell-popup');
  popup.classList.remove('visible');
  popup.style.left = popup.style.top = popup.style.bottom = popup.style.right = popup.style.transform = '';
  activePopupSiteId = null;
  if (typeof closeTaPanel === 'function') closeTaPanel();
  if (typeof _saveUiState === 'function') _saveUiState();
}

// ── Raccourcis conflits depuis le popup ─────────────────────────────────────
function _ensureConflictSidebarOpen() {
  if (!document.getElementById('conflict-sidebar').classList.contains('open'))
    toggleConflictSidebar();
}

function openSysConflictsForSite(siteId) {
  _ensureConflictSidebarOpen();
  setCFMainTab('inter');
  setCFInterTab('sys');
  setSysView('list');
  const search = document.getElementById('sys-conflict-search');
  if (search) { search.value = siteId; filterSysConflicts(); }
  setTimeout(() => {
    const first = document.querySelector('#sys-conflict-list .sys-conflict-item');
    if (first) first.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, 200);
}


function openIntraConflictsForSite(siteId, subTab) {
  _ensureConflictSidebarOpen();
  setCFMainTab('intra');
  setIntraSubTab(subTab || 'pci');
  setTimeout(() => {
    const listId = subTab === 'modulo' ? '#intra-modulo-list' : '#intra-pci-list';
    const items  = document.querySelectorAll(`${listId} .intra-item`);
    let target   = null;
    items.forEach(el => {
      const nameEl = el.querySelector('.intra-site-name');
      if (nameEl && nameEl.textContent.trim() === siteId) target = el;
    });
    if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, 150);
}

// ── Panneau ajout site déplaçable ───────────────────────────────────────────
function initAddSiteModalDrag() {
  const el     = document.getElementById('add-site-modal');
  const header = document.getElementById('add-site-header');
  let startX, startY, origLeft, origTop, dragging = false;

  header.addEventListener('mousedown', e => {
    if (e.button !== 0 || e.target.tagName === 'BUTTON') return;
    const rect = el.getBoundingClientRect();
    startX = e.clientX; startY = e.clientY;
    origLeft = rect.left; origTop = rect.top;
    dragging = false;

    el.style.right      = 'auto';
    el.style.bottom     = 'auto';
    el.style.left       = origLeft + 'px';
    el.style.top        = origTop  + 'px';
    el.style.transition = 'none';

    function onMove(ev) {
      const dx = ev.clientX - startX, dy = ev.clientY - startY;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) dragging = true;
      if (!dragging) return;
      el.style.left = Math.max(0, Math.min(window.innerWidth  - 60, origLeft + dx)) + 'px';
      el.style.top  = Math.max(0, Math.min(window.innerHeight - 60, origTop  + dy)) + 'px';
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
}

// ── Popup déplaçable ────────────────────────────────────────────────────────
function initPopupDrag() {
  const el     = document.getElementById('cell-popup');
  const header = el.querySelector('header');
  let startX, startY, origLeft, origTop, dragging = false;

  header.addEventListener('mousedown', e => {
    if (e.button !== 0) return;
    const rect = el.getBoundingClientRect();
    startX = e.clientX; startY = e.clientY;
    origLeft = rect.left; origTop = rect.top;
    dragging = false;

    el.style.left       = origLeft + 'px';
    el.style.top        = origTop  + 'px';
    el.style.bottom     = 'auto';
    el.style.right      = 'auto';
    el.style.transform  = 'none';
    el.style.transition = 'none';

    function onMove(ev) {
      const dx = ev.clientX - startX, dy = ev.clientY - startY;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) dragging = true;
      if (!dragging) return;
      el.style.left = Math.max(0,  Math.min(window.innerWidth  - 60, origLeft + dx)) + 'px';
      el.style.top  = Math.max(54, Math.min(window.innerHeight - 60, origTop  + dy)) + 'px';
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
}

// ── Navigation vers un site ─────────────────────────────────────────────────
function flyToSite(siteId) {
  const entry = siteIndex[siteId];
  if (!entry) return;
  map.flyTo([entry.site.lat, entry.site.lon], 16, { duration: 1 });
  closePopup();
  setTimeout(() => showPopup(entry.site), 1100);
}


