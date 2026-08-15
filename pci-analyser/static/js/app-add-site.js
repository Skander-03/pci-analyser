// ═══ app-add-site.js — Outil ajout nouveau site ═══

// ── Outil ajout de nouveau site ─────────────────────────────────────────────
// ============================================================================

let addSiteMode        = false;   // mode placement sur carte
let _asSiteNote        = '';      // note d'optimisation du site en cours d'édition
let _asFormData        = null;    // {lat, lon} du dernier clic carte
let _asFormSectors     = [];      // état du formulaire : [{label,azimuth,protocol,generation,cells:[]}]
let _asTempMarker      = null;    // marqueur temporaire sur la carte
let _asNewSites        = [];      // sites sauvegardés localement
let _asNewLayers       = [];      // couches Leaflet pour les nouveaux sites
let _showNewSites      = true;
let _asSelectedNewSite = null;    // nom du nouveau site actuellement sélectionné sur la carte
let _asEditingName     = null;    // null = nouveau site, sinon = nom du site en cours d'édition
let _asPreviewLayers   = [];      // cônes de prévisualisation en temps réel
let _asNbConeLayers    = [];      // cônes de propagation voisins 4G
let _asNbActiveChk     = {};      // {modulo(int): bool} — cases à cocher actives
let _asNbProtoFilter   = new Set(['FDD', 'TDD']); // protocoles visibles dans la propagation
let _asRule504         = false;   // OFF par défaut : NR range 0–1007 ; ON : NR range 504–1007
let _asActiveGenTab    = 'LTE';   // onglet actif dans le modal : 'LTE' | 'NR'
let _asNbConesVisible  = false;   // état du toggle propagation voisins
let _asMovingPoint     = false;   // mode repositionnement du marqueur sur la carte
let _asVariants          = {};   // key: gen ou `${gen}_${proto}` — variantes d'affectation PCI
let _asVariantIdx        = {};   // index de la variante affichée par key
let _asRecommendedBlocks = { LTE: [], NR: [] };   // tous les blocs recommandés (pour générer toutes les variantes)
let _asSelectedBlock     = {};   // bloc PCI actuellement sélectionné, key: gen ou `${gen}_${proto}`

// Suffixes de bande par génération/protocole
const BAND_SUFFIX_INFO = {
  LTE: {
    h: { proto: 'FDD' }, l: { proto: 'FDD' }, f: { proto: 'FDD' },
    g: { proto: 'TDD' }, k: { proto: 'TDD' },
  },
  NR: {
    e: { proto: 'FDD' }, a: { proto: 'FDD' },
    c: { proto: 'TDD' },
  },
};
const CONE_COL = { 0: '#3498db', 1: '#2ecc71', 2: '#e67e22' };
const CONE_COL_GREY = '#8b949e';

function _asDeriveProtocol(gen, bandSuffix) {
  return BAND_SUFFIX_INFO[gen]?.[bandSuffix]?.proto || 'FDD';
}

// Clé d'état pour les variantes : `${gen}_${proto}` quand proto est renseigné, sinon gen seul
function _asVarKey(gen, proto) {
  return (proto && proto !== '') ? `${gen}_${proto}` : gen;
}

// Protocole verouillé par les cellules existantes du secteur
function _asSectorLockedProtocol(si) {
  const sec  = _asFormSectors[si];
  if (!sec) return null;
  const cell = sec.cells.find(c => c.bandSuffix);
  return cell ? _asDeriveProtocol(sec.generation, cell.bandSuffix) : null;
}

// Rendu du sélecteur de bande par cellule — uniquement les bandes du protocole du secteur
function _asRenderCellBandSelect(si, ci, sec, cell) {
  const gen  = sec.generation;
  const info = BAND_SUFFIX_INFO[gen];
  if (!info) return '';
  const cellSuf  = cell.bandSuffix || sec.bandSuffix || (gen === 'NR' ? 'e' : 'h');
  const proto    = sec.protocol || null;
  const entries  = proto
    ? Object.entries(info).filter(([, d]) => d.proto === proto)
    : Object.entries(info);
  if (entries.length <= 1) return `<span class="as-cell-band-lbl">${cellSuf}</span>`;
  const opts = entries.map(([suf]) =>
    `<option value="${suf}" ${suf === cellSuf ? 'selected' : ''}>${suf}</option>`
  ).join('');
  return `<select class="as-cell-band-select"
    onchange="_asFormSectors[${si}].cells[${ci}].bandSuffix=this.value;_asCellBandChange(${si},${ci})">${opts}</select>`;
}

// Mise à jour du nom de cellule quand le suffixe change
function _asCellBandChange(si, ci) {
  const sec      = _asFormSectors[si];
  const cell     = sec.cells[ci];
  const siteName = document.getElementById('as-name').value;
  // Doublons parmi les autres cellules → suffixe x
  const dupNum   = sec.cells.filter((c, idx) => idx !== ci && c.bandSuffix === cell.bandSuffix).length;
  cell.name    = _asCellName(siteName, si, sec.generation, cell.bandSuffix, dupNum);
  // Sync protocole depuis la bande
  sec.protocol = _asDeriveProtocol(sec.generation, cell.bandSuffix);
  _asRelabelSectors();
  _asRenderSectors();
}

// Auto-refresh des cônes propagation quand les paramètres changent (si toggle actif)
function _asNbAutoRefresh() {
  if (_asNbConesVisible) _asRedrawNbCones();
}

function _asRenderBandOptions(gen, currentSuffix) {
  const info = BAND_SUFFIX_INFO[gen];
  if (!info) return '<option>?</option>';
  const currentProto = info[currentSuffix]?.proto || null;
  const byProto = {};
  Object.entries(info).forEach(([suf, d]) => {
    if (!byProto[d.proto]) byProto[d.proto] = [];
    byProto[d.proto].push(suf);
  });
  return Object.entries(byProto).map(([proto, suffixes]) => {
    const grpDisabled = currentProto && currentProto !== proto ? 'disabled' : '';
    return `<optgroup label="${proto}" ${grpDisabled}>${
      suffixes.map(suf => `<option value="${suf}" ${suf === currentSuffix ? 'selected' : ''}>${suf}</option>`).join('')
    }</optgroup>`;
  }).join('');
}

function _asUpdateTabCounts() {
  const lteCnt   = _asFormSectors.filter(s => s.generation === 'LTE').length;
  const nrCnt    = _asFormSectors.filter(s => s.generation === 'NR').length;
  const lteBadge = document.getElementById('as-tab-count-lte');
  const nrBadge  = document.getElementById('as-tab-count-nr');
  if (lteBadge) lteBadge.textContent = lteCnt;
  if (nrBadge)  nrBadge.textContent  = nrCnt;
}

function asSetGenTab(gen) {
  _asActiveGenTab = gen;
  document.getElementById('as-gen-tab-lte')?.classList.toggle('active', gen === 'LTE');
  document.getElementById('as-gen-tab-nr')?.classList.toggle('active',  gen === 'NR');
  const showLte = gen === 'LTE';
  const blockLte = document.getElementById('as-block-btn-lte'); if (blockLte) blockLte.style.display = showLte ? '' : 'none';
  const blockNr  = document.getElementById('as-block-btn-nr');  if (blockNr)  blockNr.style.display  = showLte ? 'none' : '';
  ['as-sectors-lte'].forEach(id => {
    const el = document.getElementById(id); if (el) el.style.display = showLte ? '' : 'none';
  });
  ['as-sectors-nr'].forEach(id => {
    const el = document.getElementById(id); if (el) el.style.display = showLte ? 'none' : '';
  });
  _asCloseBlockPanel();
  const sv = document.getElementById('as-step-val');
  if (sv) sv.textContent = _asFormSectors.filter(s => s.generation === gen).length;
  const nbSection = document.getElementById('as-nb-section');
  if (nbSection) {
    const hasLTE = _asFormSectors.some(s => s.generation === 'LTE');
    nbSection.style.display = (showLte && hasLTE) ? '' : 'none';
  }
  _asUpdatePreview();
}

function asStepSectors(delta) {
  const gen   = _asActiveGenTab;
  const count = _asFormSectors.filter(s => s.generation === gen).length;
  const next  = Math.max(0, Math.min(9, count + delta));
  if (next !== count) asSetNumSectors(gen, next);
}

function _asToggleNbCones() {
  _asNbConesVisible = !_asNbConesVisible;
  const btn  = document.getElementById('as-nb-toggle-btn');
  const body = document.getElementById('as-nb-body');
  if (_asNbConesVisible) {
    _asShowNbCones();
    if (btn)  { btn.textContent = t('as.hide'); btn.classList.add('active'); }
    if (body) body.style.display = '';
  } else {
    _asHideNbCones();
    if (btn)  { btn.textContent = t('as.show'); btn.classList.remove('active'); }
    if (body) body.style.display = 'none';
  }
}

// ── Système de tabs (panneaux droite) ───────────────────────────────────────
let _rightActiveTab = null;  // 'sites' | 'new-sites' | 'voisinage' | null

function switchRightTab(tab, force = false) {
  const prev = _rightActiveTab;
  if (!force && prev === tab) tab = null;   // toggle off si déjà actif
  _rightActiveTab = tab;

  const panel = document.getElementById('right-panel');
  panel.classList.toggle('open', tab !== null);

  // Onglets visuels
  document.getElementById('rp-tab-sites')?.classList.toggle('active',     tab === 'sites');
  document.getElementById('rp-tab-new-sites')?.classList.toggle('active', tab === 'new-sites');
  document.getElementById('rp-tab-voisinage')?.classList.toggle('active', tab === 'voisinage');

  // Sections : afficher uniquement la section active (switch instantané, pas de slide)
  ['rp-sites', 'rp-new-sites', 'rp-voisinage'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.style.display = 'none';
  });
  const secMap = { sites: 'rp-sites', 'new-sites': 'rp-new-sites', voisinage: 'rp-voisinage' };
  if (tab && secMap[tab]) {
    const el = document.getElementById(secMap[tab]);
    if (el) el.style.display = '';
  }

  // Boutons top-bar
  document.getElementById('sites-panel-btn')?.classList.toggle('active',     tab === 'sites');
  document.getElementById('voisinage-panel-btn')?.classList.toggle('active', tab === 'voisinage');
  document.getElementById('add-site-btn')?.classList.toggle('active',        tab === 'new-sites');

  // Quitter voisinage : nettoyer les lignes carte et l'état
  if (prev === 'voisinage' && tab !== 'voisinage') {
    neighborsSidebarOpen = false;
    clearNeighborLines();
  }

  if (tab === 'new-sites') _nsRenderList();
  if (!tab && addSiteMode) toggleAddSiteMode();
  if (typeof _saveUiState === 'function') _saveUiState();
}

// ── Sidebar nouveaux sites ──────────────────────────────────────────────────
function toggleNewSitesSidebar() { switchRightTab('new-sites'); }

function nsGetPciRange(gen) {
  if (gen === 'NR') {
    const min = parseInt(document.getElementById('ns-nr-min')?.value);
    const max = parseInt(document.getElementById('ns-nr-max')?.value);
    return { min: isNaN(min) ? (_asRule504 ? 504 : 0) : min, max: isNaN(max) ? 1007 : max };
  }
  const min = parseInt(document.getElementById('ns-lte-min')?.value);
  const max = parseInt(document.getElementById('ns-lte-max')?.value);
  return { min: isNaN(min) ? 0 : min, max: isNaN(max) ? 503 : max };
}

function _asToggleRule504() {
  const cb = document.getElementById('ns-rule504-check');
  _asRule504 = cb ? cb.checked : !_asRule504;
  const nrMin = document.getElementById('ns-nr-min');
  if (nrMin) nrMin.value = _asRule504 ? 504 : 0;
}

function _nsRenderList() {
  const el = document.getElementById('ns-list');
  if (!el) return;
  if (!_asNewSites.length) {
    el.innerHTML = `<div id="ns-empty">${t('as.no-sites')}<br>${t('as.no-sites-hint')}</div>`;
    return;
  }
  el.innerHTML = _asNewSites.map(site => {
    const n = site.name;

    // Grouper par génération (NR en premier) puis protocole
    const GEN_ORDER   = ['NR', 'LTE'];
    const byGen = {};
    site.sectors.forEach(sec => {
      const g = sec.generation || 'LTE';
      if (!byGen[g]) byGen[g] = {};
      const p = sec.protocol || 'FDD';
      if (!byGen[g][p]) byGen[g][p] = [];
      sec.cells.forEach(c => { if (c.pci != null) byGen[g][p].push(c.pci); });
    });

    const genBlocksHtml = GEN_ORDER.filter(g => byGen[g]).map(g => {
      const secCount  = site.sectors.filter(s => (s.generation || 'LTE') === g).length;
      const genLabel  = g === 'NR' ? '5G NR' : '4G LTE';
      const genClass  = g === 'NR' ? 'ns-gen-badge-nr' : 'ns-gen-badge-lte';

      const protoRows = Object.entries(byGen[g]).map(([proto, pcis]) => {
        const pciTxt = pcis.length ? pcis.join(', ') : '—';
        return `<div class="ns-proto-row"><span class="ns-proto-lbl">&#x2022;&nbsp;${proto}</span><span class="ns-proto-pcis">PCI&nbsp;${pciTxt}</span></div>`;
      }).join('');

      const noPci = Object.values(byGen[g]).every(arr => arr.length === 0);
      return `<div class="ns-gen-block">
        <div class="ns-gen-hdr">
          <span class="ns-gen-badge ${genClass}">${genLabel}</span>
          <span class="ns-gen-count">${secCount}&nbsp;sect.</span>
          ${noPci ? `<span class="ns-gen-nopci">${t('as.no-pci')}</span>` : ''}
        </div>
        ${noPci ? '' : protoRows}
      </div>`;
    }).join('');

    const nAttr = escJsAttr(n);
    return `<div class="ns-site-item" onclick="nsFlyToSite('${nAttr}')">
      <div class="ns-site-name">${escHtml(n)}</div>
      ${genBlocksHtml}
      <div class="ns-site-btns">
        <button class="ns-site-btn" onclick="event.stopPropagation();asEditNewSite('${nAttr}')">${t('as.edit-btn')}</button>
        <button class="ns-site-btn danger" onclick="event.stopPropagation();asDeleteNewSite('${nAttr}')">${t('as.delete-btn')}</button>
      </div>
    </div>`;
  }).join('');
}

function nsFlyToSite(name) {
  const site = _asNewSites.find(s => s.name === name);
  if (!site || !map) return;
  map.flyTo([site.lat, site.lon], 14, { duration: 1 });
  setTimeout(() => _asClickNewSite(site), 900);
}

function nsEnterAddMode() {
  toggleAddSiteMode();
}

// ── Mode repositionnement du point ──────────────────────────────────────────
function _asEnterMovePointMode() {
  _asMovingPoint = true;
  // Enlever la classe open → modal devient opacity:0 + pointer-events:none
  document.getElementById('add-site-modal')?.classList.remove('open');
  if (map) map.getContainer().style.cursor = 'crosshair';
  setStatus(t('as.move-point'), '');
}

function _asOnMovePointClick(latlng) {
  _asMovingPoint = false;
  document.getElementById('add-site-modal')?.classList.add('open');
  if (map) map.getContainer().style.cursor = '';
  document.getElementById('as-lat').value = latlng.lat.toFixed(6);
  document.getElementById('as-lon').value = latlng.lng.toFixed(6);
  _asFormData = { lat: latlng.lat, lon: latlng.lng };
  document.getElementById('as-coord-hint').style.display = 'none';
  _asPlaceTempMarker(latlng.lat, latlng.lng);
  _asUpdatePreview();
  if (_asNbConesVisible) _asRedrawNbCones();
  setStatus('', '');
}

// ── Activation du mode placement ────────────────────────────────────────────
function toggleAddSiteMode() {
  addSiteMode = !addSiteMode;
  const nsBtn = document.getElementById('ns-add-btn');
  if (addSiteMode) {
    if (nsBtn) nsBtn.classList.add('active');
    if (map) map.getContainer().style.cursor = 'crosshair';
    setStatus(t('as.place-new'), '');
  } else {
    if (nsBtn) nsBtn.classList.remove('active');
    if (map) map.getContainer().style.cursor = '';
    setStatus('', '');
  }
}

// ── Gestion du clic carte en mode ajout ─────────────────────────────────────
function onMapClickAddSite(latlng) {
  addSiteMode = false;
  const nsBtn = document.getElementById('ns-add-btn');
  if (nsBtn) nsBtn.classList.remove('active');
  if (map) map.getContainer().style.cursor = '';
  openAddSiteModal(latlng.lat, latlng.lng);
}

// ── Ouverture du panneau (nouveau ou édition) ──────────────────────────────
function openAddSiteModal(lat, lon, editSite = null) {
  _asEditingName = editSite ? editSite.name : null;
  _asFormSectors = editSite ? JSON.parse(JSON.stringify(editSite.sectors)) : [];
  _asFormData    = (lat != null && lon != null) ? { lat, lon } : null;

  document.getElementById('as-name-err').textContent = '';
  document.getElementById('as-save-err').textContent = '';
  _asShowErr(null);

  const nameInput = document.getElementById('as-name');
  nameInput.value    = editSite ? editSite.name : '';
  nameInput.disabled = !!editSite;  // le nom ne peut pas changer lors d'une édition

  const _tr = typeof t === 'function' ? t : k => k;
  document.getElementById('add-site-title').textContent =
    editSite ? `${_tr('as.title-edit')} — ${editSite.name}` : _tr('as.title-new');
  const _saveBtn = document.getElementById('as-save-btn');
  _saveBtn.textContent = editSite ? _tr('as.edit') : _tr('as.add');
  _saveBtn.dataset.mode = editSite ? 'edit' : 'add';

  if (lat != null && lon != null) {
    document.getElementById('as-lat').value = lat.toFixed(6);
    document.getElementById('as-lon').value = lon.toFixed(6);
    document.getElementById('as-coord-hint').style.display = 'none';
    _asPlaceTempMarker(lat, lon);
  } else {
    document.getElementById('as-lat').value  = '';
    document.getElementById('as-lon').value  = '';
    document.getElementById('as-coord-hint').style.display = '';
    _asRemoveTempMarker();
  }

  _asVariants          = {};
  _asVariantIdx        = {};
  _asSelectedBlock     = {};
  _asRecommendedBlocks = { LTE: [], NR: [] };
  _asSiteNote          = editSite?.note || '';
  _asCloseBlockPanel();
  _asCloseNotePanel();

  if (!editSite) {
    const nbLte = parseInt(document.getElementById('as-nb-lte')?.value) || 0;
    const nbNr  = parseInt(document.getElementById('as-nb-nr')?.value)  || 0;
    if (nbLte > 0) asSetNumSectors('LTE', nbLte);
    if (nbNr  > 0) asSetNumSectors('NR',  nbNr);
  } else {
    // Migration : ajouter bandSuffix si absent (anciens sites sauvegardés)
    _asFormSectors.forEach(sec => {
      if (!sec.bandSuffix) {
        if (sec.generation === 'NR') {
          sec.bandSuffix = sec.protocol === 'NR700' ? 'a' : sec.protocol === 'TDD' ? 'c' : 'e';
        } else {
          sec.bandSuffix = 'h';
        }
      }
      if (sec.recs === undefined) sec.recs = null;
      // Migration : ajouter bandSuffix sur les cellules si absent
      sec.cells.forEach(c => { if (!c.bandSuffix) c.bandSuffix = sec.bandSuffix; });
    });
    const lteSecs = editSite.sectors.filter(s => s.generation === 'LTE' || !s.generation);
    const nrSecs  = editSite.sectors.filter(s => s.generation === 'NR');
    const lteEl   = document.getElementById('as-nb-lte');
    const nrEl    = document.getElementById('as-nb-nr');
    if (lteEl) lteEl.value = lteSecs.length;
    if (nrEl)  nrEl.value  = nrSecs.length;
    _asRenderSectors();
  }

  _asActiveGenTab = 'LTE';
  _asNbConesVisible = false;
  asSetGenTab('LTE');
  _asUpdatePreview();
  document.getElementById('add-site-modal').classList.add('open');
}

function closeAddSiteModal() {
  if (_asMovingPoint) {
    _asMovingPoint = false;
    if (map) map.getContainer().style.cursor = '';
    // S'assurer que le modal reste fermé proprement (open déjà retiré)
  }
  _asPreviewLayers.forEach(l => { try { l.remove(); } catch (_) {} });
  _asPreviewLayers = [];
  _asHideNbCones();
  _asNbConesVisible = false;
  _asNbActiveChk = {};
  const nbChks = document.getElementById('as-nb-modulo-chks');
  if (nbChks) nbChks.innerHTML = '';
  const nbBtn  = document.getElementById('as-nb-toggle-btn');
  const nbBody = document.getElementById('as-nb-body');
  if (nbBtn)  { nbBtn.textContent = t('as.show'); nbBtn.classList.remove('active'); }
  if (nbBody) nbBody.style.display = 'none';
  _asEditingName = null;
  _asSiteNote    = '';
  _asShowErr(null);
  _asCloseBlockPanel();
  _asCloseNotePanel();
  document.getElementById('add-site-modal').classList.remove('open');
  const nameInput = document.getElementById('as-name');
  if (nameInput) nameInput.disabled = false;
  _asRemoveTempMarker();
  if (addSiteMode) toggleAddSiteMode();
}

// ── Marqueur temporaire ─────────────────────────────────────────────────────
function _asPlaceTempMarker(lat, lon) {
  _asRemoveTempMarker();
  if (!map) return;
  _asTempMarker = L.marker([lat, lon], {
    icon: L.divIcon({ html: '<div class="as-temp-marker-icon"></div>', className: '', iconSize: [18, 18], iconAnchor: [9, 9] }),
    interactive: false,
  }).addTo(map);
}

function _asRemoveTempMarker() {
  if (_asTempMarker) { _asTempMarker.remove(); _asTempMarker = null; }
}

// ── Prévisualisation en direct des cônes sur la carte ───────────────────────
function _asUpdatePreview() {
  _asPreviewLayers.forEach(l => { try { if (l) l.remove(); } catch (_) {} });
  _asPreviewLayers = new Array(_asFormSectors.length).fill(null);
  if (!map) return;
  const lat = parseFloat(document.getElementById('as-lat')?.value);
  const lon = parseFloat(document.getElementById('as-lon')?.value);
  if (isNaN(lat) || isNaN(lon)) return;

  // N'afficher que les cônes de l'onglet actif (LTE ou NR), filtrés par protocole
  _asFormSectors.forEach((sec, si) => {
    if (sec.generation !== _asActiveGenTab) return;
    if (sec.azimuth == null || isNaN(sec.azimuth)) return;
    if (!_asPreviewProtoFilter.has(sec.protocol || 'FDD')) return;
    const pci  = sec.cells[0]?.pci;
    const col  = pci != null ? (CONE_COL[pci % 3] || CONE_COL_GREY) : CONE_COL_GREY;
    const pts  = _asConePoints(lat, lon, sec.azimuth);
    const cone = L.polygon(pts, {
      color: col, weight: 1.5, fillColor: col, fillOpacity: 0.35,
      interactive: false, dashArray: '5 4',
    }).addTo(map);
    _asPreviewLayers[si] = cone;
  });
}

// ── Validation nom de site ──────────────────────────────────────────────────
function onAsNameInput(val) {
  const err = document.getElementById('as-name-err');
  const v   = val.trim().toUpperCase();
  if (!v) { err.textContent = t('as.name-required'); return; }
  const existingAnalysis = Object.keys(siteIndex).map(k => k.toUpperCase());
  const existingNew      = _asNewSites.filter(s => s.name !== _asEditingName).map(s => s.name.toUpperCase());
  if (existingAnalysis.includes(v) || existingNew.includes(v)) {
    err.textContent = t('as.name-exists', {name: v});
  } else {
    err.textContent = '';
    _asRenameCellsForSite(v);
  }
}

function _asRenameCellsForSite(siteName) {
  if (!_asFormSectors.length) return;
  _asFormSectors.forEach((sec, si) => {
    const seen = {};
    sec.cells.forEach(cell => {
      const suf    = cell.bandSuffix || sec.bandSuffix || (sec.generation === 'NR' ? 'e' : 'h');
      const dupNum = seen[suf] ?? 0;
      seen[suf]    = dupNum + 1;
      cell.name    = _asCellName(siteName, si, sec.generation, suf, dupNum);
    });
  });
  _asRenderSectors();
}

// ── Mise à jour marqueur au changement de coordonnées ───────────────────────
function onAsCoordChange() {
  const lat = parseFloat(document.getElementById('as-lat').value);
  const lon = parseFloat(document.getElementById('as-lon').value);
  if (!isNaN(lat) && !isNaN(lon)) {
    _asFormData = { lat, lon };
    _asPlaceTempMarker(lat, lon);
    document.getElementById('as-coord-hint').style.display = 'none';
  }
  _asUpdatePreview();
}

// ── Génération du nom de cellule ────────────────────────────────────────────
// dupNum > 0 → ajoute 'x' à la bande (hx, hxx…) pour les doublons dans un secteur
// Rang calculé par (génération + protocole) pour que chaque protocole redémarre à 1
function _asCellName(siteName, sectorIdx, gen, bandSuffix, dupNum = 0) {
  const s     = siteName.trim().toUpperCase() || 'SITE';
  const proto = _asFormSectors[sectorIdx]?.protocol;
  const rank  = _asFormSectors.slice(0, sectorIdx + 1)
    .filter(se => se.generation === gen && se.protocol === proto).length;
  const band  = `${bandSuffix || 'h'}${'x'.repeat(dupNum)}`;
  return `${s}_${band}${rank || sectorIdx + 1}`;
}

// ── Renumérotation des secteurs par (génération + protocole) ─────────────────
function _asRelabelSectors() {
  const counts = {};
  _asFormSectors.forEach(sec => {
    const key  = `${sec.generation}_${sec.protocol}`;
    counts[key] = (counts[key] || 0) + 1;
    sec.label  = `S${counts[key]}`;
  });
}

// ── Définir automatiquement le nombre de secteurs par génération ────────────
function asSetNumSectors(gen, n) {
  n = Math.max(0, Math.min(9, parseInt(n) || 0));
  const fieldId = gen === 'NR' ? 'as-nb-nr' : 'as-nb-lte';
  const el = document.getElementById(fieldId);
  if (el) el.value = n;

  const existing = _asFormSectors.filter(s => s.generation === gen);
  const current  = existing.length;

  if (n > current) {
    // Ajouter seulement les secteurs manquants — sans toucher aux existants
    const siteName      = document.getElementById('as-name')?.value || 'SITE';
    const defaultSuffix = gen === 'NR' ? 'e' : 'h';
    const defaultProto  = _asDeriveProtocol(gen, defaultSuffix);
    for (let i = current; i < n; i++) {
      const az  = i * 120 % 360;
      const sec = { label: '', azimuth: az, protocol: defaultProto, bandSuffix: defaultSuffix, generation: gen, mod_pin: null, recs: null, cells: [] };
      _asFormSectors.push(sec);
      _asRelabelSectors();
      const si = _asFormSectors.indexOf(sec);
      sec.cells.push({ name: _asCellName(siteName, si, gen, defaultSuffix, 0), bandSuffix: defaultSuffix, pci: null, recs: null, nearest_site: null, min_dist_km: null, safe: null });
    }
  } else if (n < current) {
    // Retirer par la fin (derniers secteurs de cette génération)
    let toRemove = current - n;
    for (let i = _asFormSectors.length - 1; i >= 0 && toRemove > 0; i--) {
      if (_asFormSectors[i].generation === gen) { _asFormSectors.splice(i, 1); toRemove--; }
    }
  }

  _asRelabelSectors();
  _asRecommendedBlocks[gen] = [];
  // Effacer toutes les variantes liées à cette génération (gen seul + gen_FDD + gen_TDD)
  [gen, `${gen}_FDD`, `${gen}_TDD`].forEach(k => {
    delete _asSelectedBlock[k];
    delete _asVariants[k];
    delete _asVariantIdx[k];
  });
  _asCloseBlockPanel();

  if (gen === _asActiveGenTab) {
    const sv = document.getElementById('as-step-val');
    if (sv) sv.textContent = _asFormSectors.filter(s => s.generation === gen).length;
  }
  _asUpdateTabCounts();
  _asRenderSectors();
  _asUpdatePreview();
}

// ── Ajouter un secteur avec un protocole précis (bouton + du groupe FDD/TDD) ─
function asAddSectorWithProto(gen, proto) {
  const existing      = _asFormSectors.filter(s => s.generation === gen);
  const info          = BAND_SUFFIX_INFO[gen];
  const defaultSuffix = info
    ? (Object.entries(info).find(([, d]) => d.proto === proto)?.[0] || (gen === 'NR' ? 'e' : 'h'))
    : (gen === 'NR' ? 'e' : 'h');
  const az  = existing.length * 120 % 360;
  const sec = { label: '', azimuth: az, protocol: proto, bandSuffix: defaultSuffix, generation: gen, mod_pin: null, recs: null, cells: [] };
  _asFormSectors.push(sec);
  _asRelabelSectors();
  const si       = _asFormSectors.indexOf(sec);
  const siteName = document.getElementById('as-name')?.value || 'SITE';
  sec.cells.push({ name: _asCellName(siteName, si, gen, defaultSuffix, 0), bandSuffix: defaultSuffix, pci: null, recs: null, nearest_site: null, min_dist_km: null, safe: null });
  const total = _asFormSectors.filter(s => s.generation === gen).length;
  const fEl = document.getElementById(gen === 'NR' ? 'as-nb-nr' : 'as-nb-lte');
  if (fEl) fEl.value = total;
  if (gen === _asActiveGenTab) { const sv = document.getElementById('as-step-val'); if (sv) sv.textContent = total; }
  _asUpdateTabCounts();
  _asRenderSectors();
  _asUpdatePreview();
}


// ── Recommandation par bloc de PCIs ─────────────────────────────────────────
function asGetAllUsedPcis() {
  const used = new Set();
  _asNewSites.forEach(site => {
    if (site.name === _asEditingName) return;
    site.sectors.forEach(sec => {
      sec.cells.forEach(c => { if (c.pci != null) used.add(c.pci); });
    });
  });
  return [...used];
}

function asGetExcludedPcisByGen(gen, proto) {
  const used = new Set();
  _asFormSectors.forEach(sec => {
    if (sec.generation !== gen) return;
    if (proto != null && sec.protocol !== proto) return;
    sec.cells.forEach(c => { if (c.pci != null) used.add(c.pci); });
  });
  return [...used];
}

function _asShowErr(msg) {
  const el = document.getElementById('as-reco-err');
  if (!el) return;
  if (msg) { el.textContent = msg; el.style.display = ''; }
  else       { el.textContent = ''; el.style.display = 'none'; }
}

// ── Panneau latéral blocs PCI ─────────────────────────────────────────────
function _asOpenBlockPanel(html) {
  const panel = document.getElementById('as-block-side-panel');
  if (!panel) return;
  _asCloseNotePanel();
  panel.innerHTML = html;
  panel.style.display = '';
}

function _asCloseBlockPanel() {
  const panel = document.getElementById('as-block-side-panel');
  if (!panel) return;
  panel.style.display = 'none';
  panel.innerHTML = '';
}

// ── Panneau latéral Note d'optimisation ──────────────────────────────────────
function _asToggleNotePanel() {
  const panel = document.getElementById('as-note-side-panel');
  if (panel && panel.style.display !== 'none') { _asCloseNotePanel(); return; }
  _asCloseBlockPanel();
  _asOpenNotePanel();
}

function _asOpenNotePanel() {
  const panel = document.getElementById('as-note-side-panel');
  if (!panel) return;
  panel.innerHTML = _asRenderNotePanelContent();
  panel.style.display = '';
  document.getElementById('as-note-btn')?.classList.add('active');
}

function _asCloseNotePanel() {
  const panel = document.getElementById('as-note-side-panel');
  if (!panel) return;
  panel.style.display = 'none';
  panel.innerHTML = '';
  document.getElementById('as-note-btn')?.classList.remove('active');
}

function _asRenderNotePanelContent() {
  const CHIPS = ['Tilt down', 'Opti modulo', 'Réduction puissance', 'Conflit PCI', 'Vérifier azimuth', 'Handover KO'];
  const chipsHtml = CHIPS.map(c =>
    `<button class="as-note-chip" onclick="_asNoteAddChip('${c}')">${c}</button>`
  ).join('');
  const escaped = (_asSiteNote || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  return `<div class="as-sp-header">
    <span class="as-sp-title">&#9998;&nbsp;Note d'optimisation</span>
    <button class="as-sp-close-btn" onclick="_asCloseNotePanel()" title="Fermer">&times;</button>
  </div>
  <div class="as-note-body">
    <div class="as-note-hint">Optimisations requises sur les sites voisins</div>
    <div class="as-note-chips">${chipsHtml}</div>
    <textarea id="as-note-textarea" class="as-note-textarea"
              placeholder="Ex: Tilt down S2 de SITE_XY — Conflit modulo 0…"
              oninput="_asSiteNote=this.value;_asUpdateNoteCount()">${escaped}</textarea>
    <div id="as-note-count" class="as-note-count">${(_asSiteNote||'').length} car.</div>
  </div>`;
}

function _asNoteAddChip(text) {
  const ta = document.getElementById('as-note-textarea');
  if (!ta) return;
  const prefix = ta.value.length > 0 && !ta.value.endsWith('\n') ? '\n' : '';
  ta.value += prefix + '• ' + text + ' : ';
  _asSiteNote = ta.value;
  _asUpdateNoteCount();
  ta.focus();
  ta.setSelectionRange(ta.value.length, ta.value.length);
}

function _asUpdateNoteCount() {
  const el = document.getElementById('as-note-count');
  if (el) el.textContent = (_asSiteNote || '').length + ' car.';
}

function _asRenderBlockSidePanelContent(sections, gen) {
  const modColors  = { 0: '#3498db', 1: '#2ecc71', 2: '#e67e22' };
  const _distColor = km => km > 15 ? '#2ecc71' : km > 10 ? '#f39c12' : '#e74c3c';

  const sectionsHtml = sections.map(({ proto, data }) => {
    if (!data || !data.blocks) return '';
    const { blocks, has_safe } = data;
    const protoLabel = proto || gen;
    const protoCol   = proto === 'FDD' ? '#3498db' : proto === 'TDD' ? '#2ecc71' : 'var(--t-sec)';
    const protoBg    = proto === 'FDD' ? 'rgba(52,152,219,.1)' : proto === 'TDD' ? 'rgba(46,204,113,.1)' : 'transparent';

    const warn = !has_safe
      ? `<div style="padding:4px 10px 2px;font-size:10px;color:var(--conflict)">⚠ Aucun bloc entièrement safe</div>`
      : '';

    if (!blocks.length) {
      return `<div class="as-sp-section">
        <div class="as-sp-section-hdr" style="color:${protoCol};background:${protoBg}">${protoLabel}</div>
        <div style="padding:8px 10px;font-size:10px;color:var(--t-muted)">Aucun bloc disponible.</div>
      </div>`;
    }

    const items = blocks.map(b => {
      const minDistCol = b.min_dist_km != null ? _distColor(b.min_dist_km) : '#2ecc71';
      const minDistTxt = b.min_dist_km != null
        ? `<span style="color:${minDistCol};font-weight:600;font-size:10px">min ${b.min_dist_km} km</span>`
        : `<span style="color:#2ecc71;font-weight:600;font-size:10px">Libre</span>`;

      const rows = b.pcis.map(r => {
        const mc       = modColors[r.mod3] || 'var(--t-muted)';
        const distHtml = r.min_dist_km == null
          ? `<span class="rec-free">Libre</span>`
          : `<span style="color:${_distColor(r.min_dist_km)};font-weight:600;font-size:10px">${r.min_dist_km} km</span>`;
        const nb = r.nearest_site ? `<span class="rec-neighbor">${escHtml(r.nearest_site)}</span>` : '';
        return `<div class="as-block-row">
          <span style="color:var(--t-muted);min-width:22px;font-size:10px">S${r.sector_idx + 1}</span>
          <span class="rec-pci" style="color:${mc}">PCI&nbsp;${r.pci}</span>
          <span style="font-size:9px;background:${mc}18;color:${mc};border:1px solid ${mc}44;border-radius:3px;padding:0 4px">mod${r.mod3}</span>
          ${distHtml}${nb}
        </div>`;
      }).join('');

      const bJson   = encodeURIComponent(JSON.stringify(b));
      const protoArg = proto ? `,'${proto}'` : ",''"
      return `<div class="as-block-item" onclick="asApplyBlock(JSON.parse(decodeURIComponent('${bJson}')),'${gen}'${protoArg})">
        <div class="as-block-hdr">
          <span class="as-block-title">PCIs ${b.start_pci} → ${b.end_pci}</span>
          ${minDistTxt}
        </div>
        ${rows}
      </div>`;
    }).join('');

    return `<div class="as-sp-section">
      <div class="as-sp-section-hdr" style="color:${protoCol};background:${protoBg}">${protoLabel} — ${blocks.length} bloc(s)</div>
      ${warn}${items}
    </div>`;
  }).join('');

  return `<div class="as-sp-header">
    <span class="as-sp-title">Blocs PCI</span>
    <button class="as-sp-close-btn" onclick="_asCloseBlockPanel()" title="Fermer">&times;</button>
  </div>
  <div class="as-sp-body">
    <div style="font-size:9px;color:var(--t-muted);padding:4px 10px 2px;text-transform:uppercase;letter-spacing:.4px">Cliquer pour appliquer</div>
    ${sectionsHtml}
  </div>`;
}

async function asRecommendBlock(gen) {
  const lat = parseFloat(document.getElementById('as-lat').value);
  const lon = parseFloat(document.getElementById('as-lon').value);
  if (isNaN(lat) || isNaN(lon)) { _asShowErr('Entrez les coordonnées du site avant de calculer les recommandations.'); return; }

  const genSectors = _asFormSectors.filter(s => s.generation === gen);
  if (!genSectors.length) { _asShowErr(`Ajoutez au moins un secteur ${gen}.`); return; }

  _asShowErr(null);
  const btnId = gen === 'NR' ? 'as-block-btn-nr' : 'as-block-btn-lte';
  const btn   = document.getElementById(btnId);
  if (btn) { btn.textContent = '…'; btn.disabled = true; }

  const range = nsGetPciRange(gen);

  try {
    if (gen === 'NR') {
      // NR : appel unique, pas de séparation FDD/TDD
      const excl = [...new Set([...asGetAllUsedPcis(), ...asGetExcludedPcisByGen(gen, null)])];
      const res  = await pFetch('POST', 'new-site/recommend-block', {
        lat, lon, generation: gen,
        num_sectors:   genSectors.length,
        excluded_pcis: excl,
        pci_min:       range.min,
        pci_max:       range.max,
      });
      if (!res) { _asShowErr('Session expirée, rechargez la page.'); return; }
      const data = await res.json();
      if (!res.ok) { _asShowErr(data.detail || data.error || `Erreur ${res.status}`); return; }
      _asRecommendedBlocks[gen] = data.blocks || [];
      _asOpenBlockPanel(_asRenderBlockSidePanelContent([{ proto: null, data }], gen));
    } else {
      // LTE : un appel par protocole (FDD et/ou TDD) en parallèle
      const fddSectors = genSectors.filter(s => s.protocol === 'FDD');
      const tddSectors = genSectors.filter(s => s.protocol === 'TDD');
      if (!fddSectors.length && !tddSectors.length) { _asShowErr('Aucun secteur FDD ou TDD trouvé.'); return; }

      const sections = [];
      const fetches  = [];

      if (fddSectors.length) {
        const excl = [...new Set([...asGetAllUsedPcis(), ...asGetExcludedPcisByGen(gen, 'FDD')])];
        fetches.push(
          pFetch('POST', 'new-site/recommend-block', {
            lat, lon, generation: gen, protocol: 'FDD',
            num_sectors:   fddSectors.length,
            excluded_pcis: excl,
            pci_min:       range.min,
            pci_max:       range.max,
          })
          .then(r => r?.json())
          .then(d => { if (d && !d.detail) sections.push({ proto: 'FDD', data: d }); })
        );
      }
      if (tddSectors.length) {
        const excl = [...new Set([...asGetAllUsedPcis(), ...asGetExcludedPcisByGen(gen, 'TDD')])];
        fetches.push(
          pFetch('POST', 'new-site/recommend-block', {
            lat, lon, generation: gen, protocol: 'TDD',
            num_sectors:   tddSectors.length,
            excluded_pcis: excl,
            pci_min:       range.min,
            pci_max:       range.max,
          })
          .then(r => r?.json())
          .then(d => { if (d && !d.detail) sections.push({ proto: 'TDD', data: d }); })
        );
      }

      await Promise.all(fetches);
      if (!sections.length) { _asShowErr('Aucun résultat disponible.'); return; }
      sections.sort((a, b) => (a.proto === 'FDD' ? -1 : 1));
      _asOpenBlockPanel(_asRenderBlockSidePanelContent(sections, gen));
    }
  } catch (err) {
    _asShowErr('Erreur : ' + err.message);
    console.error('[asRecommendBlock]', err);
  }
  if (btn) { btn.textContent = '⬡ Bloc PCI'; btn.disabled = false; }
}

function _asRenderBlockPanel(data, gen) {
  const { blocks, has_safe } = data;
  const modColors = { 0: '#3498db', 1: '#2ecc71', 2: '#e67e22' };

  if (!blocks.length) return `<div style="padding:8px;font-size:10px;color:var(--muted)">Aucun bloc disponible.</div>`;

  const warn = !has_safe
    ? `<div style="padding:5px 10px 2px;font-size:10px;color:var(--conflict)">⚠️ Aucun bloc entièrement safe — les blocs ci-dessous sont les moins risqués disponibles.</div>`
    : '';

  const _distColor = km => km > 15 ? '#2ecc71' : km > 10 ? '#f39c12' : '#e74c3c';

  const items = blocks.map((b, bi) => {
    const minDistCol = b.min_dist_km != null ? _distColor(b.min_dist_km) : '#2ecc71';
    const minDistTxt = b.min_dist_km != null
      ? `<span style="color:${minDistCol};font-weight:600">min ${b.min_dist_km} km</span>`
      : `<span style="color:#2ecc71;font-weight:600">Libre</span>`;

    const rows = b.pcis.map(r => {
      const mc       = modColors[r.mod3] || 'var(--muted)';
      const distHtml = r.min_dist_km == null
        ? `<span class="rec-free">Libre</span>`
        : `<span style="color:${_distColor(r.min_dist_km)};font-weight:600">${r.min_dist_km} km</span>`;
      const nb = r.nearest_site ? `<span class="rec-neighbor">${escHtml(r.nearest_site)}</span>` : '';
      return `<div class="as-block-row">
        <span style="color:var(--muted);min-width:22px">S${r.sector_idx+1}</span>
        <span class="rec-pci" style="color:${mc}">PCI&nbsp;${r.pci}</span>
        <span style="font-size:9px;background:${mc}18;color:${mc};border:1px solid ${mc}44;border-radius:3px;padding:0 4px">mod${r.mod3}</span>
        ${distHtml}${nb}
      </div>`;
    }).join('');

    const bJson = encodeURIComponent(JSON.stringify(b));
    return `<div class="as-block-item" onclick="asApplyBlock(JSON.parse(decodeURIComponent('${bJson}')),'${gen}')">
      <div class="as-block-hdr">
        <span class="as-block-title">PCIs ${b.start_pci} → ${b.end_pci}</span>
        ${minDistTxt}
      </div>
      ${rows}
    </div>`;
  }).join('');

  return `<div style="padding:8px 0">
    <div style="font-size:9px;color:var(--t-muted);text-transform:uppercase;padding:0 10px 4px;letter-spacing:.4px">Blocs disponibles — cliquer pour appliquer</div>
    ${warn}${items}
  </div>`;
}

function asApplyBlock(block, gen, proto) {
  // Filtrer les secteurs par génération ET protocole (pour LTE FDD/TDD séparés)
  const genSectors = _asFormSectors
    .map((sec, si) => ({ sec, si }))
    .filter(({ sec }) => sec.generation === gen && (!proto || sec.protocol === proto));

  block.pcis.forEach(r => {
    const entry = genSectors[r.sector_idx];
    if (!entry) return;
    const { sec, si } = entry;
    const defaultSuf = sec.bandSuffix || (gen === 'NR' ? 'e' : 'h');
    if (!sec.cells.length) sec.cells.push({ name: _asCellName(document.getElementById('as-name').value || 'SITE', si, gen, defaultSuf), bandSuffix: defaultSuf, pci: null, recs: null, nearest_site: null, min_dist_km: null, safe: null });
    sec.cells.forEach(cell => {
      cell.pci          = r.pci;
      cell.min_dist_km  = r.min_dist_km;
      cell.nearest_site = r.nearest_site;
      cell.safe         = r.safe;
      cell.recs         = null;
    });
  });

  _asCloseBlockPanel();

  const _abKey = _asVarKey(gen, proto);
  _asSelectedBlock[_abKey]  = block;
  _asVariants[_abKey]       = _asComputeVariants(gen, proto);
  _asVariantIdx[_abKey]     = 0;

  _asRenderSectors();
  _asUpdatePreview();
  _asUpdatePermuteBtn(gen, proto);
  const protoTxt = proto ? ` (${proto})` : '';
  setStatus(`Bloc PCIs ${block.start_pci}&mdash;${block.end_pci}${protoTxt} appliqué. ${_asVariants[gen].length} variante(s) de modulo disponible(s).`, 'ok');
}

// ── Calcul de toutes les variantes valides d'affectation PCI aux secteurs ──────
//
// Approche en 2 étapes :
//   1. Générer TOUS les patterns mod valides (0/1/2 par secteur) en respectant
//      les contraintes d'adjacence et les pins utilisateur.
//   2. Pour chaque pattern × chaque bloc PCI disponible, assigner les PCIs
//      aux secteurs selon le pattern.
//
// Ainsi, si mod0 est doublé dans le bloc appliqué, on trouve aussi des variantes
// où c'est mod1 ou mod2 qui est doublé (en utilisant d'autres blocs recommandés).
//
function _asComputeVariants(gen, proto) {
  const genSectors = _asFormSectors.filter(s => s.generation === gen && (!proto || s.protocol === proto));
  const n = genSectors.length;
  if (n < 2) return [];

  const azimuths = genSectors.map((s, i) => s.azimuth ?? (i * 360 / n));
  const modPins  = genSectors.map(s => s.mod_pin ?? null);

  const threshold = (360.0 / n) * 1.5;
  const angDist = (a1, a2) => { const d = Math.abs(a1 - a2) % 360; return Math.min(d, 360 - d); };
  const isAdj   = (i, j)   => angDist(azimuths[i], azimuths[j]) < threshold;

  // ── Étape 1 : tous les patterns mod valides ───────────────────────────────
  const modPatterns = [];
  const modSeen = new Set();
  const modBt = (pos, cur) => {
    if (pos === n) {
      const key = cur.join(',');
      if (!modSeen.has(key)) { modSeen.add(key); modPatterns.push([...cur]); }
      return;
    }
    const mustMod = modPins[pos] !== null ? modPins[pos] : null;
    for (let m = 0; m < 3; m++) {
      if (mustMod !== null && m !== mustMod) continue;
      let ok = true;
      for (let j = 0; j < pos; j++) {
        if (isAdj(pos, j) && cur[j] === m) { ok = false; break; }
      }
      if (!ok) continue;
      cur.push(m); modBt(pos + 1, cur); cur.pop();
    }
  };
  modBt(0, []);

  // ── Étape 2 : pool de PCIs — uniquement le bloc sélectionné ──────────────
  const pciPools = [];
  const seenPools = new Set();
  const addPool = (pcis) => {
    if (pcis.length !== n || pcis.some(p => p == null)) return;
    const key = [...pcis].sort((a,b)=>a-b).join(',');
    if (!seenPools.has(key)) { seenPools.add(key); pciPools.push(pcis); }
  };

  const selBlock = _asSelectedBlock[_asVarKey(gen, proto)];
  if (selBlock && selBlock.pcis && selBlock.pcis.length === n) {
    // Seul le bloc sélectionné : toutes les permutations de SES PCIs
    addPool(selBlock.pcis.map(r => r.pci));
  } else {
    // Fallback (pas de bloc sélectionné) : PCIs actuellement appliqués
    addPool(genSectors.map(s => s.cells[0]?.pci ?? null));
  }

  if (!pciPools.length) return [];

  // ── Étape 3 : pour chaque pattern × pool, assigner les PCIs ─────────────
  const variants = [];
  const variantSeen = new Set();

  for (const pattern of modPatterns) {
    for (const pool of pciPools) {
      // Grouper les PCIs du pool par mod
      const byMod = [[], [], []];
      pool.forEach(p => { if (p % 3 >= 0) byMod[p % 3].push(p); });

      // Vérifier qu'on a assez de PCIs pour couvrir ce pattern
      const needed = [0, 0, 0];
      pattern.forEach(m => needed[m]++);
      if (![0,1,2].every(m => byMod[m].length >= needed[m])) continue;

      // Assigner les PCIs aux secteurs (backtracking dans le pool)
      const assignment = new Array(n).fill(null);
      const usedPcis   = new Set();
      const assignBt = (pos) => {
        if (pos === n) {
          const key = assignment.join(',');
          if (!variantSeen.has(key)) { variantSeen.add(key); variants.push([...assignment]); }
          return;
        }
        for (const pci of byMod[pattern[pos]]) {
          if (usedPcis.has(pci)) continue;
          assignment[pos] = pci; usedPcis.add(pci);
          assignBt(pos + 1);
          assignment[pos] = null; usedPcis.delete(pci);
        }
      };
      assignBt(0);
    }
  }

  // Trier : préférer les variantes avec le plus de mods distincts
  variants.sort((a, b) => new Set(b.map(p => p % 3)).size - new Set(a.map(p => p % 3)).size);
  return variants;
}

// ── Appliquer une variante d'affectation (PCIs → secteurs) ───────────────────
function _asApplyVariant(gen, proto, variant) {
  const genSectors = _asFormSectors.filter(s => s.generation === gen && (!proto || s.protocol === proto));
  genSectors.forEach((sec, i) => {
    if (!sec.cells.length) return;
    sec.cells.forEach(cell => { cell.pci = variant[i]; cell.recs = null; });
  });
  _asRenderSectors();
  _asUpdatePreview();
}

// ── Cycle entre les variantes disponibles ─────────────────────────────────────
function asPermuteBlock(gen, proto) {
  const key      = _asVarKey(gen, proto);
  let variants   = _asVariants[key];

  // Si pas encore de variantes calculées, les déduire des valeurs saisies
  if (!variants || variants.length === 0) {
    const targetSectors = _asFormSectors.filter(s => s.generation === gen && (!proto || s.protocol === proto));
    const hasValues     = targetSectors.some(s => s.cells[0]?.pci != null);
    if (!hasValues) {
      setStatus('Définissez des PCIs ou appliquez un Bloc PCI d\'abord.', 'error');
      return;
    }
    _asSelectedBlock[key] = null;
    _asVariants[key]      = _asComputeVariants(gen, proto);
    _asVariantIdx[key]    = -1;
    variants              = _asVariants[key];
    if (!variants || variants.length === 0) {
      setStatus('Aucune variante possible avec ces PCIs.', 'error');
      return;
    }
  }

  _asVariantIdx[key] = ((_asVariantIdx[key] ?? -1) + 1) % variants.length;
  _asApplyVariant(gen, proto, variants[_asVariantIdx[key]]);
  _asUpdatePermuteBtn(gen, proto);
}

// ── Trouver le secteur opposé (à ~180°) dans la même génération ──────────────
function _asFindOppositeIdx(si) {
  const sec = _asFormSectors[si];
  if (!sec) return -1;
  const az  = sec.azimuth ?? 0;
  const gen = sec.generation;
  let bestIdx = -1, bestDiff = Infinity;
  _asFormSectors.forEach((s, i) => {
    if (i === si || s.generation !== gen) return;
    const d = Math.abs(Math.abs((s.azimuth ?? 0) - az) % 360 - 180);
    if (d < bestDiff) { bestDiff = d; bestIdx = i; }
  });
  return bestDiff < 45 ? bestIdx : -1;
}

// ── Épingler un mod pour un secteur (+ auto-épinglage du secteur opposé) ─────
function asPinMod(si, mod) {
  if (!_asFormSectors[si]) return;
  const newPin = (_asFormSectors[si].mod_pin === mod) ? null : mod;
  _asFormSectors[si].mod_pin = newPin;

  const gen   = _asFormSectors[si].generation;
  const proto = _asFormSectors[si].protocol;
  const key   = _asVarKey(gen, proto);
  const oppIdx = _asFindOppositeIdx(si);
  if (oppIdx !== -1) {
    const selBlock   = _asSelectedBlock[key];
    const modCount   = selBlock ? selBlock.pcis.filter(r => r.mod3 === newPin).length : 2;
    const canAutoPin = (newPin === null) || (modCount >= 2);
    if (canAutoPin) _asFormSectors[oppIdx].mod_pin = newPin;
  }

  _asVariants[key]   = _asComputeVariants(gen, proto);
  _asVariantIdx[key] = 0;
  _asRenderSectors();
  _asUpdatePermuteBtn(gen, proto);
}

// ── Mettre à jour l'apparence du bouton Permuter ─────────────────────────────
function _asUpdatePermuteBtn(gen, proto) {
  const key   = _asVarKey(gen, proto);
  const pSfx  = (proto && proto !== '') ? `-${proto}` : '';
  const btnId = `as-permute-btn-${gen}${pSfx}`;
  const btn   = document.getElementById(btnId);
  if (!btn) return;
  const total   = (_asVariants[key] || []).length;
  const current = _asVariantIdx[key] ?? 0;
  if (total > 1) {
    btn.textContent = `↻ ${current + 1}/${total}`;
    btn.classList.add('active');
  } else if (total === 1) {
    btn.textContent = '↻ (1)';
    btn.classList.remove('active');
  } else {
    btn.textContent = '↻';
    btn.classList.remove('active');
  }
}

// ── Gestion des secteurs ────────────────────────────────────────────────────
function asAddSector(gen) {
  const existing      = _asFormSectors.filter(s => s.generation === gen);
  const n             = Math.max(existing.length + 1, 3);
  const az            = existing.length * Math.round(360 / n);
  const defaultSuffix = gen === 'NR' ? 'e' : 'h';
  _asFormSectors.push({ label: '', azimuth: az, protocol: _asDeriveProtocol(gen, defaultSuffix), bandSuffix: defaultSuffix, generation: gen, mod_pin: null, recs: null, cells: [] });
  _asRelabelSectors();
  const si = _asFormSectors.length - 1;
  if (gen === _asActiveGenTab) {
    const sv = document.getElementById('as-step-val');
    if (sv) sv.textContent = _asFormSectors.filter(s => s.generation === gen).length;
  }
  _asUpdateTabCounts();
  _asRenderSectors();
  asAddCell(si);
}

function asRemoveSector(si) {
  const gen = _asFormSectors[si].generation;
  _asFormSectors.splice(si, 1);
  _asRelabelSectors();
  if (gen === _asActiveGenTab) {
    const sv = document.getElementById('as-step-val');
    if (sv) sv.textContent = _asFormSectors.filter(s => s.generation === gen).length;
  }
  _asUpdateTabCounts();
  _asRenderSectors();
  _asUpdatePreview();
}

function asAddCell(si) {
  const sec        = _asFormSectors[si];
  const gen        = sec.generation;
  const ref        = sec.cells[0];
  // Toujours la même bande que le secteur (hx pour les doublons)
  const bandSuffix = ref?.bandSuffix || sec.bandSuffix || (gen === 'NR' ? 'e' : 'h');
  const dupNum     = sec.cells.filter(c => c.bandSuffix === bandSuffix).length;
  const siteName   = document.getElementById('as-name').value;
  const name       = _asCellName(siteName, si, gen, bandSuffix, dupNum);
  sec.cells.push({ name, bandSuffix, pci: ref?.pci ?? null, recs: null,
    nearest_site: ref?.nearest_site ?? null, min_dist_km: ref?.min_dist_km ?? null, safe: ref?.safe ?? null });
  _asRenderSectors();
}

function asRemoveCell(si, ci) {
  _asFormSectors[si].cells.splice(ci, 1);
  _asRenderSectors();
  _asUpdatePreview();
}

function asSectorChange(si, field, val) {
  _asFormSectors[si][field] = field === 'azimuth' ? parseFloat(val) : val;
  _asRenderSectors();
  _asUpdatePreview();
}

// Changer le protocole FDD/TDD d'un secteur — remet toutes les cellules à la bande par défaut
function asSectorSetProtocol(si, proto) {
  const sec = _asFormSectors[si];
  if (!sec) return;
  sec.protocol = proto;
  const gen        = sec.generation;
  const info       = BAND_SUFFIX_INFO[gen];
  if (!info) return;
  const protoBands = Object.entries(info).filter(([, d]) => d.proto === proto).map(([suf]) => suf);
  if (!protoBands.length) return;
  const defaultSuf = protoBands[0];
  sec.bandSuffix   = defaultSuf;
  // Relabeler (le protocole ayant changé, les numéros de secteur changent)
  _asRelabelSectors();
  const siteName = document.getElementById('as-name').value;
  // Toutes les cellules prennent la même bande ; les doublons obtiennent hx, hxx…
  sec.cells.forEach((cell, ci) => {
    cell.bandSuffix = defaultSuf;
    cell.name       = _asCellName(siteName, si, gen, defaultSuf, ci);
  });
  _asRenderSectors();
}

// ── Cone highlight lors du survol d'une carte secteur ───────────────────────
function asHighlightCone(si) {
  const cone = _asPreviewLayers[si];
  if (!cone) return;
  cone.setStyle({ weight: 3, fillOpacity: 0.6, dashArray: null });
}
function asUnhighlightCone(si) {
  const cone = _asPreviewLayers[si];
  if (!cone) return;
  const sec = _asFormSectors[si];
  const pci = sec?.cells[0]?.pci;
  const col = pci != null ? (CONE_COL[pci % 3] || CONE_COL_GREY) : CONE_COL_GREY;
  cone.setStyle({ weight: 1.5, fillOpacity: 0.35, dashArray: '5 4', color: col, fillColor: col });
}

// ── Rendu du formulaire des secteurs ────────────────────────────────────────
function _asRenderSectors() {
  const _renderGenSection = (gen, containerId) => {
    const container = document.getElementById(containerId);
    if (!container) return;
    const genSectors = _asFormSectors
      .map((sec, si) => ({ sec, si }))
      .filter(({ sec }) => sec.generation === gen);

    if (!genSectors.length) {
      container.innerHTML = `<div class="as-empty-state">Aucun secteur — utilisez le stepper ou&nbsp;+&nbsp;Sect.</div>`;
      return;
    }
    const MOD_COL = { 0: '#3498db', 1: '#2ecc71', 2: '#e67e22' };

    // Grouper les secteurs par protocole (FDD en premier, puis TDD)
    const byProto   = {};
    const PROTO_ORD = ['FDD', 'TDD'];
    genSectors.forEach(item => {
      const p = item.sec.protocol || 'FDD';
      if (!byProto[p]) byProto[p] = [];
      byProto[p].push(item);
    });
    const protos     = [...PROTO_ORD.filter(p => byProto[p]), ...Object.keys(byProto).filter(p => !PROTO_ORD.includes(p))];
    const multiProto = protos.length > 1;

    const _renderCard = ({ sec, si }) => {
      const pinMod   = sec.mod_pin ?? null;
      const curMod   = sec.cells[0]?.pci != null ? sec.cells[0].pci % 3 : null;
      const modPills = [0, 1, 2].map(m => {
        const mc     = MOD_COL[m];
        const pinned = pinMod === m;
        const cur    = !pinned && curMod === m;
        const style  = pinned
          ? `background:${mc};color:#fff;border-color:${mc}`
          : cur
            ? `background:${mc}22;color:${mc};border-color:${mc};font-weight:700`
            : `background:transparent;color:var(--t-muted);border-color:var(--bd-sub)`;
        return `<button class="as-mod-pill" style="${style}"
                        onclick="event.stopPropagation();asPinMod(${si},${m})"
                        title="${pinned ? 'Désépingler' : 'Épingler mod ' + m}">mod${m}</button>`;
      }).join('');

      const recoHtml  = sec.recs ? _asRenderSectorRecsPanel(si, sec, sec.recs) : '';
      const cellsHtml = sec.cells.length === 0
        ? `<div class="as-empty-state" style="padding:6px 0">Aucune cellule.</div>`
        : sec.cells.map((cell, ci) => _asRenderCellRow(si, ci, sec, cell)).join('');

      return `
      <div class="as-sector-card"
           onmouseenter="asHighlightCone(${si})"
           onmouseleave="asUnhighlightCone(${si})">
        <div class="as-sector-hdr">
          <span class="as-sector-label">${sec.label}</span>
          <span class="as-label" style="margin-left:2px">Az</span>
          <input type="number" value="${sec.azimuth}" min="0" max="359" step="1" class="as-az-input"
                 onchange="asSectorChange(${si},'azimuth',this.value)">
          <span class="as-label">°</span>
          <div class="as-proto-toggle">
            <button class="as-proto-btn ${sec.protocol === 'FDD' ? 'as-proto-fdd' : ''}"
                    onclick="asSectorSetProtocol(${si},'FDD')">FDD</button>
            <button class="as-proto-btn ${sec.protocol === 'TDD' ? 'as-proto-tdd' : ''}"
                    onclick="asSectorSetProtocol(${si},'TDD')">TDD</button>
          </div>
          <div class="as-mod-pills">${modPills}</div>
          <button class="as-remove-btn" onclick="asRemoveSector(${si})" title="Supprimer">&times;</button>
        </div>
        <div class="as-cells-wrap">
          ${cellsHtml}
        </div>
        <div class="as-sector-footer">
          <button class="as-add-cell-btn" onclick="asAddCell(${si})">+ Cellule</button>
          <button class="as-sec-reco-btn${sec.recs ? ' active' : ''}" id="as-reco-btn-${si}"
                  onclick="asRecommendSector(${si})">${sec.recs ? 'Fermer ✕' : 'Recommander'}</button>
        </div>
        ${recoHtml}
      </div>`;
    };

    container.innerHTML = protos.map((proto, gi) => {
      const protoCol   = proto === 'FDD' ? '#3498db' : proto === 'TDD' ? '#2ecc71' : 'var(--t-muted)';
      const sep        = (gi > 0) ? `<div class="as-proto-group-sep"></div>` : '';
      const varKey     = _asVarKey(gen, proto);
      const varTotal   = (_asVariants[varKey] || []).length;
      const varCurrent = _asVariantIdx[varKey] ?? 0;
      const permBtnId  = `as-permute-btn-${gen}-${proto}`;
      const permTxt    = varTotal > 1 ? `↻ ${varCurrent + 1}/${varTotal}` : '↻';
      const permActive = varTotal > 1 ? ' active' : '';
      const addSectBtn = multiProto
        ? `<button class="as-proto-add-sect-btn" style="color:${protoCol};border-color:${protoCol}"
                   onclick="asAddSectorWithProto('${gen}','${proto}')">+ Sect.</button>`
        : '';
      const coneActive    = _asPreviewProtoFilter.has(proto) ? ' active' : '';
      const coneBtnId     = `as-prev-proto-${proto.toLowerCase()}`;
      const coneBtnProto  = proto === 'FDD' ? 'fdd' : 'tdd';
      const coneBtnHtml   = `<button class="as-proto-add-sect-btn as-proto-cone-btn as-proto-cone-${coneBtnProto}${coneActive}" id="${coneBtnId}"
                onclick="_asTogglePreviewProto('${proto}')" title="Afficher/masquer les cônes">&#x2B21; ${t('as.cones')}</button>`;
      const hdr = `<div class="as-proto-group-hdr" style="color:${protoCol}">
        <span>${proto}</span>
        <button class="as-proto-permute-btn${permActive}" id="${permBtnId}"
                style="margin-left:auto;color:${protoCol};border-color:${protoCol}"
                onclick="asPermuteBlock('${gen}','${proto}')" title="Permuter les variantes">${permTxt}</button>
        ${addSectBtn}
        ${coneBtnHtml}
      </div>`;
      return sep + hdr + byProto[proto].map(_renderCard).join('');
    }).join('');
  };

  _renderGenSection('LTE', 'as-sectors-lte');
  _renderGenSection('NR',  'as-sectors-nr');

  // Propagation voisins : visible seulement dans le tab LTE si ≥1 secteur LTE
  const nbSection = document.getElementById('as-nb-section');
  if (nbSection) {
    const hasLTE = _asFormSectors.some(s => s.generation === 'LTE');
    nbSection.style.display = (hasLTE && _asActiveGenTab === 'LTE') ? '' : 'none';
    if (!hasLTE) {
      _asHideNbCones();
      _asNbConesVisible = false;
      const btn  = document.getElementById('as-nb-toggle-btn');
      const body = document.getElementById('as-nb-body');
      if (btn)  { btn.textContent = t('as.show'); btn.classList.remove('active'); }
      if (body) body.style.display = 'none';
    }
  }
  _asUpdateTabCounts();
}

function _asRenderCellRow(si, ci, sec, cell) {
  // Initialiser bandSuffix sur la cellule si absent
  if (!cell.bandSuffix) cell.bandSuffix = sec.bandSuffix || (sec.generation === 'NR' ? 'e' : 'h');

  const pciVal   = cell.pci != null ? cell.pci : '';
  const pciColor = cell.pci != null ? (CONE_COL[cell.pci % 3] || CONE_COL_GREY) : 'var(--t-sec)';
  const maxPci   = sec.generation === 'NR' ? 1007 : 503;
  const bandHtml = _asRenderCellBandSelect(si, ci, sec, cell);

  return `<div class="as-cell-row" id="as-cell-${si}-${ci}">
    ${bandHtml}
    <input class="as-cell-name-input" type="text" value="${escHtml(cell.name)}"
           onchange="_asFormSectors[${si}].cells[${ci}].name=this.value">
    <div class="as-cell-pci-pair">
      <span class="as-cell-pci-lbl">PCI</span>
      <input class="as-cell-pci-input" type="number" value="${pciVal}" min="0" max="${maxPci}"
             placeholder="—" style="color:${pciColor}"
             onchange="_asFormSectors[${si}].cells[${ci}].pci=this.value?parseInt(this.value):null;_asRenderSectors()">
    </div>
    <button class="as-cell-remove-btn" onclick="asRemoveCell(${si},${ci})" title="Supprimer">&times;</button>
  </div>`;
}

// Panneau de recommandation au niveau secteur (applique à toutes les cellules)
function _asRenderSectorRecsPanel(si, sec, recs) {
  const { recommendations: list } = recs;
  const modColors = { 0: '#3498db', 1: '#2ecc71', 2: '#e67e22' };
  const pinnedMod = sec.mod_pin ?? null;

  const byMod = { 0: [], 1: [], 2: [] };
  list.forEach(r => { if (byMod[r.mod3] !== undefined) byMod[r.mod3].push(r); });

  const modsToShow = pinnedMod !== null ? [pinnedMod] : [0, 1, 2];

  const sections = modsToShow.map(mod => {
    const mc   = modColors[mod];
    const pcis = byMod[mod];
    if (!pcis.length) return `<div style="padding:4px 10px;font-size:10px;color:var(--t-muted)">Aucun PCI mod ${mod} disponible</div>`;
    const rows = pcis.map(r => {
      const distHtml = r.min_dist_km == null
        ? `<span class="rec-free">Libre</span>`
        : r.safe
          ? `<span class="rec-safe">${r.min_dist_km} km</span>`
          : `<span class="rec-risky">${r.min_dist_km} km</span>`;
      const nb = r.nearest_site ? `<span class="rec-neighbor">${escHtml(r.nearest_site)}</span>` : '';
      return `<div class="rec-item"
                  data-si="${si}" data-pci="${r.pci}"
                  data-nearest="${escHtml(r.nearest_site||'')}"
                  data-dist="${r.min_dist_km ?? ''}" data-safe="${r.safe}"
                  onclick="asApplyRecoFromEl(this)">
        <span class="rec-pci" style="color:${mc}">PCI&nbsp;${r.pci}</span>
        ${distHtml}${nb}
      </div>`;
    }).join('');
    const pinBadge = pinnedMod !== null ? `<span style="font-size:8px;opacity:.7">&nbsp;(épinglé)</span>` : '';
    return `<div>
      <div style="font-size:9px;font-weight:700;color:${mc};padding:3px 10px;background:${mc}18;letter-spacing:.3px">mod ${mod}${pinBadge}</div>
      ${rows}
    </div>`;
  }).join('');

  return `<div class="as-reco-panel">${sections}</div>`;
}

// ── PCIs utilisés dans tous les secteurs sauf celui-ci ─────────────────────
function asGetExcludedPcisExcludingSector(si) {
  const pcis = [];
  _asFormSectors.forEach((sec, ssi) => {
    if (ssi === si) return;
    sec.cells.forEach(c => { if (c.pci != null) pcis.push(c.pci); });
  });
  return [...new Set(pcis)];
}

// ── Recommandation PCI au niveau secteur (applique à toutes les cellules) ──
async function asRecommendSector(si) {
  // Toggle : si le panneau est déjà ouvert, le fermer
  if (_asFormSectors[si]?.recs) {
    _asFormSectors[si].recs = null;
    _asRenderSectors();
    return;
  }
  const lat = parseFloat(document.getElementById('as-lat').value);
  const lon = parseFloat(document.getElementById('as-lon').value);
  if (isNaN(lat) || isNaN(lon)) {
    _asShowErr('Entrez les coordonnées du site avant de calculer les recommandations.');
    return;
  }
  _asShowErr(null);
  const sec = _asFormSectors[si];
  const btn = document.getElementById(`as-reco-btn-${si}`);
  if (btn) { btn.classList.add('loading'); btn.textContent = '…'; btn.disabled = true; }

  try {
    const range = nsGetPciRange(sec.generation);
    const excl  = [...new Set([...asGetExcludedPcisExcludingSector(si), ...asGetAllUsedPcis()])];
    const res   = await pFetch('POST', 'new-site/recommend', {
      lat, lon,
      azimuth:       sec.azimuth,
      generation:    sec.generation,
      protocol:      sec.protocol,
      excluded_pcis: excl,
      pci_min:       range.min,
      pci_max:       range.max,
    });
    if (!res) { _asShowErr('Session expirée, rechargez la page.'); return; }
    const data = await res.json();
    if (!res.ok) { _asShowErr(data.detail || data.error || `Erreur ${res.status}`); return; }
    _asFormSectors[si].recs = data;
    _asRenderSectors();
  } catch (err) {
    _asShowErr('Erreur : ' + err.message);
    console.error('[asRecommendSector]', err);
  }
  if (btn) { btn.classList.remove('loading'); btn.textContent = 'Recommander'; btn.disabled = false; }
}

// ── Appliquer une recommandation à toutes les cellules du secteur ───────────
function asApplyRecoFromEl(el) {
  const si      = parseInt(el.dataset.si);
  const pci     = parseInt(el.dataset.pci);
  const nearest = el.dataset.nearest || null;
  const dist    = el.dataset.dist !== '' ? parseFloat(el.dataset.dist) : null;
  const safe    = el.dataset.safe === 'true';
  asApplyRecoToSector(si, pci, nearest, dist, safe);
}

function asApplyRecoToSector(si, pci, nearest, distKm, safe) {
  const sec  = _asFormSectors[si];
  sec.recs   = null;
  sec.cells.forEach(cell => {
    cell.pci          = pci;
    cell.nearest_site = nearest;
    cell.min_dist_km  = distKm;
    cell.safe         = safe;
  });
  _asRenderSectors();
  _asUpdatePreview();
}

// ── Sauvegarder / mettre à jour le site ─────────────────────────────────────
async function saveNewSite() {
  const errEl   = document.getElementById('as-save-err');
  const saveBtn = document.getElementById('as-save-btn');
  errEl.textContent = '';

  const lat = parseFloat(document.getElementById('as-lat').value);
  const lon = parseFloat(document.getElementById('as-lon').value);
  if (isNaN(lat) || isNaN(lon)) { errEl.textContent = 'Coordonnées invalides.'; return; }
  if (!_asFormSectors.length)   { errEl.textContent = 'Ajoutez au moins un secteur.'; return; }

  // ── Mode édition ──────────────────────────────────────────────────────────
  if (_asEditingName) {
    const site = { name: _asEditingName, lat, lon, note: _asSiteNote || '', sectors: JSON.parse(JSON.stringify(_asFormSectors)) };

    const idx = _asNewSites.findIndex(s => s.name === _asEditingName);
    if (idx >= 0) _asNewSites[idx] = site;

    const li = _asNewLayers.findIndex(e => e.site.name === _asEditingName);
    if (li >= 0) {
      _asNewLayers[li].layers.forEach(l => { try { l.remove(); } catch (_) {} });
      _asNewLayers.splice(li, 1);
    }
    _asSelectedNewSite = null;
    closeAddSiteModal();
    _asRenderNewSiteOnMap(site);
    _nsRenderList();
    pFetch('DELETE', `new-site/${encodeURIComponent(_asEditingName || '')}`).catch(() => {});
    pFetch('POST', 'new-site/save', site).catch(() => {});
    setStatus(`Site ${_asEditingName} mis à jour.`, 'ok');
    return;
  }

  // ── Mode nouveau site ─────────────────────────────────────────────────────
  const name = document.getElementById('as-name').value.trim().toUpperCase();
  if (!name) { errEl.textContent = 'Nom de site requis.'; return; }
  if (document.getElementById('as-name-err').textContent) { errEl.textContent = 'Corrigez le nom du site.'; return; }

  const site = { name, lat, lon, note: _asSiteNote || '', sectors: JSON.parse(JSON.stringify(_asFormSectors)) };

  if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = '…'; }
  try {
    const res  = await pFetch('POST', 'new-site/save', site);
    if (!res) { errEl.textContent = 'Session expirée, rechargez la page.'; return; }
    const data = await res.json();
    if (!res.ok) { errEl.textContent = data.detail || data.error || 'Erreur'; return; }
    _asNewSites.push(site);
    closeAddSiteModal();
    _asRenderNewSiteOnMap(site);
    _nsRenderList();
    setStatus(`Site ${name} ajouté sur la carte.`, 'ok');
  } catch (err) {
    errEl.textContent = 'Erreur réseau : ' + err.message;
  } finally {
    if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = t('as.add'); }
  }
}

// ── Export Excel ─────────────────────────────────────────────────────────────
async function exportNewSites() {
  if (!_asNewSites.length) { setStatus('Aucun site à exporter.', 'error'); return; }
  try {
    const res = await pFetch('POST', 'export/new-sites-xlsx', { sites: _asNewSites });
    if (!res || !res.ok) { setStatus('Erreur export', 'error'); return; }
    const blob = await res.blob();
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href = url; a.download = 'nouveaux_sites_pci.xlsx'; a.click();
    URL.revokeObjectURL(url);
  } catch (err) {
    setStatus('Erreur réseau : ' + err.message, 'error');
  }
}

// ── Rendu d'un nouveau site sur la carte ────────────────────────────────────
function _asConePoints(lat, lon, azimuth, rangeM = 200, aperture = 75, steps = 16) {
  const R    = 6371000;
  const half = aperture / 2;
  const pts  = [[lat, lon]];
  for (let i = 0; i <= steps; i++) {
    const ang  = (azimuth - half + i * (aperture / steps)) * Math.PI / 180;
    const dlat = (rangeM * Math.cos(ang)) / R;
    const dlon = (rangeM * Math.sin(ang)) / (R * Math.cos(lat * Math.PI / 180));
    pts.push([lat + dlat * 180 / Math.PI, lon + dlon * 180 / Math.PI]);
  }
  pts.push([lat, lon]);
  return pts;
}

function _asRenderNewSiteOnMap(site) {
  const layers    = [];
  const conePolys = [];   // [{cone, sec} ] pour colorisation au clic
  const GREY      = CONE_COL_GREY;

  // Cercle site — mêmes paramètres que les vrais sites
  const circle = L.circle([site.lat, site.lon], {
    radius: 60, color: GREY, weight: 2, fillColor: GREY, fillOpacity: 0.5,
    pane: 'siteCirclePane',
  }).addTo(map);
  circle.bindTooltip(escHtml(site.name), { permanent: false, direction: 'top', className: 'site-name-tooltip' });
  circle.on('click',     () => _asClickNewSite(site));
  circle.on('mouseover', () => circle.setStyle({ fillOpacity: 0.8 }));
  circle.on('mouseout',  () => circle.setStyle({ fillOpacity: 0.5 }));
  layers.push(circle);

  // Cônes — même style que les vrais sites (weight 1.5, fillOpacity 0.18)
  site.sectors.forEach(sec => {
    if (sec.azimuth == null) return;
    const pts = _asConePoints(site.lat, site.lon, sec.azimuth);
    const pci = sec.cells[0]?.pci;
    const col = pci != null ? (CONE_COL[pci % 3] || GREY) : GREY;
    const cone = L.polygon(pts, {
      color: col, weight: 1.5, fillColor: col, fillOpacity: 0.18, interactive: true,
    });
    const pciList = sec.cells.map(c => c.pci != null ? `PCI ${c.pci}` : '?').join(', ');
    cone.bindTooltip(`${escHtml(sec.label)} — Az:${sec.azimuth}&deg; — ${pciList}`, { direction: 'top' });
    cone.on('click', e => { L.DomEvent.stopPropagation(e); _asClickNewSite(site); });
    cone.addTo(map);
    conePolys.push({ cone, sec });
    layers.push(cone);
  });

  _asNewLayers.push({ site, layers, circle, conePolys });
}

function _asClickNewSite(site) {
  if (_asSelectedNewSite && _asSelectedNewSite !== site.name) _asDeselectNewSite();
  _asSelectedNewSite = site.name;

  const entry = _asNewLayers.find(e => e.site.name === site.name);
  if (entry) {
    entry.conePolys.forEach(({ cone }) => cone.setStyle({ fillOpacity: 0.35 }));
  }
  _asShowNewSitePopup(site);
}

function asEditNewSite(name) {
  const site = _asNewSites.find(s => s.name === name);
  if (site) { closePopup(); openAddSiteModal(site.lat, site.lon, site); map.flyTo([site.lat, site.lon], 14); }
}

function asExportSingleSite(name) {
  const site = _asNewSites.find(s => s.name === name);
  if (!site) return;
  pFetch('POST', 'export/new-sites-xlsx', { sites: [site] })
    .then(res => res.blob())
    .then(blob => {
      const url = URL.createObjectURL(blob);
      const a   = document.createElement('a');
      a.href = url; a.download = `${name}_pci.xlsx`; a.click();
      URL.revokeObjectURL(url);
    })
    .catch(() => setStatus('Erreur export', 'error'));
}

function _asDeselectNewSite() {
  if (!_asSelectedNewSite) return;
  const entry = _asNewLayers.find(e => e.site.name === _asSelectedNewSite);
  if (entry) {
    entry.conePolys.forEach(({ cone }) => cone.setStyle({ fillOpacity: 0.18 }));
  }
  _asSelectedNewSite = null;
}

function _asShowNewSitePopup(site) {
  document.getElementById('cell-popup-title').textContent =
    `${site.name} — ${t('popup.sectors', {n: site.sectors.length})}`;

  const allLTE  = site.sectors.filter(s => (s.generation || 'LTE') !== 'NR');
  const allNR   = site.sectors.filter(s => s.generation === 'NR');
  const hasLTE  = allLTE.length > 0;
  const hasNR   = allNR.length > 0;
  const hasBoth = hasLTE && hasNR;

  function makeTable(sectors, isNR) {
    let rows = '';
    sectors.forEach(sec => {
      if (!sec.cells.length) return;
      const pci0    = sec.cells[0]?.pci;
      const coneCol = pci0 != null ? (CONE_COL[pci0 % 3] || CONE_COL_GREY) : CONE_COL_GREY;
      const az      = sec.azimuth != null ? ` · Az ${sec.azimuth}°` : '';
      const protoTag = sec.protocol
        ? `<span class="pop-proto-tag" style="background:${PROTO_BG[sec.protocol]||'transparent'};color:${PROTO_COL[sec.protocol]||'var(--t-muted)'}">${sec.protocol}</span>`
        : '';
      const cols = isNR ? 5 : 6;
      rows += `<tr class="pop-sec-row"><td colspan="${cols}">
        <span class="pop-sec-dot" style="background:${coneCol}"></span>
        <strong>${escHtml(sec.label)}</strong>${az}${protoTag}
      </td></tr>`;
      sec.cells.forEach(c => {
        const pci  = c.pci != null ? c.pci : '—';
        const mod3 = c.pci != null ? c.pci % 3 : '—';
        if (isNR) {
          rows += `<tr>
            <td class="pop-td-sm pop-td-ellipsis" title="${escHtml(c.name)}">${escHtml(c.name)}</td>
            <td class="pop-td-sm pop-td-muted">—</td>
            <td>${pci}</td>
            <td class="pop-td-sm">${sec.protocol || '—'}</td>
            <td class="pop-td-sm pop-td-muted">${mod3}</td>
          </tr>`;
        } else {
          rows += `<tr>
            <td class="pop-td-sm pop-td-ellipsis" title="${escHtml(c.name)}">${escHtml(c.name)}</td>
            <td class="pop-td-sm pop-td-muted">—</td>
            <td>${pci}</td>
            <td class="pop-td-sm">${sec.protocol || '—'}</td>
            <td class="pop-td-sm pop-td-muted">${mod3}</td>
            <td class="pop-td-sm"><span class="ta-chip-none">—</span></td>
          </tr>`;
        }
      });
    });

    const hdrs = isNR
      ? `<th>${t('popup.hdr-nr-cell')}</th><th>${t('popup.hdr-cellid')}</th><th>${t('popup.hdr-pci')}</th><th>${t('popup.hdr-mode')}</th><th>${t('popup.hdr-mod3')}</th>`
      : `<th>${t('popup.hdr-cellname')}</th><th>${t('popup.hdr-cellid')}</th><th>${t('popup.hdr-pci')}</th><th>${t('popup.hdr-mode')}</th><th>${t('popup.hdr-mod3')}</th><th>${t('popup.hdr-ta')}</th>`;
    return `<table class="pop-unified-table"><thead><tr>${hdrs}</tr></thead><tbody>${rows}</tbody></table>`;
  }

  const lteFirst = !hasBoth || hasLTE;
  let tabsHtml = '<div class="popup-tabs">';
  if (hasLTE) {
    const active = !hasBoth || lteFirst;
    tabsHtml += `<button class="popup-tab lte-tab${active ? ' active' : ''}${!hasBoth ? ' solo' : ''}" data-tab="tab-lte" onclick="switchPopupTab('tab-lte')">
      <span class="tab-dot tab-dot-lte"></span>LTE 4G
    </button>`;
  }
  if (hasNR) {
    const active = !hasBoth || !lteFirst;
    tabsHtml += `<button class="popup-tab nr-tab${active ? ' active' : ''}${!hasBoth ? ' solo' : ''}" data-tab="tab-nr" onclick="switchPopupTab('tab-nr')">
      <span class="tab-dot tab-dot-nr"></span>NR 5G
    </button>`;
  }
  tabsHtml += '<div id="cell-popup-actions" class="popup-tabs-actions"></div></div>';

  let html = tabsHtml;
  if (hasLTE) {
    const hidden = hasBoth && !lteFirst ? ' style="display:none"' : '';
    html += `<div id="tab-lte" class="popup-tab-panel"${hidden}>${makeTable(allLTE, false)}</div>`;
  }
  if (hasNR) {
    const hidden = hasBoth && lteFirst ? ' style="display:none"' : '';
    html += `<div id="tab-nr" class="popup-tab-panel"${hidden}>${makeTable(allNR, true)}</div>`;
  }
  if (site.note) {
    html += `<div style="padding:7px 12px;font-size:10px;color:var(--t-muted);border-top:1px solid var(--bd-dim);line-height:1.5;white-space:pre-wrap">${escHtml(site.note)}</div>`;
  }
  if (!hasLTE && !hasNR) {
    html += `<div style="padding:10px 12px;color:var(--t-muted);font-size:11px">Aucun secteur.</div>`;
  }

  document.getElementById('cell-popup-body').innerHTML = html;

  const actionsEl = document.getElementById('cell-popup-actions');
  if (actionsEl) {
    const nameAttr = escJsAttr(site.name);
    actionsEl.innerHTML = `
      <button class="popup-cf-btn" onclick="asEditNewSite('${nameAttr}')">${t('as.edit-btn')}</button>
      <button class="popup-cf-btn" onclick="asExportSingleSite('${nameAttr}')">Export</button>
      <button class="popup-cf-btn" style="color:var(--danger);border-color:rgba(200,50,50,.3)" onclick="asDeleteNewSite('${nameAttr}')">${t('as.delete-btn')}</button>`;
  }

  const popup = document.getElementById('cell-popup');
  activePopupSiteId = null;
  if (!popup.classList.contains('visible')) {
    popup.style.left = popup.style.top = popup.style.bottom = popup.style.right = popup.style.transform = '';
  }
  popup.classList.add('visible');
}

function asDeleteNewSite(name) {
  if (_asSelectedNewSite === name) _asSelectedNewSite = null;
  _asNewSites = _asNewSites.filter(s => s.name !== name);
  const idx   = _asNewLayers.findIndex(e => e.site.name === name);
  if (idx >= 0) {
    _asNewLayers[idx].layers.forEach(l => { try { l.remove(); } catch (_) {} });
    _asNewLayers.splice(idx, 1);
  }
  closePopup();
  pFetch('DELETE', `new-site/${encodeURIComponent(name)}`).catch(() => {});
  _nsRenderList();
  setStatus(`Site ${name} supprimé.`, 'ok');
}

function _asUpdateNewSiteVisibility() {
  if (!map || typeof selectedGenerations === 'undefined') return;
  const showCones = map.getZoom() >= (typeof ZOOM_THR !== 'undefined' ? ZOOM_THR : 14);
  _asNewLayers.forEach(entry => {
    const anySecVisible = entry.site.sectors.some(sec => {
      const gen     = sec.generation || 'LTE';
      const genOk   = gen === 'NR' ? selectedGenerations.has('NR') : selectedGenerations.has('LTE');
      const protoOk = selectedProtocoles.has(sec.protocol || 'FDD');
      return genOk && protoOk;
    });
    const circleShow = _showNewSites && anySecVisible;
    if (circleShow) { if (!map.hasLayer(entry.circle)) entry.circle.addTo(map); }
    else              { entry.circle.remove(); }
    entry.conePolys.forEach(({ cone, sec }) => {
      const gen     = sec.generation || 'LTE';
      const genOk   = gen === 'NR' ? selectedGenerations.has('NR') : selectedGenerations.has('LTE');
      const protoOk = selectedProtocoles.has(sec.protocol || 'FDD');
      const show    = _showNewSites && showCones && genOk && protoOk;
      if (show) { if (!map.hasLayer(cone)) cone.addTo(map); }
      else       { cone.remove(); }
    });
  });
}

function toggleNewSitesVisibility() {
  _showNewSites = document.getElementById('chk-new-sites').checked;
  _asNewLayers.forEach(({ circle, conePolys }) => {
    if (_showNewSites) {
      circle.setStyle({ color: CONE_COL_GREY, fillColor: CONE_COL_GREY });
      conePolys.forEach(({ cone, sec }) => {
        const pci = sec.cells[0]?.pci;
        const col = pci != null ? (CONE_COL[pci % 3] || CONE_COL_GREY) : CONE_COL_GREY;
        cone.setStyle({ color: col, fillColor: col, fillOpacity: 0.18 });
      });
    } else {
      circle.setStyle({ color: CONE_COL_GREY, fillColor: CONE_COL_GREY });
      conePolys.forEach(({ cone }) => {
        cone.setStyle({ color: CONE_COL_GREY, fillColor: CONE_COL_GREY, fillOpacity: 0.07 });
      });
    }
  });
}

// ── Réaction changement de langue ────────────────────────────────────────────
document.addEventListener('langchange', () => {
  // Re-render ns-list labels
  _nsRenderList();
  // Update add/edit button label if modal is visible
  const asSaveBtn = document.getElementById('as-save-btn');
  if (asSaveBtn) {
    asSaveBtn.textContent = _asEditingName ? t('as.edit') : t('as.add');
  }
  const asTitleEl = document.getElementById('add-site-title');
  if (asTitleEl) {
    asTitleEl.textContent = _asEditingName ? t('as.title-edit') : t('as.title-new');
  }
});

// ── Initialisation DOM ───────────────────────────────────────────────────────
// La restauration des données serveur est gérée par app-auth.js (_initApp).
window.addEventListener('load', () => {
  initPopupDrag();
  initAddSiteModalDrag();

  const savedRadius = localStorage.getItem('pci_radius');
  if (savedRadius) {
    const el = document.getElementById('radius-input');
    if (el) el.value = savedRadius;
  }
});

const _radiusInputEl = document.getElementById('radius-input');
if (_radiusInputEl) {
  _radiusInputEl.addEventListener('input', () => {
    localStorage.setItem('pci_radius', _radiusInputEl.value);
  });
}

// ═══════════════════════════════════════════════════════════════════════════
// VISUALISATION PROPAGATION VOISINS 4G
// ═══════════════════════════════════════════════════════════════════════════

function _asHaversine(lat1, lon1, lat2, lon2) {
  const R  = 6371;
  const d1 = (lat2 - lat1) * Math.PI / 180;
  const d2 = (lon2 - lon1) * Math.PI / 180;
  const a  = Math.sin(d1/2)**2 + Math.cos(lat1*Math.PI/180)*Math.cos(lat2*Math.PI/180)*Math.sin(d2/2)**2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
}

function _asBearing(lat1, lon1, lat2, lon2) {
  const φ1 = lat1 * Math.PI / 180, φ2 = lat2 * Math.PI / 180;
  const Δλ = (lon2 - lon1) * Math.PI / 180;
  const y  = Math.sin(Δλ) * Math.cos(φ2);
  const x  = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}

function _asFacesTarget(azimuth, bearing, beamDeg) {
  let diff = Math.abs((bearing - azimuth + 360) % 360);
  if (diff > 180) diff = 360 - diff;
  return diff <= beamDeg / 2;
}

function _asHideNbCones() {
  _asNbConeLayers.forEach(l => { try { l.remove(); } catch (_) {} });
  _asNbConeLayers = [];
}

function _asNbGetModulos(lat, lon, radiusKm) {
  const mods = new Set();
  Object.values(siteIndex).forEach(({ site }) => {
    if (_asHaversine(lat, lon, site.lat, site.lon) > radiusKm) return;
    site.sectors.forEach(sec => {
      if (sec.generation !== 'LTE') return;
      const c = sec.cells.find(x => x != null);
      if (c) mods.add(c.pci_group ?? (c.pci % 3));
    });
  });
  return [...mods].sort((a, b) => a - b);
}

function _asNbRenderModuloChks(mods) {
  const el = document.getElementById('as-nb-modulo-chks');
  if (!el) return;
  if (!mods.length) {
    el.innerHTML = '<span class="as-nb-empty">Aucun site 4G dans ce rayon</span>';
    return;
  }
  mods.forEach(m => { if (_asNbActiveChk[m] === undefined) _asNbActiveChk[m] = true; });
  const allChk = mods.every(m => _asNbActiveChk[m] !== false);
  el.innerHTML = `<div class="as-nb-chk-row">
    <label class="as-nb-chk-lbl">
      <input type="checkbox" id="as-nb-chk-all" ${allChk ? 'checked' : ''} onchange="_asNbToggleAll(this.checked)">
      <span>Tous</span>
    </label>
    ${mods.map(m => {
      const col = CONE_COL[m] || '#95a5a6';
      const chk = _asNbActiveChk[m] !== false;
      return `<label class="as-nb-chk-lbl">
        <input type="checkbox" data-mod="${m}" ${chk ? 'checked' : ''} onchange="_asNbToggleMod(${m},this.checked)">
        <span class="as-nb-mod-dot" style="background:${col}"></span>
        <span>Mod ${m}</span>
      </label>`;
    }).join('')}
  </div>`;
}

function _asNbToggleAll(checked) {
  Object.keys(_asNbActiveChk).forEach(k => { _asNbActiveChk[k] = checked; });
  document.querySelectorAll('#as-nb-modulo-chks input[data-mod]').forEach(i => i.checked = checked);
  _asRedrawNbCones();
}

function _asNbToggleMod(mod, checked) {
  _asNbActiveChk[mod] = checked;
  const allEl = document.getElementById('as-nb-chk-all');
  if (allEl) allEl.checked = Object.values(_asNbActiveChk).every(Boolean);
  _asRedrawNbCones();
}

function _asNbToggleProto(proto) {
  if (_asNbProtoFilter.has(proto)) {
    _asNbProtoFilter.delete(proto);
  } else {
    _asNbProtoFilter.add(proto);
  }
  ['FDD', 'TDD'].forEach(p => {
    const btn = document.getElementById(`as-nb-proto-${p.toLowerCase()}`);
    if (btn) btn.classList.toggle('active', _asNbProtoFilter.has(p));
  });
  if (_asNbConesVisible) _asRedrawNbCones();
}

let _asPreviewProtoFilter = new Set(['FDD', 'TDD']);

function _asTogglePreviewProto(proto) {
  if (_asPreviewProtoFilter.has(proto)) {
    _asPreviewProtoFilter.delete(proto);
  } else {
    _asPreviewProtoFilter.add(proto);
  }
  ['FDD', 'TDD'].forEach(p => {
    const btn = document.getElementById(`as-prev-proto-${p.toLowerCase()}`);
    if (btn) btn.classList.toggle('active', _asPreviewProtoFilter.has(p));
  });
  _asUpdatePreview();
}

function _asShowNbCones() {
  _asHideNbCones();
  if (!map) return;
  const lat    = parseFloat(document.getElementById('as-lat')?.value);
  const lon    = parseFloat(document.getElementById('as-lon')?.value);
  const radius = parseFloat(document.getElementById('as-nb-radius')?.value) || 2;
  const stat   = document.getElementById('as-nb-ta-stat')?.value || 't_avg';
  if (isNaN(lat) || isNaN(lon)) { setStatus('Placez d\'abord le site sur la carte', 'warn'); return; }
  const mods = _asNbGetModulos(lat, lon, radius);
  _asNbRenderModuloChks(mods);
  _asRedrawNbCones(lat, lon, radius, stat);
}

function _asRedrawNbCones(lat, lon, radius, stat) {
  _asHideNbCones();
  if (!map) return;
  if (lat    === undefined) lat    = parseFloat(document.getElementById('as-lat')?.value);
  if (lon    === undefined) lon    = parseFloat(document.getElementById('as-lon')?.value);
  if (!radius)              radius = parseFloat(document.getElementById('as-nb-radius')?.value) || 2;
  if (!stat)                stat   = document.getElementById('as-nb-ta-stat')?.value || 't_avg';
  if (isNaN(lat) || isNaN(lon)) return;

  const DETECT_BEAM = 90; // angle de détection (faces le site ?)
  const VISUAL_BEAM = 75; // angle visuel du cône affiché

  Object.values(siteIndex).forEach(({ site }) => {
    const distKm = _asHaversine(lat, lon, site.lat, site.lon);
    if (distKm > radius) return;

    const bearingToNew = _asBearing(site.lat, site.lon, lat, lon);

    site.sectors.forEach(sec => {
      if (sec.generation !== 'LTE') return;
      if (sec.azimuth == null) return;

      // Filtre protocole FDD/TDD
      if (!_asNbProtoFilter.has(sec.protocole || 'FDD')) return;

      // Vérifier orientation vers le nouveau site (angle de détection élargi)
      if (!_asFacesTarget(sec.azimuth, bearingToNew, DETECT_BEAM)) return;

      // Modulo du secteur
      const firstCell = sec.cells.find(c => c != null);
      if (!firstCell) return;
      const mod = firstCell.pci_group ?? (firstCell.pci % 3);
      if (_asNbActiveChk[mod] === false) return;

      // Rayon du cône : max TA parmi toutes les cellules du secteur
      let coneRadiusM = 1000; // défaut 1 km si pas de TA
      let maxTaVal    = 0;
      let bestTaCell  = null;
      sec.cells.filter(c => c != null).forEach(c => {
        if (typeof _kpiTaData === 'undefined' || !_kpiTaData[c.name]) return;
        const taD = _kpiTaData[c.name];
        const val = taD[stat] ?? taD.t_avg ?? taD.avg ?? 0;
        if (val > maxTaVal) { maxTaVal = val; bestTaCell = c; }
      });
      if (maxTaVal > 0) coneRadiusM = Math.round(maxTaVal * 500);

      const hasTA = bestTaCell !== null;
      const col   = CONE_COL[mod] || '#95a5a6';
      const poly  = _asConePoints(site.lat, site.lon, sec.azimuth, coneRadiusM, VISUAL_BEAM);
      const layer = L.polygon(poly, {
        color:       col,
        weight:      hasTA ? 1.5 : 2,
        fillColor:   col,
        fillOpacity: hasTA ? 0.20 : 0.06,
        dashArray:   hasTA ? null : '7 5',
      }).addTo(map);

      const pciList = [...new Set(sec.cells.filter(c => c).map(c => c.pci))].join(', ');
      const taInfo  = hasTA ? ` | TA: ${maxTaVal.toFixed(3)} → ~${(maxTaVal/2).toFixed(2)} km` : ' | Pas de KPI TA (rayon 1 km)';
      layer.bindTooltip(
        `<b>${escHtml(site.site_id)}</b> · ${escHtml(sec.label)}<br>Az: ${sec.azimuth}° &nbsp;Mod: ${mod} &nbsp;PCI: ${pciList}<br>Dist: ${distKm.toFixed(2)} km${taInfo}`,
        { sticky: true, direction: 'top', className: 'as-nb-tip' }
      );
      _asNbConeLayers.push(layer);
    });
  });

  if (!_asNbConeLayers.length) setStatus('Aucun cône orienté vers ce site dans le rayon', 'warn');
}