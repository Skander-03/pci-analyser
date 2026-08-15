// ═══ app-kpi-ta.js — KPI Timing Advance : upload, trend 24h, cônes ═══ v17

let _kpiTaData         = {};
let _taActiveSite      = null;
let _taActiveSectorId  = null;
let _taActiveCells     = [];
let _taConeLayer       = null;
let _taActiveConeState = null; // {cellName, statType} — toggle
let _taPoints          = [];   // [{name,h,v,min,min_d,max,max_d,x,y,color}]

const TA_COLORS     = ['#4e9af1','#f4a22d','#4ec94e','#e95f5f','#b57cf4','#2ccfcf','#f97aaf','#a0c858','#ff8c42','#7ec8e3'];
const TA_M_PER_UNIT = 500; // distance_m = TA * 500  (TA en km, /2 * 1000)

// ── Clés localStorage ───────────────────────────────────────────────────────
function _taLsKey(s) { return `pci-kpi-ta-${s}-${_currentProjectId}`; }

function _taSaveLocal() {
  if (!_currentProjectId) return;
  try { localStorage.setItem(_taLsKey('data'), JSON.stringify(_kpiTaData)); } catch (_) {}
  try { localStorage.setItem(_taLsKey('state'), JSON.stringify({ site: _taActiveSite, sector: _taActiveSectorId })); } catch (_) {}
}

function _taLoadLocal() {
  if (!_currentProjectId) return false;
  try { const r = localStorage.getItem(_taLsKey('data')); if (r) { _kpiTaData = JSON.parse(r); return true; } } catch (_) {}
  return false;
}

function _taClearLocal() {
  if (!_currentProjectId) return;
  try { localStorage.removeItem(_taLsKey('data')); } catch (_) {}
  try { localStorage.removeItem(_taLsKey('state')); } catch (_) {}
}

// ── Chargement ──────────────────────────────────────────────────────────────
async function loadKpiTa() {
  if (!_currentProjectId) return;
  const hadLocal = _taLoadLocal();
  if (hadLocal) _applyTaData();
  try {
    const r = await fetch(`/api/projects/${_currentProjectId}/kpi-ta-status`);
    if (!r.ok) return;
    const d = await r.json();
    if (d.loaded) { _kpiTaData = d.data; _taSaveLocal(); }
    else { _kpiTaData = {}; _taClearLocal(); }
    _applyTaData();
  } catch (_) { if (!hadLocal) _kpiTaData = {}; }
}

function _applyTaData() {
  if (typeof _cmRenderKpiTa === 'function') _cmRenderKpiTa();
  if (typeof activePopupSiteId !== 'undefined' && activePopupSiteId
      && typeof siteIndex !== 'undefined' && siteIndex[activePopupSiteId]
      && typeof showPopup === 'function') {
    showPopup(siteIndex[activePopupSiteId].site);
  }
  _tryRestoreTaPanel();
}

function _tryRestoreTaPanel() {
  if (!Object.keys(_kpiTaData).length || !_currentProjectId) return;
  try {
    const s = JSON.parse(localStorage.getItem(_taLsKey('state')) || 'null');
    if (!s?.site || !s?.sector || _taActiveSite) return;
    const entry = (typeof siteIndex !== 'undefined') ? siteIndex[s.site] : null;
    if (!entry) return;
    const sec = entry.site.sectors.find(x => String(x.id) === String(s.sector));
    if (!sec) return;
    if (sec.cells.some(c => _kpiTaData[c.name])) openTaChart(s.site, s.sector);
  } catch (_) {}
}

// ── Upload ──────────────────────────────────────────────────────────────────
function triggerKpiTaUpload() { document.getElementById('kpi-ta-file-input').click(); }
function onKpiTaFileSelected(input) { if (typeof _cmOnKpiTaSelect === 'function') _cmOnKpiTaSelect(input); }

// ── Ouvrir / fermer le panel TA ──────────────────────────────────────────────
function openTaChart(siteId, sectorId) {
  const entry = (typeof siteIndex !== 'undefined') ? siteIndex[siteId] : null;
  if (!entry) return;
  const sector = entry.site.sectors.find(s => String(s.id) === String(sectorId));
  if (!sector) return;
  const cells = sector.cells.filter(c => c != null && c.name != null).map(c => c.name).filter(n => _kpiTaData[n]);
  if (!cells.length) { setStatus(t('ta.no-data'), 'warn'); return; }

  _taActiveSite     = siteId;
  _taActiveSectorId = sectorId;
  _taActiveCells    = cells;
  _taActiveChk      = Object.fromEntries(cells.map(n => [n, true]));

  document.getElementById('ta-panel-title').textContent = t('ta.panel-title', {site: siteId, sector: sector.label});
  document.getElementById('cell-popup').classList.add('ta-expanded');
  _renderTaLegend(cells, siteId);
  requestAnimationFrame(() => _drawChart(cells));
  _taSaveLocal();
  if (typeof _saveUiState === 'function') _saveUiState();
}

function closeTaPanel() {
  document.getElementById('cell-popup').classList.remove('ta-expanded');
  _taActiveSite      = null;
  _taActiveSectorId  = null;
  _taActiveConeState = null;
  _clearTaCone();
  _hideTaTooltip();
  _taSaveLocal();
  if (typeof _saveUiState === 'function') _saveUiState();
}

// ── Checkboxes ───────────────────────────────────────────────────────────────
let _taActiveChk = {};
function _taCellToggle(name) {
  _taActiveChk[name] = !(_taActiveChk[name] !== false);
  requestAnimationFrame(() => _drawChart(Object.keys(_taActiveChk)));
}

// ── Légende ──────────────────────────────────────────────────────────────────
function _renderTaLegend(cells, siteId) {
  document.getElementById('ta-panel-legend').innerHTML = cells.map((name, i) => {
    const d   = _kpiTaData[name];
    const col = TA_COLORS[i % TA_COLORS.length];
    const chk = _taActiveChk[name] !== false;
    const ns  = escJsAttr(name);
    const si  = escJsAttr(siteId);
    // Utiliser les stats de la tendance (t_avg / t_min / t_max)
    const avg = (d?.t_avg ?? d?.avg ?? 0).toFixed(3);
    const min = (d?.t_min ?? d?.min ?? 0).toFixed(3);
    const max = (d?.t_max ?? d?.max ?? 0).toFixed(3);
    return `<div class="ta-legend-row">
      <input type="checkbox" class="ta-legend-chk" ${chk ? 'checked' : ''} onchange="_taCellToggle('${ns}')">
      <span class="ta-legend-dot" style="background:${col}"></span>
      <span class="ta-legend-name" title="${escHtml(name)}">${escHtml(name)}</span>
      <button class="ta-stat-btn" data-cell="${escHtml(name)}" data-stat="avg"
        title="${t('ta.tip-avg')}" onclick="_toggleTaCone('${si}','${ns}',${d?.t_avg ?? d?.avg},'avg')">${t('ta.btn-avg')}&nbsp;<b>${avg}</b></button>
      <button class="ta-stat-btn" data-cell="${escHtml(name)}" data-stat="min"
        title="${t('ta.tip-min')}" onclick="_toggleTaCone('${si}','${ns}',${d?.t_min ?? d?.min},'min')">${t('ta.btn-min')}&nbsp;<b>${min}</b></button>
      <button class="ta-stat-btn" data-cell="${escHtml(name)}" data-stat="max"
        title="${t('ta.tip-max')}" onclick="_toggleTaCone('${si}','${ns}',${d?.t_max ?? d?.max},'max')">${t('ta.btn-max')}&nbsp;<b>${max}</b></button>
    </div>`;
  }).join('');
  _applyActiveConeBtn();
}

// ── Cône toggle ──────────────────────────────────────────────────────────────
function _clearTaCone() {
  if (_taConeLayer) { try { _taConeLayer.remove(); } catch (_) {} _taConeLayer = null; }
}

function _applyActiveConeBtn() {
  document.querySelectorAll('#ta-panel-legend .ta-stat-btn').forEach(btn => {
    const a = _taActiveConeState && btn.dataset.cell === _taActiveConeState.cellName && btn.dataset.stat === _taActiveConeState.statType;
    btn.classList.toggle('ta-stat-btn--active', !!a);
  });
}

function _toggleTaCone(siteId, cellName, taValue, statType) {
  const same = _taActiveConeState && _taActiveConeState.cellName === cellName && _taActiveConeState.statType === statType;
  _clearTaCone();
  if (same) { _taActiveConeState = null; _applyActiveConeBtn(); return; }
  _taActiveConeState = { cellName, statType };
  _applyActiveConeBtn();
  const entry = (typeof siteIndex !== 'undefined') ? siteIndex[siteId] : null;
  if (!entry || !map) return;
  const site    = entry.site;
  const sector  = site.sectors.find(s => s.cells.some(c => c != null && c.name === cellName));
  const radiusM = Math.round(taValue * TA_M_PER_UNIT);
  if (sector?.azimuth != null) {
    const poly = _sectorConePoly(site.lat, site.lon, sector.azimuth, radiusM, 65);
    _taConeLayer = L.polygon(poly, { color:'#9b59b6', weight:2, fillColor:'#9b59b6', fillOpacity:0.22, dashArray:'5 3' }).addTo(map);
  } else {
    _taConeLayer = L.circle([site.lat, site.lon], { radius:radiusM, color:'#9b59b6', weight:2, fillColor:'#9b59b6', fillOpacity:0.18, dashArray:'5 3' }).addTo(map);
  }
  _taConeLayer.bindTooltip(`${escHtml(cellName)}<br>TA ${Number(taValue).toFixed(3)} → ~${(taValue / 2).toFixed(3)} km`, { direction:'top', sticky:true });
}

function _sectorConePoly(lat, lon, azimuth, radiusM, beamDeg) {
  const R = 6371000, half = beamDeg / 2;
  const pts = [[lat, lon]];
  for (let deg = azimuth - half; deg <= azimuth + half; deg += 4) {
    const rad = (deg * Math.PI) / 180;
    pts.push([lat + (radiusM / R) * Math.cos(rad) * (180 / Math.PI),
              lon + (radiusM / R) * Math.sin(rad) / Math.cos(lat * Math.PI / 180) * (180 / Math.PI)]);
  }
  pts.push([lat, lon]);
  return pts;
}

// ── Hover tooltip ────────────────────────────────────────────────────────────
function _hideTaTooltip() { const t = document.getElementById('ta-hover-tip'); if (t) t.style.display = 'none'; }

function _initTaHover(canvas) {
  let tip = document.getElementById('ta-hover-tip');
  if (!tip) {
    tip = document.createElement('div');
    tip.id = 'ta-hover-tip';
    tip.style.cssText = 'position:fixed;display:none;z-index:99999;pointer-events:none;background:var(--surface);border:1px solid var(--bd-def);border-radius:5px;padding:5px 9px;font-size:10px;font-family:monospace;color:var(--t-pri);box-shadow:0 2px 10px rgba(0,0,0,.4);line-height:1.7;max-width:260px;';
    document.body.appendChild(tip);
  }
  canvas.addEventListener('mousemove', e => {
    if (!_taPoints.length) return;
    const rect = canvas.getBoundingClientRect();
    const scaleX = rect.width  / (canvas.width  / (window.devicePixelRatio || 1));
    const scaleY = rect.height / (canvas.height / (window.devicePixelRatio || 1));
    const mx = (e.clientX - rect.left) / scaleX;
    const my = (e.clientY - rect.top)  / scaleY;
    const hits = _taPoints.map(p => ({ ...p, dist: Math.hypot(mx - p.x, my - p.y) }))
      .filter(p => p.dist < 20).sort((a, b) => a.dist - b.dist).slice(0, 3);
    if (hits.length) {
      tip.innerHTML = hits.map(p => `
        <div><span style="color:${p.color}">●</span>&nbsp;<b>${String(p.h).padStart(2,'0')}:00</b>&nbsp;→&nbsp;avg:&nbsp;<b>${p.v.toFixed(3)}</b>&nbsp;<span style="color:var(--t-muted)">${escHtml(p.name)}</span></div>
        <div style="padding-left:14px;font-size:9px;">min:&nbsp;<span style="color:#4ec94e">${p.min.toFixed(3)}</span>&nbsp;<span style="color:var(--t-muted)">(${p.min_d})</span></div>
        <div style="padding-left:14px;font-size:9px;">max:&nbsp;<span style="color:#e95f5f">${p.max.toFixed(3)}</span>&nbsp;<span style="color:var(--t-muted)">(${p.max_d})</span></div>`).join('');
      tip.style.display = 'block';
      const tx = e.clientX + 14;
      tip.style.left = (tx + 270 > window.innerWidth ? e.clientX - 274 : tx) + 'px';
      tip.style.top  = (e.clientY - 10) + 'px';
    } else { tip.style.display = 'none'; }
  });
  canvas.addEventListener('mouseleave', () => { tip.style.display = 'none'; });
}

// ── Chart ────────────────────────────────────────────────────────────────────
function _drawChart(allCells) {
  const canvas = document.getElementById('ta-chart-canvas');
  if (!canvas) return;
  const all = allCells.filter(n => _kpiTaData[n]?.trend?.length);
  if (!all.length) return;

  const isDark = document.documentElement.dataset.theme !== 'light';
  const cGrid  = isDark ? '#252b42' : '#e8edf5';
  const cText  = isDark ? '#7888a8' : '#556';
  const cAxis  = isDark ? '#404870' : '#bbc';
  const cBg    = isDark ? '#111520' : '#f7f9fc';
  const cDate  = isDark ? '#4a5580' : '#99a';

  const wrap = canvas.parentElement;
  if (!wrap) return;
  canvas.style.width = '0'; canvas.style.height = '0';
  const W = Math.max(wrap.clientWidth, 100);
  const H = Math.max(wrap.clientHeight, 120);
  canvas.style.width = ''; canvas.style.height = '';

  const dpr = window.devicePixelRatio || 1;
  canvas.width  = W * dpr; canvas.height = H * dpr;
  canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  ctx.fillStyle = cBg; ctx.fillRect(0, 0, W, H);

  const PAD = { top: 14, right: 20, bottom: 52, left: 50 };
  const cW = W - PAD.left - PAD.right;
  const cH = H - PAD.top  - PAD.bottom;
  if (cW < 20 || cH < 20) return;

  // Bornes Y sur toutes les moyennes horaires
  let yMin = Infinity, yMax = -Infinity;
  all.forEach(n => _kpiTaData[n].trend.forEach(t => { yMin = Math.min(yMin, t.avg); yMax = Math.max(yMax, t.avg); }));
  if (!isFinite(yMin)) return;
  const yPad = (yMax - yMin) * 0.12 || 0.3;
  yMin = Math.max(0, yMin - yPad); yMax += yPad;

  // Heures présentes (union de toutes les cellules)
  const hours = [...new Set(all.flatMap(n => _kpiTaData[n].trend.map(t => t.h)))].sort((a, b) => a - b);
  if (hours.length < 2) return;
  const h0 = hours[0], h1 = hours[hours.length - 1];

  const xOf = h => PAD.left + ((h - h0) / (h1 - h0)) * cW;
  const yOf = v => PAD.top  + cH - ((v - yMin) / (yMax - yMin)) * cH;

  // Grille Y
  for (let i = 0; i <= 5; i++) {
    const v = yMin + (yMax - yMin) * (i / 5), y = yOf(v);
    ctx.strokeStyle = cGrid; ctx.lineWidth = 0.5;
    ctx.beginPath(); ctx.moveTo(PAD.left, y); ctx.lineTo(PAD.left + cW, y); ctx.stroke();
    ctx.fillStyle = cText; ctx.font = '10px monospace';
    ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    ctx.fillText(v.toFixed(2), PAD.left - 5, y);
  }

  // Grille X + heures
  const step = hours.length > 12 ? 3 : 1;
  hours.forEach((h, idx) => {
    const x = xOf(h);
    ctx.strokeStyle = cGrid; ctx.lineWidth = 0.5;
    ctx.beginPath(); ctx.moveTo(x, PAD.top); ctx.lineTo(x, PAD.top + cH); ctx.stroke();
    if (idx % step === 0) {
      ctx.fillStyle = cText; ctx.font = '10px monospace';
      ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      ctx.fillText(`${String(h).padStart(2, '0')}:00`, x, PAD.top + cH + 5);
    }
  });

  // Label "Tendance 24h" centré
  ctx.fillStyle = cDate; ctx.font = 'bold 9px monospace';
  ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  ctx.fillText(t('ta.trend-label'), PAD.left + cW / 2, PAD.top + cH + 24);

  // Axes
  ctx.strokeStyle = cAxis; ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(PAD.left, PAD.top); ctx.lineTo(PAD.left, PAD.top + cH);
  ctx.lineTo(PAD.left + cW, PAD.top + cH);
  ctx.stroke();

  // Lignes + points (stocker pour hover)
  _taPoints = [];
  all.forEach((name, i) => {
    const trend  = _kpiTaData[name].trend;
    const col    = TA_COLORS[i % TA_COLORS.length];
    const active = _taActiveChk[name] !== false;
    if (!trend.length) return;

    ctx.strokeStyle = active ? col : (isDark ? '#2a3050' : '#dde');
    ctx.lineWidth   = active ? 2 : 1;
    ctx.globalAlpha = active ? 1 : 0.25;
    ctx.lineJoin    = 'round'; ctx.lineCap = 'round';
    ctx.beginPath();
    trend.forEach((t, idx) => {
      const x = xOf(t.h), y = yOf(t.avg);
      idx === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      if (active) _taPoints.push({ name, h: t.h, v: t.avg, min: t.min, min_d: t.min_d, max: t.max, max_d: t.max_d, x, y, color: col });
    });
    ctx.stroke();

    if (active) {
      trend.forEach(t => {
        ctx.fillStyle = col;
        ctx.beginPath(); ctx.arc(xOf(t.h), yOf(t.avg), 3.5, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = cBg;
        ctx.beginPath(); ctx.arc(xOf(t.h), yOf(t.avg), 1.5, 0, Math.PI * 2); ctx.fill();
      });
    }
    ctx.globalAlpha = 1;
  });

  if (!canvas._taHoverInit) { _initTaHover(canvas); canvas._taHoverInit = true; }
}
