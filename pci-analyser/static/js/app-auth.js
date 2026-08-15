// ═══ app-auth.js — État du projet courant, restauration serveur, modal "Mes projets" ═══

// ── Log overlay chargement projet ────────────────────────────────────────────
let _loEntries = [];

function _loShow(title) {
  _loEntries = [];
  const overlay = document.getElementById('load-overlay');
  const titleEl = document.getElementById('load-overlay-title');
  if (titleEl) titleEl.textContent = title || t('auth.overlay-title');
  _loRender();
  if (overlay) overlay.classList.add('active');
}

function _loHide() {
  const overlay = document.getElementById('load-overlay');
  if (overlay) overlay.classList.remove('active');
  _loEntries = [];
}

function _loStep(msg) {
  _loEntries.push({ msg, status: 'pending' });
  _loRender();
}

function _loDone(msg, sub) {
  const last = _loEntries[_loEntries.length - 1];
  if (last) { last.msg = msg; if (sub) last.sub = sub; last.status = 'ok'; }
  _loRender();
}

function _loRender() {
  const el = document.getElementById('load-overlay-log');
  if (!el) return;
  el.innerHTML = _loEntries.map(e => {
    const icon = e.status === 'ok' ? '✓' : e.status === 'error' ? '✗' : '↻';
    const cls  = `cm-log-${e.status}`;
    return `<div class="cm-log-row ${cls}">
      <span class="cm-log-icon">${icon}</span>
      <span class="cm-log-txt">${e.msg}</span>
    </div>${e.sub ? `<div class="cm-log-sub">${e.sub}</div>` : ''}`;
  }).join('');
  el.scrollTop = el.scrollHeight;
}

// ── Routage par URL ──────────────────────────────────────────────────────────
// Deux "pages" dans cette SPA, distinguées uniquement par la présence de
// ?pid=<id> dans l'URL : absent → page d'accueil (menu Nouveau/Ouvrir projet) ;
// présent → page projet (charge ce projet précis). Aucune restauration
// automatique du "dernier projet actif" ne doit jamais se déclencher sans un
// pid explicite dans l'URL -- c'était la source du bug où "Ouvrir dans le
// navigateur" rouvrait le dernier projet au lieu de l'accueil.
function _currentPid() {
  const v = new URLSearchParams(location.search).get('pid');
  const n = v ? parseInt(v, 10) : NaN;
  return Number.isNaN(n) ? null : n;
}

// Met à jour l'URL affichée sans recharger la page (remplace l'entrée
// d'historique courante, ne crée pas de nouvelle entrée Precédent/Suivant).
function _setUrlPid(id) {
  const url = new URL(location.href);
  if (id) url.searchParams.set('pid', id);
  else url.searchParams.delete('pid');
  history.replaceState(null, '', url.pathname + url.search + url.hash);
}

async function _initApp() {
  showSpinner(t('auth.loading'));
  try {
    const pid = _currentPid();
    if (!pid) {
      // Page d'accueil : jamais de chargement automatique d'un projet.
      document.getElementById('empty-state').classList.remove('hidden');
      return;
    }

    let project = null;
    try {
      const res = await fetch(`/api/projects/${pid}`, { credentials: 'include' });
      if (res.ok) project = await res.json();
    } catch (_) {}

    if (!project) {
      // Projet supprimé / id invalide / serveur injoignable → on ne reste pas
      // bloqué sur un pid mort : on nettoie l'URL et on retombe sur l'accueil.
      _setUrlPid(null);
      document.getElementById('empty-state').classList.remove('hidden');
      return;
    }

    showSpinner(t('auth.loading-project'));
    _setCurrentProject(project);
    await _doRestoreFromServer();
  } catch (_) {
    document.getElementById('empty-state').classList.remove('hidden');
  } finally {
    hideSpinner();
  }
}

// ── Projet courant ───────────────────────────────────────────────────────────
function _setCurrentProject(project) {
  if (!project) return;
  _currentProjectId = project.id;
  const titleEl = document.getElementById('project-btn-title');
  if (titleEl) titleEl.textContent = project.name;
  document.title = 'PCI Analyser — ' + project.name;
}

// ── Helpers ───────────────────────────────────────────────────────────────────
function _apiErr(data, fallback) {
  const d = data.detail || data.error;
  if (!d) return fallback;
  if (typeof d === 'string') return d;
  // Pydantic validation error: array of {msg, loc, ...}
  if (Array.isArray(d)) return d.map(e => e.msg || JSON.stringify(e)).join(' · ').replace(/^Value error, /i, '');
  return fallback;
}

// ── Sauvegarde rapide depuis le menu projet ──────────────────────────────────
// Sauvegarde l'état actuel SUR PLACE (déjà persisté en continu côté serveur) —
// ne crée pas de nouveau projet, permet juste de (re)nommer le projet actif.
async function _quickSaveProject() {
  if (!_currentProjectId) { alert(t('auth.no-active')); return; }
  const titleEl     = document.getElementById('project-btn-title');
  const currentName = titleEl ? titleEl.textContent.trim() : '';
  const name = prompt(t('auth.save-prompt'), currentName);
  if (!name || !name.trim()) return;
  try {
    const res  = await fetch(`/api/projects/${_currentProjectId}`, {
      method: 'PATCH', headers: {'Content-Type':'application/json'},
      credentials: 'include',
      body: JSON.stringify({name: name.trim()}),
    });
    const data = await res.json();
    if (!res.ok) { alert(_apiErr(data, t('auth.save-err'))); return; }
    if (titleEl) titleEl.textContent = data.name;
    alert(t('auth.saved', {name: data.name}));
  } catch (_) {
    alert(t('auth.net-err-short'));
  }
}

// ── Restauration serveur ──────────────────────────────────────────────────────
async function _doRestoreFromServer() {
  if (!_currentProjectId) return;
  try {
    const res   = await pFetch('GET', 'project-state');
    if (!res || !res.ok) return;
    const state = await res.json();
    if (state && state.result && !state.result.error && state.result.sites && state.result.sites.length > 0) {
      await _applyServerStateToClient(false, state);
    }
  } catch (_) {}
}

async function _applyServerStateToClient(showOverlay = false, preloadedState = null) {
  if (!_currentProjectId) return;

  if (showOverlay) {
    const projName = document.getElementById('project-btn-title')?.textContent || 'projet';
    _loShow(`Chargement — ${projName}`);
  }

  // Capturer l'état UI sauvegardé AVANT que renderAnalysis() ne le réinitialise
  let _savedUiState = null;
  try { _savedUiState = JSON.parse(sessionStorage.getItem('pci-ui-state') || 'null'); } catch (_) {}

  if (typeof clearAppliedSolutions === 'function') clearAppliedSolutions();

  try {
    // ── 1. Chargement batch (1 requête au lieu de 4) ────────────────────────
    if (showOverlay) _loStep(t('auth.step-network'));
    let state = preloadedState;
    if (!state) {
      const stateRes = await pFetch('GET', 'project-state');
      if (!stateRes || !stateRes.ok) { if (showOverlay) _loHide(); return; }
      state = await stateRes.json();
    }

    // Données réseau principales
    const data = state.result;
    if (!data || data.error) { if (showOverlay) _loHide(); return; }

    const nCells = data.stats?.total_cells ?? (data.sites?.length ?? '?');
    if (showOverlay) _loDone(t('auth.net-done', {n: nCells}));

    renderAnalysis(data);

    if (data.conflicts && data.conflicts.length) {
      CONFLICTS         = data.conflicts;
      conflictsAnalyzed = true;
      const btn = document.getElementById('conflict-analyze-btn');
      if (btn) btn.textContent = t('prj.reanalyze-btn');
    }

    // ── 2. Conflits système ─────────────────────────────────────────────────
    const sysList = state.sys_conflicts || [];
    if (sysList.length) {
      if (showOverlay) _loStep(t('auth.step-syscf'));
      sysConflicts       = sysList;
      sysConflictsLoaded = true;
      const info = document.getElementById('sys-conflict-loaded-info');
      if (info) { info.textContent = t('auth.syscf-count', {n: sysConflicts.length}); info.style.color = 'var(--ok)'; }
      const sysBadge = document.getElementById('cf-sys-badge');
      if (sysBadge) sysBadge.textContent = sysConflicts.length;
      filterSysConflicts();
      if (showOverlay) _loDone(t('auth.syscf-done', {n: sysConflicts.length}));
    }

    // ── 3. Voisinage NR ─────────────────────────────────────────────────────
    if (state.has_neighbors) {
      if (showOverlay) _loStep(t('auth.step-nb'));
      neighborsLoaded  = true;
      _neighborsLoaded = true;
      _neighborsCount  = state.neighbors_count || 0;
      if (showOverlay) _loDone(t('auth.nb-done', {n: _neighborsCount}));
    }

    // ── 4. Fichiers & KPI TA ────────────────────────────────────────────────
    if (state.files) {
      updateFilesChip(state.files);
      if (showOverlay && (state.files.kpi_ta || state.files.kpi_ta_file)) {
        const kpiFiles = state.files.kpi_ta || (state.files.kpi_ta_file ? [state.files.kpi_ta_file] : []);
        if (kpiFiles.length) { _loStep(t('auth.step-kpi')); _loDone(t('auth.kpi-done')); }
      }
    }

    // ── 5. Sites manuels ────────────────────────────────────────────────────
    try {
      const nsRes = await pFetch('GET', 'new-site/list');
      if (nsRes && nsRes.ok) {
        const nsData = await nsRes.json();
        if (typeof _asNewLayers !== 'undefined') {
          _asNewLayers.forEach(entry => {
            (entry.layers || []).forEach(l => { try { l.remove(); } catch (_) {} });
          });
          _asNewLayers = [];
        }
        _asNewSites = (nsData.sites && nsData.sites.length) ? nsData.sites : [];
        _asNewSites.forEach(site => _asRenderNewSiteOnMap(site));
        if (typeof _nsRenderList === 'function') _nsRenderList();
        if (showOverlay && _asNewSites.length) {
          _loStep(t('auth.step-new-sites'));
          _loDone(t('auth.new-sites-done', {n: _asNewSites.length, s: _asNewSites.length > 1 ? 's' : ''}));
        }
      }
    } catch (_) {}

    // ── 6. Finalisation ─────────────────────────────────────────────────────
    if (showOverlay) _loStep(t('auth.step-finalize'));
    refreshSiteColors();
    buildConflictPanel();
    const cfBadge = document.getElementById('conflict-count-badge');
    if (cfBadge) cfBadge.textContent = CONFLICTS.length + sysConflicts.length;
    invalidateNbCfCache();
    _loadNbPciConflicts();
    if (typeof loadAppliedSolutions === 'function') await loadAppliedSolutions();
    if (typeof _restoreUiState === 'function') _restoreUiState(_savedUiState);

    if (showOverlay) {
      _loDone(t('auth.loaded'));
      await new Promise(r => setTimeout(r, 150));
      _loHide();
    }
  } catch (err) {
    if (showOverlay) _loHide();
  }
}

// ── Projets modal ─────────────────────────────────────────────────────────────
async function _openProjectsModal() {
  // Fermer le menu projet (toggleProjectMenu / _projectMenuOpen définis dans app-project-charger.js)
  if (typeof _projectMenuOpen !== 'undefined') _projectMenuOpen = false;
  const dropdown = document.getElementById('project-dropdown');
  if (dropdown) dropdown.style.display = 'none';

  const modal = document.getElementById('projects-modal');
  if (modal) modal.style.display = 'flex';
  const nameEl = document.getElementById('project-save-name');
  if (nameEl) {
    const titleEl = document.getElementById('project-btn-title');
    nameEl.value = titleEl ? titleEl.textContent.trim() : '';
  }
  await _refreshProjectsList();
}

function _closeProjectsModal() {
  const modal = document.getElementById('projects-modal');
  if (modal) modal.style.display = 'none';
}

async function _refreshProjectsList() {
  const listEl = document.getElementById('projects-list');
  if (!listEl) return;
  try {
    const res  = await fetch('/api/projects', { credentials: 'include' });
    const data = await res.json();
    if (!res.ok) { listEl.innerHTML = `<div class="proj-empty">${t('auth.proj-load-fail')}</div>`; return; }
    const projects = Array.isArray(data) ? data : [];
    if (!projects.length) {
      listEl.innerHTML = `<div class="proj-empty">${t('auth.proj-empty')}</div>`;
      return;
    }
    listEl.innerHTML = projects.map(p => `
      <div class="proj-row${p.id === _currentProjectId ? ' proj-row-active' : ''}" data-id="${p.id}">
        <div class="proj-row-info">
          <span class="proj-row-name">${_esc(p.name)}</span>
          <span class="proj-row-date">${_fmtDate(p.updated_at)}</span>
        </div>
        <div class="proj-row-actions">
          <button class="proj-btn-load" onclick="_loadProject(${p.id},'${escJsAttr(p.name)}')">${t('auth.proj-load-btn')}</button>
          <button class="proj-btn-del"  onclick="_deleteProject(${p.id})" title="Supprimer">&times;</button>
        </div>
      </div>
    `).join('');
  } catch (_) {
    listEl.innerHTML = `<div class="proj-empty">${t('auth.proj-net-err')}</div>`;
  }
}

// Sauvegarde l'état actuel SUR PLACE (déjà persisté en continu côté serveur) —
// ne crée pas de nouveau projet, renomme juste le projet actif si besoin.
async function _saveNewProject() {
  const nameEl = document.getElementById('project-save-name');
  const name   = (nameEl ? nameEl.value : '').trim();
  if (!name) { _projShowError(t('auth.proj-name-req')); return; }
  if (!_currentProjectId) { _projShowError(t('auth.no-active')); return; }

  const saveBtn = document.querySelector('.proj-save-btn');
  if (saveBtn) saveBtn.disabled = true;
  try {
    const res  = await fetch(`/api/projects/${_currentProjectId}`, {
      method: 'PATCH', headers: {'Content-Type':'application/json'},
      credentials: 'include',
      body: JSON.stringify({name}),
    });
    const data = await res.json();
    if (!res.ok) { _projShowError(_apiErr(data, 'Erreur.')); return; }
    const titleEl = document.getElementById('project-btn-title');
    if (titleEl) titleEl.textContent = data.name;
    _projShowError('');
    await _refreshProjectsList();
  } finally {
    if (saveBtn) saveBtn.disabled = false;
  }
}

async function _loadProject(projectId, name) {
  if (typeof SITES !== 'undefined' && SITES.length) {
    if (!(await _confirmReplaceData())) return;
  }
  if (typeof _resetProjectUiState === 'function') _resetProjectUiState();
  _currentProjectId = projectId;
  _setUrlPid(projectId); // redirection vers la page projet (URL persistante, F5-safe)
  const titleEl = document.getElementById('project-btn-title');
  if (titleEl) titleEl.textContent = name;
  document.title = 'PCI Analyser — ' + name;
  _closeProjectsModal();
  await _applyServerStateToClient(true);
}

// ── Confirmation remplacement de données (Sauvegarder / Procéder sans sauvegarder / Annuler) ──
let _rcResolve = null;

function _confirmReplaceData() {
  return new Promise(resolve => {
    _rcResolve = resolve;
    const modal = document.getElementById('replace-confirm-modal');
    if (modal) modal.style.display = 'flex';
  });
}

function _rcCancel() {
  const modal = document.getElementById('replace-confirm-modal');
  if (modal) modal.style.display = 'none';
  if (_rcResolve) { _rcResolve(false); _rcResolve = null; }
}

async function _rcProceed(shouldSave) {
  const modal = document.getElementById('replace-confirm-modal');
  if (modal) modal.style.display = 'none';
  if (shouldSave && _currentProjectId) {
    const titleEl = document.getElementById('project-btn-title');
    const name    = titleEl ? titleEl.textContent.trim() : '';
    try {
      await fetch(`/api/projects/${_currentProjectId}`, {
        method: 'PATCH', headers: {'Content-Type':'application/json'},
        credentials: 'include',
        body: JSON.stringify({ name }),
      });
    } catch (_) {}
  }
  if (_rcResolve) { _rcResolve(true); _rcResolve = null; }
}

async function _deleteProject(projectId) {
  if (!confirm(t('auth.confirm-delete'))) return;
  const res = await fetch(`/api/projects/${projectId}`, { method: 'DELETE', credentials: 'include' });
  if (!res.ok) { _projShowError(t('auth.delete-err')); return; }
  const row = document.querySelector(`#projects-list .proj-row[data-id="${projectId}"]`);
  if (row) row.remove();
  if (!document.querySelector('#projects-list .proj-row')) {
    document.getElementById('projects-list').innerHTML = `<div class="proj-empty">${t('auth.proj-empty')}</div>`;
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────────
function _projShowError(msg) {
  let el = document.getElementById('proj-save-err');
  if (!el) {
    el = document.createElement('div');
    el.id = 'proj-save-err';
    el.className = 'auth-err';
    el.style.padding = '0 14px 6px';
    const row = document.querySelector('.projects-save-row');
    if (row) row.parentNode.insertBefore(el, row);
  }
  el.textContent = msg;
}

function _esc(s) {
  return escHtml(s);
}
function _fmtDate(iso) {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    return d.toLocaleDateString('fr-FR', {day:'2-digit',month:'2-digit',year:'numeric'})
      + ' ' + d.toLocaleTimeString('fr-FR', {hour:'2-digit',minute:'2-digit'});
  } catch (_) { return String(iso).slice(0, 16).replace('T', ' '); }
}

// ── Lancement ─────────────────────────────────────────────────────────────────
_initApp();
