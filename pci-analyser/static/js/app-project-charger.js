// ═══ app-project-charger.js — Système de projets + modal Charger + fichiers ═══

// ── Menu projet ─────────────────────────────────────────────────────────────

let _projectMenuOpen = false;

function _updateProjectExportItem() {
  const el = document.getElementById('pm-export-item');
  if (!el) return;
  const hasData = SITES.length > 0;
  el.style.opacity      = hasData ? '1' : '0.4';
  el.style.pointerEvents = hasData ? '' : 'none';
  el.style.cursor       = hasData ? 'pointer' : 'default';
}

function toggleProjectMenu() {
  _updateProjectExportItem();
  _projectMenuOpen = !_projectMenuOpen;
  const dropdown = document.getElementById('project-dropdown');
  if (_projectMenuOpen) {
    const rect = document.getElementById('project-btn').getBoundingClientRect();
    dropdown.style.top   = (rect.bottom + 4) + 'px';
    dropdown.style.left  = 'auto';
    dropdown.style.right = (window.innerWidth - rect.right) + 'px';
  }
  dropdown.style.display = _projectMenuOpen ? '' : 'none';
}

document.addEventListener('click', e => {
  if (_projectMenuOpen && !document.getElementById('project-menu-wrap').contains(e.target)) {
    _projectMenuOpen = false;
    document.getElementById('project-dropdown').style.display = 'none';
  }
});

// Ouvre la sélection de fichier projet (.pciproj) — déclenché depuis le menu projet ou le modal "Mes projets"
function openProjectPicker() {
  _projectMenuOpen = false;
  const dropdown = document.getElementById('project-dropdown');
  if (dropdown) dropdown.style.display = 'none';
  document.getElementById('project-input').click();
}

// ── Export projet (ZIP) ──────────────────────────────────────────────────────

async function exportProject() {
  _projectMenuOpen = false;
  document.getElementById('project-dropdown').style.display = 'none';
  if (!SITES.length) { setStatus(t('exp.no-data'), 'error'); return; }
  setStatus(t('exp.in-progress'), '');
  try {
    const res = await pFetch('GET', 'export/project');
    if (!res || !res.ok) {
      const d = await res?.json().catch(() => ({}));
      setStatus(d.detail || d.error || t('exp.error'), 'error');
      return;
    }
    const blob = await res.blob();
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    const titleEl = document.getElementById('project-btn-title');
    const safeName = (titleEl?.textContent || 'projet').trim().replace(/[\\/:*?"<>|]+/g, '_');
    a.href = url; a.download = `${safeName}.pciproj`; a.click();
    URL.revokeObjectURL(url);
    setStatus(t('exp.done'), 'ok');
  } catch (err) {
    setStatus(t('exp.error-msg', {msg: err.message}), 'error');
  }
}

// ── Nouveau projet ───────────────────────────────────────────────────────────

let _pendingNewProjectName = null; // nom en attente — projet créé côté serveur seulement au submit

async function newProject() {
  _projectMenuOpen = false;
  document.getElementById('project-dropdown').style.display = 'none';
  if (SITES.length) {
    if (!(await _confirmReplaceData())) return;
  }

  const name = prompt(t('prj.new-prompt'), 'Projet ' + new Date().toLocaleDateString('fr-FR'));
  if (!name || !name.trim()) return;

  // Réinitialiser l'état client (UI + données) sans créer de projet côté serveur
  if (typeof _resetProjectUiState === 'function') _resetProjectUiState();
  _currentProjectId     = null;
  if (typeof _setUrlPid === 'function') _setUrlPid(null); // retour page accueil tant que le projet n'existe pas côté serveur
  _pendingNewProjectName = name.trim();

  SITES              = [];
  CONFLICTS          = [];
  conflictsAnalyzed  = false;
  sysConflicts       = [];
  sysConflictsLoaded = false;
  if (typeof clearAppliedSolutions === 'function') clearAppliedSolutions();
  neighborsLoaded    = false;
  _neighborsLoaded   = false;
  _neighborsCount    = 0;
  _loadedBaseFiles      = [];
  _loadedNrDetailsFiles = [];
  _loadedNeighborsFiles = [];
  _loadedKpiTaFiles     = [];
  _loadedSysCfFiles     = [];
  updateFilesChip([]);
  buildConflictPanel();
  if (map) {
    siteCircles.forEach(entry => {
      if (entry && entry.circle) try { entry.circle.remove(); } catch (_) {}
    });
    sectorLayers.forEach(entry => {
      if (entry && entry.polygon) try { entry.polygon.remove(); } catch (_) {}
    });
    siteCircles.length  = 0;
    sectorLayers.length = 0;
    Object.keys(siteIndex).forEach(k => delete siteIndex[k]);
  }
  document.getElementById('empty-state').classList.remove('hidden');
  _setDataControlsEnabled(false);

  const nameEl = document.getElementById('project-btn-title');
  if (nameEl) nameEl.textContent = _pendingNewProjectName;

  openChargerModal();
}

// ── Import .pciproj ──────────────────────────────────────────────────────────

async function onProjectFileSelect(input) {
  const file = input.files[0];
  input.value = '';
  if (!file) return;

  if (SITES.length) {
    if (!(await _confirmReplaceData())) return;
  }

  setStatus(t('prj.import-prog'), '');
  try {
    const fd = new FormData();
    fd.append('file', file);
    const res  = await fetch('/api/projects/import', { method: 'POST', credentials: 'include', body: fd });
    const data = await res.json();
    if (!res.ok) { setStatus(_apiErr(data, t('prj.import-err')), 'error'); return; }

    if (typeof _resetProjectUiState === 'function') _resetProjectUiState();
    _currentProjectId = data.id;
    if (typeof _setUrlPid === 'function') _setUrlPid(data.id); // redirection vers la page projet
    const titleEl = document.getElementById('project-btn-title');
    if (titleEl) titleEl.textContent = data.name;
    if (typeof _closeProjectsModal === 'function') _closeProjectsModal();
    setStatus(t('prj.imported', {name: data.name}), 'ok');
    await _applyServerStateToClient();
  } catch (err) {
    setStatus(t('log.err-net', {msg: err.message}), 'error');
  }
}

// ── Upload avec progression (XHR) ────────────────────────────────────────────

function _pUploadXHR(path, formData, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', pUrl(path));
    xhr.withCredentials = true;
    xhr.upload.addEventListener('progress', e => {
      if (e.lengthComputable) onProgress(e.loaded, e.total);
    });
    xhr.addEventListener('load', () => {
      try {
        const d = JSON.parse(xhr.responseText);
        xhr.status < 400 ? resolve(d) : reject(new Error(d.detail || d.error || `HTTP ${xhr.status}`));
      } catch (_) { reject(new Error(t('log.err-invalid'))); }
    });
    xhr.addEventListener('error', () => reject(new Error(t('log.err-net-short'))));
    xhr.send(formData);
  });
}

// ── Chip fichiers chargés ────────────────────────────────────────────────────
let _loadedBaseFiles      = [];   // [{id, name, gen, uploaded_at}]
let _loadedNrDetailsFiles = [];   // [{id, name, uploaded_at}] — tous les fichiers détails NR stockés
let _loadedNeighborsFiles = [];   // [{id, name, uploaded_at}] — fichiers voisinage NR stockés
let _loadedKpiTaFiles     = [];   // [{id, name, uploaded_at}]
let _loadedSysCfFiles     = [];   // [{id, name, uploaded_at}]
let _neighborsLoaded = false;
let _neighborsCount  = 0;

function _fmtDate(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleString('fr-FR', { day:'2-digit', month:'2-digit', year:'2-digit', hour:'2-digit', minute:'2-digit' });
  } catch (_) { return ''; }
}

function updateFilesChip(filesData) {
  if (!filesData || typeof filesData !== 'object') return;

  // Nouveau format: {base, nr_details, neighbors, kpi_ta, sysconflicts}
  if (filesData.base !== undefined) {
    _loadedBaseFiles      = (filesData.base || []).map(f => ({ id: f.id, name: f.name, gen: f.gen || '4G', uploaded_at: f.uploaded_at || null }));
    _loadedNrDetailsFiles = (filesData.nr_details || []).map(f => ({ id: f.id, name: f.name, uploaded_at: f.uploaded_at || null }));
    _loadedNeighborsFiles = (filesData.neighbors || []).map(f => ({ id: f.id, name: f.name, uploaded_at: f.uploaded_at || null }));
    _loadedKpiTaFiles     = (filesData.kpi_ta || []).map(f => ({ id: f.id, name: f.name, uploaded_at: f.uploaded_at || null }));
    _loadedSysCfFiles     = (filesData.sysconflicts || []).map(f => ({ id: f.id, name: f.name, uploaded_at: f.uploaded_at || null }));
    if (typeof _cmRenderBase    === 'function') _cmRenderBase();
    if (typeof _cmRenderDetails === 'function') _cmRenderDetails();
    if (typeof _cmRenderVoisins === 'function') _cmRenderVoisins();
    if (typeof _cmRenderKpiTa   === 'function') _cmRenderKpiTa();
    if (typeof _cmRenderSysCf   === 'function') _cmRenderSysCf();
    return;
  }

  // Ancien format tableau (rétro-compat)
  const files = Array.isArray(filesData) ? filesData : (filesData.files || []);
  _loadedBaseFiles = files.map(f =>
    typeof f === 'string'
      ? { id: null, name: f, gen: '4G', uploaded_at: null }
      : { id: f.id ?? null, name: f.name || f.original_name, gen: f.gen || '4G', uploaded_at: f.uploaded_at || null }
  );
  if (!Array.isArray(filesData)) {
    if (filesData.nr_details !== undefined) {
      _loadedNrDetailsFiles = filesData.nr_details
        ? [{ id: filesData.nr_details.id, name: filesData.nr_details.name, uploaded_at: filesData.nr_details.uploaded_at || null }]
        : [];
    }
    if (filesData.neighbors_files !== undefined) {
      _loadedNeighborsFiles = (filesData.neighbors_files || []).map(f => ({ id: f.id, name: f.name, uploaded_at: f.uploaded_at || null }));
    }
    if (typeof _cmRenderKpiTa === 'function') _cmRenderKpiTa();
    if (typeof _cmRenderSysCf === 'function') _cmRenderSysCf();
  }
}

async function removeFile(fileId) {
  try {
    const res = await pFetch('DELETE', `files/${fileId}`);
    if (!res || !res.ok) {
      const d = await res?.json().catch(() => ({}));
      setStatus(d?.detail || 'Erreur suppression', 'error');
      return;
    }
    const d = await res.json();
    updateFilesChip(d);
    if (!_loadedBaseFiles.length) {
      SITES              = [];
      CONFLICTS          = [];
      conflictsAnalyzed  = false;
      sysConflicts       = [];
      sysConflictsLoaded = false;
      buildConflictPanel();
    }
  } catch (err) {
    setStatus('Erreur : ' + err.message, 'error');
  }
}

// ── Modal Charger (unifié) ───────────────────────────────────────────────────
// _cmClosable : false pendant la phase critique (création projet + bases 4G/5G
// + détails NR + analyse initiale) -- le modal ne peut être fermé ni par le
// bouton ni par un clic extérieur tant que ce rendu n'est pas disponible.
// Passe à true dès que la carte est utilisable ; les fichiers optionnels
// (voisins, KPI TA, conflits système) continuent alors en arrière-plan sans
// bloquer la fermeture ni l'interaction avec la carte.
let _cmClosable     = true;
let _cmBaseFiles    = [];   // [{file: File, gen: '4G'|'NR'}]
let _cmBasePending  = '4G';
let _cmVoisinsFiles = [];   // [File]
let _cmDetailsFile  = null;
let _cmKpiTaFile    = null; // File | null — KPI Timing Advance (optionnel 4G)
let _cmSysCfFile    = null; // File | null — Fichier conflits système (optionnel)

// ── Tâches en arrière-plan (fichiers optionnels) ─────────────────────────────
// Persiste tant qu'au moins une tâche est en cours -- survit à la fermeture/
// réouverture du modal, pour pouvoir observer la progression en revenant.
let _bgJobs = []; // [{key, label, status:'running'|'ok'|'error', sub, err}]

function _bgJobsActive() {
  return _bgJobs.some(j => j.status === 'running');
}

function _bgJobStart(key, label) {
  _bgJobs = _bgJobs.filter(j => j.key !== key);
  _bgJobs.push({ key, label, status: 'running', sub: '' });
  _cmRenderLog();
  _updateBgIndicator();
}

function _bgJobDone(key, label, sub = '') {
  const j = _bgJobs.find(j => j.key === key);
  if (j) { j.label = label; j.sub = sub; j.status = 'ok'; }
  _cmRenderLog();
  _updateBgIndicator();
}

function _bgJobError(key, label) {
  const j = _bgJobs.find(j => j.key === key);
  if (j) { j.label = label; j.status = 'error'; }
  _cmRenderLog();
  _updateBgIndicator();
}

function _updateBgIndicator() {
  const el = document.getElementById('sb-bg-indicator');
  if (!el) return;
  const running = _bgJobs.filter(j => j.status === 'running').length;
  if (running === 0) { el.style.display = 'none'; return; }
  el.style.display = 'flex';
  document.getElementById('sb-bg-text').textContent =
    `Traitement en arrière-plan (${running} fichier${running > 1 ? 's' : ''}…)`;
}

// ── Verrouillage de fermeture (phase critique uniquement) ────────────────────
function _cmSetClosable(closable) {
  _cmClosable = closable;
  const cancelBtn = document.getElementById('cm-cancel-btn');
  const modal      = document.getElementById('charger-modal');
  if (cancelBtn) {
    cancelBtn.disabled  = !closable;
    cancelBtn.textContent = closable ? 'Fermer' : 'Annuler';
  }
  if (modal) modal.classList.toggle('cm-locked', !closable);
}

function openChargerModal() {
  _cmBaseFiles    = [];
  _cmVoisinsFiles = [];
  _cmDetailsFile  = null;
  _cmKpiTaFile    = null;
  _cmSysCfFile    = null;
  _cmRenderBase();
  _cmRenderVoisins();
  _cmRenderDetails();
  _cmRenderKpiTa();
  _cmRenderSysCf();
  document.getElementById('cm-error').style.display = 'none';
  document.getElementById('cm-base-input').value    = '';
  document.getElementById('cm-voisins-input').value = '';
  document.getElementById('cm-details-input').value = '';
  document.getElementById('kpi-ta-file-input').value = '';
  document.getElementById('cm-syscf-input').value   = '';
  // L'historique des tâches en arrière-plan ne persiste que tant qu'il en
  // reste d'actives -- une fois toutes terminées, une nouvelle ouverture
  // repart sur un journal vierge plutôt que d'accumuler l'historique.
  if (_bgJobs.length && !_bgJobsActive()) _bgJobs = [];
  if (_bgJobs.length) { _cmRenderLog(); } else { _cmClearLog(); }
  // Une ouverture "fraîche" du modal est toujours fermable -- seul submitCharger()
  // reverrouille pendant la phase critique (bases + détails NR + analyse).
  _cmSetClosable(true);
  document.getElementById('charger-modal').classList.add('open');
}

function closeChargerModal() {
  if (!_cmClosable) return; // phase critique en cours -- fermeture bloquée
  document.getElementById('charger-modal').classList.remove('open');
  if (_pendingNewProjectName) {
    _pendingNewProjectName = null;
    const nameEl = document.getElementById('project-btn-title');
    if (nameEl) nameEl.textContent = t('prj.default-title');
  }
}

function cmAddBase(gen) {
  _cmBasePending = gen;
  document.getElementById('cm-base-input').click();
}

function cmOnBaseSelect(input) {
  for (const f of input.files) _cmBaseFiles.push({ file: f, gen: _cmBasePending });
  _cmRenderBase();
  input.value = '';
}

function _cmFileItemHtml(name, removeFn, loaded, date) {
  const nameEsc = escHtml(name);
  const dateStr = date ? `<span class="cm-file-date">${_fmtDate(date)}</span>` : '';
  const action  = removeFn
    ? `<span class="cm-file-del" onclick="${removeFn}" title="${t('prj.file-remove')}">&times;</span>`
    : (loaded ? `<span style="font-size:9px;color:var(--t-muted);flex-shrink:0">${t('prj.file-loaded')}</span>` : '');
  return `<div class="cm-file-item">
    <span class="cm-file-name" title="${nameEsc}"${loaded && !removeFn ? ' style="opacity:.7"' : ''}>${nameEsc}</span>
    ${dateStr}${action}
  </div>`;
}

function _cmRenderBase() {
  const el4g = document.getElementById('cm-base-4g-list');
  const elNr = document.getElementById('cm-base-nr-list');
  let html4g = '', htmlNr = '';

  // Fichiers en attente d'upload en premier (les plus récents)
  _cmBaseFiles.forEach((item, i) => {
    const html = _cmFileItemHtml(item.file.name, `_cmRemoveBase(${i})`, false, null);
    if (item.gen === 'NR') htmlNr += html; else html4g += html;
  });
  // Fichiers chargés : plus récent en haut
  [..._loadedBaseFiles].reverse().forEach(f => {
    const removeFn = f.id ? `removeFile(${f.id})` : null;
    const html = _cmFileItemHtml(f.name, removeFn, true, f.uploaded_at);
    if (f.gen === 'NR') htmlNr += html; else html4g += html;
  });

  if (el4g) { el4g.innerHTML = html4g; el4g.scrollTop = 0; }
  if (elNr)  { elNr.innerHTML  = htmlNr;  elNr.scrollTop  = 0; }
}

function _cmRemoveBase(i) {
  _cmBaseFiles.splice(i, 1);
  _cmRenderBase();
}

function cmPickVoisins() {
  document.getElementById('cm-voisins-input').click();
}

function cmOnVoisinsSelect(input) {
  for (const f of input.files) _cmVoisinsFiles.push(f);
  _cmRenderVoisins();
  input.value = '';
}

function _cmRenderVoisins() {
  const el = document.getElementById('cm-voisins-list');
  if (!el) return;
  let html = '';
  // Pending en premier
  _cmVoisinsFiles.forEach((f, i) => { html += _cmFileItemHtml(f.name, `_cmRemoveVoisin(${i})`, false, null); });
  // Chargés : plus récent en haut
  [..._loadedNeighborsFiles].reverse().forEach(f => {
    const removeFn = f.id ? `removeFile(${f.id})` : null;
    html += _cmFileItemHtml(f.name, removeFn, true, f.uploaded_at);
  });
  el.innerHTML = html;
  el.scrollTop = 0;
}

function _cmRemoveVoisin(i) {
  _cmVoisinsFiles.splice(i, 1);
  _cmRenderVoisins();
}

// Fichier détails NR : même pattern que les autres listes (cm-file-item).
function _cmRenderDetails() {
  const el = document.getElementById('cm-details-list');
  if (!el) return;
  let html = '';
  // Pending en premier
  if (_cmDetailsFile) {
    html += _cmFileItemHtml(_cmDetailsFile.name, '_cmRemoveDetails()', false, null);
  }
  // Chargés : plus récent en haut
  [..._loadedNrDetailsFiles].reverse().forEach(f => {
    const removeFn = f.id ? `removeFile(${f.id})` : null;
    html += _cmFileItemHtml(f.name, removeFn, true, f.uploaded_at);
  });
  el.innerHTML = html;
  el.scrollTop = 0;
}

function _cmRemoveDetails() {
  _cmDetailsFile = null;
  document.getElementById('cm-details-input').value = '';
  _cmRenderDetails();
}

function cmOnDetailsSelect(input) {
  const f = input.files[0];
  if (!f) return;
  _cmDetailsFile = f;
  _cmRenderDetails();
}

function _cmRenderKpiTa() {
  const el = document.getElementById('cm-kpi-ta-status');
  if (!el) return;
  let html = '';
  if (_cmKpiTaFile) {
    html += _cmFileItemHtml(_cmKpiTaFile.name, '_cmRemoveKpiTa()', false, null);
  }
  [..._loadedKpiTaFiles].reverse().forEach(f => {
    const removeFn = f.id ? `removeFile(${f.id})` : null;
    html += _cmFileItemHtml(f.name, removeFn, true, f.uploaded_at);
  });
  el.innerHTML = html;
  el.scrollTop = 0;
}

function _cmRemoveKpiTa() {
  _cmKpiTaFile = null;
  document.getElementById('kpi-ta-file-input').value = '';
  _cmRenderKpiTa();
}

function _cmOnKpiTaSelect(input) {
  const f = input.files[0];
  if (!f) return;
  _cmKpiTaFile = f;
  _cmRenderKpiTa();
}

// ── Conflits système ──────────────────────────────────────────────────────────
function _cmRenderSysCf() {
  const el = document.getElementById('cm-syscf-status');
  if (!el) return;
  let html = '';
  if (_cmSysCfFile) {
    html += _cmFileItemHtml(_cmSysCfFile.name, '_cmRemoveSysCf()', false, null);
  }
  [..._loadedSysCfFiles].reverse().forEach(f => {
    const removeFn = f.id ? `removeFile(${f.id})` : null;
    html += _cmFileItemHtml(f.name, removeFn, true, f.uploaded_at);
  });
  el.innerHTML = html;
  el.scrollTop = 0;
}

function _cmRemoveSysCf() {
  _cmSysCfFile = null;
  document.getElementById('cm-syscf-input').value = '';
  _cmRenderSysCf();
}

function _cmOnSysCfSelect(input) {
  const f = input.files[0];
  if (!f) return;
  _cmSysCfFile = f;
  _cmRenderSysCf();
}

function _cmShowError(msg) {
  const el = document.getElementById('cm-error');
  el.textContent = msg;
  el.style.display = msg ? '' : 'none';
}

// ── Log par étapes (remplace la barre de progression) ────────────────────────
let _cmLogEntries = [];

function _cmLogStep(msg, sub = '') {
  _cmLogEntries.push({ msg, sub, status: 'pending' });
  _cmRenderLog();
}

function _cmLogDone(msg, sub = '') {
  const last = _cmLogEntries[_cmLogEntries.length - 1];
  if (last) { last.msg = msg; last.sub = sub; last.status = 'ok'; }
  _cmRenderLog();
}

function _cmLogError(msg) {
  const last = _cmLogEntries[_cmLogEntries.length - 1];
  if (last) { last.msg = msg; last.status = 'error'; }
  else _cmLogEntries.push({ msg, sub: '', status: 'error' });
  _cmRenderLog();
}

function _cmRenderLog() {
  const el = document.getElementById('cm-log');
  if (!el) return;

  // Journal unique = étapes critiques (bases/détails/analyse) suivies des
  // tâches d'arrière-plan (voisins/KPI TA/conflits système), même format.
  const bgEntries = _bgJobs.map(j => ({
    msg: j.label, sub: j.sub || '',
    status: j.status === 'running' ? 'pending' : (j.status === 'error' ? 'err' : 'ok'),
  }));
  const entries = [
    ..._cmLogEntries.map(e => ({ ...e, status: e.status === 'error' ? 'err' : e.status })),
    ...bgEntries,
  ];

  if (!entries.length) { el.style.display = 'none'; el.innerHTML = ''; return; }
  el.style.display = '';
  el.innerHTML = entries.map(e => {
    const icon = e.status === 'ok' ? '✓' : e.status === 'err' ? '✗' : '↻';
    return `<div class="cm-log-row cm-log-${e.status}">
      <span class="cm-log-icon">${icon}</span>
      <span class="cm-log-txt">${escHtml(e.msg)}</span>
    </div>${e.sub ? `<div class="cm-log-sub">${escHtml(e.sub)}</div>` : ''}`;
  }).join('');
  el.scrollTop = el.scrollHeight;
}

function _cmClearLog() {
  _cmLogEntries = [];
  _cmRenderLog(); // ré-affiche uniquement ce qu'il reste dans _bgJobs, s'il y en a
}

// Compat (appelé depuis l'ancien code si jamais)
function _cmSetProgress(ratio, label) { /* no-op, remplacé par logs */ }
function _cmHideProgress() { _cmClearLog(); }

async function submitCharger() {
  _cmShowError('');
  _cmClearLog();

  const hasNewBase     = _cmBaseFiles.length > 0;
  const hasExisting    = _loadedBaseFiles.length > 0;
  const hasVoisins     = _cmVoisinsFiles.length > 0;
  const hasDetails     = _cmDetailsFile !== null;
  const hasKpiTa       = _cmKpiTaFile !== null;
  const hasSysCf       = _cmSysCfFile !== null;
  const hasNRBase      = _cmBaseFiles.some(f => f.gen === 'NR') || _loadedBaseFiles.some(f => f.gen === 'NR');
  const detailsCovered = hasDetails || _loadedNrDetailsFiles.length > 0;

  if (!hasNewBase && !hasExisting)                       { _cmShowError(t('prj.no-base')); return; }
  if (hasNRBase && !detailsCovered)                      { _cmShowError(t('prj.nr-required')); return; }
  if (!hasNewBase && !hasVoisins && !hasKpiTa && !hasSysCf) { closeChargerModal(); return; }

  // ── Créer le projet si nouveau ────────────────────────────────────────────
  if (_pendingNewProjectName) {
    _cmLogStep(t('log.create-project', {name: _pendingNewProjectName}));
    try {
      const res  = await fetch('/api/projects', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ name: _pendingNewProjectName }),
      });
      const data = await res.json();
      if (!res.ok) { _cmLogError(data.detail || t('log.err-create')); _cmShowError(data.detail || ''); return; }
      _currentProjectId = data.id;
      if (typeof _setUrlPid === 'function') _setUrlPid(data.id); // redirection vers la page projet
      const nameEl = document.getElementById('project-btn-title');
      if (nameEl) nameEl.textContent = data.name;
      _pendingNewProjectName = null;
      _cmLogDone(t('log.project-created', {name: data.name}));
    } catch (err) {
      _cmLogError(t('log.err-net', {msg: err.message}));
      _cmShowError(err.message);
      return;
    }
  }

  if (!_currentProjectId) { _cmShowError(t('log.no-project')); return; }

  const btn = document.getElementById('cm-load-btn');
  btn.disabled = true;
  _cmSetClosable(false); // phase critique : bases 4G/5G + détails NR + analyse

  // Compteur de fichiers pour la progression XHR (affichage % dans le log)
  function makeProgress(stepLabel, totalB) {
    return (loaded) => {
      if (totalB <= 0) return;
      const pct = Math.min(99, Math.round((loaded / totalB) * 100));
      const last = _cmLogEntries[_cmLogEntries.length - 1];
      if (last && last.status === 'pending') { last.msg = `${stepLabel} — ${pct}%`; _cmRenderLog(); }
    };
  }

  // Copies locales des fichiers optionnels -- capturées avant de les vider,
  // pour le passage en arrière-plan une fois la phase critique terminée.
  const bgVoisinsFiles = hasVoisins ? _cmVoisinsFiles.slice() : [];
  const bgKpiTaFile     = hasKpiTa ? _cmKpiTaFile : null;
  const bgSysCfFile     = hasSysCf ? _cmSysCfFile : null;
  if (hasVoisins) _cmVoisinsFiles = [];
  if (hasKpiTa)   _cmKpiTaFile    = null;
  if (hasSysCf)   _cmSysCfFile    = null;
  _cmRenderVoisins(); _cmRenderKpiTa(); _cmRenderSysCf();

  try {
    // ── 1. Fichiers de base (4G / 5G) — critique, bloquant ───────────────────
    if (hasNewBase) {
      const byGen = {};
      _cmBaseFiles.forEach(({ file, gen }) => { (byGen[gen] = byGen[gen] || []).push(file); });
      for (const [gen, files] of Object.entries(byGen)) {
        const label = gen === 'NR' ? '5G NR' : '4G LTE';
        const names = files.map(f => f.name).join(', ');
        const totalB = files.reduce((s, f) => s + f.size, 0);
        _cmLogStep(t('log.upload', {label, n: files.length, s: files.length > 1 ? 's' : ''}));
        const fd = new FormData();
        files.forEach(f => fd.append('files', f));
        fd.append('gen', gen);
        const data = await _pUploadXHR('files/upload', fd, makeProgress(`Upload ${label}`, totalB));
        _cmBaseFiles = _cmBaseFiles.filter(item => item.gen !== gen); // vider après upload
        updateFilesChip(data);
        _cmLogDone(t('log.upload-done', {label}), names);
      }
    }

    // ── 2. Détails NR — critique, bloquant (nécessaire au rendu PCI du 5G) ───
    if (hasDetails) {
      _cmLogStep(t('log.upload-details', {name: _cmDetailsFile.name}));
      const fd3 = new FormData();
      fd3.append('details_file', _cmDetailsFile);
      const detName = _cmDetailsFile.name;
      const detData = await _pUploadXHR('upload-nr-details', fd3, makeProgress('Upload détails NR', _cmDetailsFile.size));
      _cmDetailsFile = null; // vider après upload réussi
      updateFilesChip(detData);  // reçoit les vraies dates/IDs du serveur
      _cmLogDone(t('log.details-done'), detName);
    }

    // ── 3. Analyse — critique, bloquant ───────────────────────────────────────
    const needAnalyze = hasNewBase || hasDetails || SITES.length === 0;
    if (needAnalyze) {
      const radiusM = parseInt(document.getElementById('radius-input').value, 10) || 10000;

      _cmLogStep(t('log.analyze'));
      showSpinner(t('log.analyze-spinner'));
      const analysisRes  = await pFetch('POST', 'analyze', { conflict_radius_m: radiusM });
      const analysisData = await analysisRes.json();
      if (!analysisRes.ok) throw new Error(analysisData.detail || analysisData.error || 'Erreur analyse');
      const nCells = analysisData.stats?.total_cells ?? '?';
      _cmLogDone(t('log.analyze-done', {n: nCells}));

      _cmLogStep(t('log.detect'));
      const cfRes  = await pFetch('POST', 'analyze-conflicts', { conflict_radius_m: radiusM });
      const data   = cfRes.ok ? await cfRes.json() : analysisData;
      const nCf    = data.conflicts?.length ?? 0;
      _cmLogDone(t('log.detect-done', {n: nCf, s: nCf !== 1 ? 's' : ''}));

      hideSpinner();
      renderAnalysis(data);
      if (data.conflicts?.length) {
        CONFLICTS         = data.conflicts;
        conflictsAnalyzed = true;
        const cfBtn = document.getElementById('conflict-analyze-btn');
        if (cfBtn) cfBtn.textContent = t('prj.reanalyze-btn');
      }
      refreshSiteColors();
    } else {
      hideSpinner();
    }

    // ── Déverrouillage : la carte est utilisable -- on ferme tout de suite ───
    // Ne pas attendre un clic de l'utilisateur : le but est de lui rendre la
    // main sur la carte dès que possible. Le reste (voisins/KPI TA/conflits
    // système, s'il y en a) continue juste en dessous, en arrière-plan.
    btn.disabled = false;
    _cmSetClosable(true);
    await new Promise(r => setTimeout(r, 300)); // laisse voir le dernier ✓ avant de fermer
    closeChargerModal();

    _cmRunBackgroundTasks({ voisinsFiles: bgVoisinsFiles, kpiTaFile: bgKpiTaFile, sysCfFile: bgSysCfFile });
  } catch (err) {
    hideSpinner();
    _cmLogError(err.message);
    _cmShowError(err.message);
    btn.disabled = false;
    _cmSetClosable(true); // ne pas bloquer l'utilisateur sur une erreur de la phase critique
  }
}

// ── Phase arrière-plan : voisins / KPI TA / conflits système ─────────────────
// Lancées en parallèle (Promise.allSettled) plutôt qu'en séquence : ce sont
// des uploads indépendants vers des endpoints différents, rien n'oblige à
// attendre l'un pour démarrer l'autre. Chaque tâche met à jour _bgJobs au fur
// et à mesure -- visible dans l'indicateur de la barre de statut et, si le
// modal est rouvert, dans le journal détaillé.
async function _cmRunBackgroundTasks({ voisinsFiles, kpiTaFile, sysCfFile }) {
  const jobs = [];

  if (voisinsFiles && voisinsFiles.length) {
    jobs.push((async () => {
      const key   = 'neighbors';
      const names = voisinsFiles.map(f => f.name).join(', ');
      _bgJobStart(key, t('log.upload-neighbors', {n: voisinsFiles.length, s: voisinsFiles.length > 1 ? 's' : ''}));
      try {
        const fd2 = new FormData();
        voisinsFiles.forEach(f => fd2.append('neighbors_files', f));
        const data = await _pUploadXHR('upload-neighbors', fd2, () => {});
        neighborsLoaded  = true;
        _neighborsLoaded = true;
        _neighborsCount  = data.site_count || 0;
        updateFilesChip(data);
        invalidateNbCfCache();
        _loadNbPciConflicts();
        _bgJobDone(key, t('log.neighbors-done', {n: _neighborsCount}), names);
      } catch (err) {
        _bgJobError(key, `${t('log.upload-neighbors', {n: voisinsFiles.length, s: ''})} — ${err.message}`);
      }
    })());
  }

  if (kpiTaFile) {
    jobs.push((async () => {
      const key = 'kpi_ta';
      _bgJobStart(key, t('log.upload-kpi', {name: kpiTaFile.name}));
      try {
        const fdTa = new FormData();
        fdTa.append('file', kpiTaFile);
        const taDat = await _pUploadXHR('upload-kpi-ta', fdTa, () => {});
        updateFilesChip(taDat);
        if (typeof loadKpiTa === 'function') await loadKpiTa();
        _bgJobDone(key, t('log.kpi-done', {n: taDat?.cell_count ?? '?'}), kpiTaFile.name);
      } catch (err) {
        _bgJobError(key, `KPI TA — ${err.message}`);
      }
    })());
  }

  if (sysCfFile) {
    jobs.push((async () => {
      const key = 'sysconflicts';
      _bgJobStart(key, t('log.upload-syscf', {name: sysCfFile.name}));
      try {
        const fdCf = new FormData();
        fdCf.append('file', sysCfFile);
        const cfData = await _pUploadXHR('upload-system-conflicts', fdCf, () => {});
        updateFilesChip(cfData);
        const r2 = await pFetch('GET', 'system-conflicts');
        const d2 = await r2.json();
        if (typeof sysConflicts !== 'undefined') {
          sysConflicts = d2.conflicts || [];
          if (typeof sysConflictsLoaded !== 'undefined') sysConflictsLoaded = true;
          if (typeof _sysAnalysisNeedsRebuild !== 'undefined') _sysAnalysisNeedsRebuild = true;
          if (typeof filterSysConflicts === 'function') filterSysConflicts();
          if (typeof refreshSiteColors   === 'function') refreshSiteColors();
          const badge = document.getElementById('cf-sys-badge');
          if (badge) badge.textContent = sysConflicts.length;
        }
        _bgJobDone(key, t('log.syscf-done', {n: d2.count ?? (d2.conflicts?.length ?? '?')}), sysCfFile.name);
      } catch (err) {
        _bgJobError(key, `Conflits système — ${err.message}`);
      }
    })());
  }

  if (!jobs.length) return;
  await Promise.allSettled(jobs);
}


// ── Helpers compat ───────────────────────────────────────────────────────────
function openUploadModal()  { openChargerModal(); }
function closeUploadModal() { closeChargerModal(); }
