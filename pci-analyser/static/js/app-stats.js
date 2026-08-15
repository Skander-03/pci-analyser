// ═══ app-stats.js — Dashboard statistiques ═══

let _statsChartFilter = 'all';  // 'all' | 'lte' | 'nr'
let _statsPciLte      = [];     // count par PCI 0-1007 (LTE)
let _statsPciNr       = [];     // count par PCI 0-1007 (NR)

// ── Ouverture / fermeture ─────────────────────────────────────────────────────

function openStatsModal() {
  if (!SITES.length) {
    setStatus(t('stats.no-data'), 'error');
    return;
  }
  _statsChartFilter = 'all';
  document.getElementById('stats-modal').classList.add('open');
  document.querySelectorAll('.st-tab').forEach(b =>
    b.classList.toggle('active', b.dataset.tab === 'all')
  );
  _computePciDistribution();
  _renderKpiCards();
  _renderChartArea();
}

function closeStatsModal() {
  document.getElementById('stats-modal').classList.remove('open');
}

function invalidateStatsCache() {
  _statsPciLte = [];
  _statsPciNr  = [];
}

// ── Filtre (tabs) ─────────────────────────────────────────────────────────────

function _switchStatsTab(tab) {
  _statsChartFilter = tab;
  document.querySelectorAll('.st-tab').forEach(b =>
    b.classList.toggle('active', b.dataset.tab === tab)
  );
  _drawPciChart();
}

// ── Calcul KPIs ───────────────────────────────────────────────────────────────

function _computeKpis() {
  const total = SITES.length;
  let cellsLte = 0, cellsNr = 0, sitesWithNr = 0;
  SITES.forEach(site => {
    let hasNr = false;
    site.sectors.forEach(sec => {
      if (sec.generation === 'NR') { cellsNr++; hasNr = true; }
      else                          { cellsLte++; }
    });
    if (hasNr) sitesWithNr++;
  });
  return {
    total,
    cellsLte,
    cellsNr,
    sitesWithNr,
    pctNr: total ? Math.round(sitesWithNr / total * 100) : 0,
  };
}

// ── Calcul distribution PCI ───────────────────────────────────────────────────

function _computePciDistribution() {
  _statsPciLte = new Array(1008).fill(0);
  _statsPciNr  = new Array(1008).fill(0);
  SITES.forEach(site => {
    site.sectors.forEach(sec => {
      // Compte par secteur : on prend le PCI de la première cellule
      const pci = sec.cells?.find(c => c.pci != null)?.pci;
      if (pci == null || pci < 0 || pci > 1007) return;
      if (sec.generation === 'NR') _statsPciNr[pci]++;
      else                          _statsPciLte[pci]++;
    });
  });
}

// ── KPI Cards ────────────────────────────────────────────────────────────────

function _renderKpiCards() {
  const k   = _computeKpis();
  const bar = document.getElementById('st-kpi-bar');
  if (!bar) return;
  bar.innerHTML = `
    <div class="st-kpi">
      <div class="st-kpi-val">${k.total.toLocaleString()}</div>
      <div class="st-kpi-lbl">${typeof t === 'function' ? t('stats.total-sites') : 'Sites total'}</div>
    </div>
    <div class="st-kpi st-kpi-sep">
      <div class="st-kpi-val st-kpi-c-lte">${k.cellsLte.toLocaleString()}</div>
      <div class="st-kpi-lbl">${typeof t === 'function' ? t('stats.sectors-4g') : 'Secteurs 4G'}</div>
    </div>
    <div class="st-kpi st-kpi-sep">
      <div class="st-kpi-val st-kpi-c-nr">${k.cellsNr.toLocaleString()}</div>
      <div class="st-kpi-lbl">${typeof t === 'function' ? t('stats.sectors-5g') : 'Secteurs 5G'}</div>
    </div>
    <div class="st-kpi st-kpi-sep">
      <div class="st-kpi-val st-kpi-c-nr">${k.pctNr}%</div>
      <div class="st-kpi-lbl">${typeof t === 'function' ? t('stats.sites-5g') : 'Sites avec 5G'}</div>
      <div class="st-kpi-sub">${k.sitesWithNr.toLocaleString()} / ${k.total.toLocaleString()}</div>
    </div>`;
}

// ── Zone graphique ────────────────────────────────────────────────────────────

function _renderChartArea() {
  const el = document.getElementById('st-content');
  if (!el) return;
  el.innerHTML = `
    <div id="st-chart-wrap">
      <div id="st-chart-hdr">
        <span id="st-chart-title">${typeof t === 'function' ? t('stats.chart-title') : 'Distribution des PCI'}</span>
        <div id="st-chart-legend">
          <span class="st-leg"><span class="st-leg-dot" style="background:rgba(52,152,219,.88)"></span>4G LTE</span>
          <span class="st-leg"><span class="st-leg-dot" style="background:rgba(142,68,173,.88)"></span>5G NR</span>
        </div>
      </div>
      <div id="st-canvas-wrap">
        <canvas id="stats-pci-canvas"></canvas>
        <div id="stats-pci-tip" style="display:none"></div>
      </div>
      <div id="st-x-hint">PCI</div>
    </div>`;

  const canvas = document.getElementById('stats-pci-canvas');
  if (canvas) {
    canvas.addEventListener('mousemove', _onChartHover);
    canvas.addEventListener('mouseleave', () => {
      const tip = document.getElementById('stats-pci-tip');
      if (tip) tip.style.display = 'none';
    });
  }
  setTimeout(_drawPciChart, 40);
}

// ── Dessin Canvas ─────────────────────────────────────────────────────────────

function _drawPciChart() {
  const canvas = document.getElementById('stats-pci-canvas');
  if (!canvas) return;

  const DPR = window.devicePixelRatio || 1;
  const wrap = document.getElementById('st-canvas-wrap');
  const W    = (wrap ? wrap.clientWidth : 800) - 2;
  const H    = 270;

  canvas.style.width  = W + 'px';
  canvas.style.height = H + 'px';
  canvas.width  = Math.round(W * DPR);
  canvas.height = Math.round(H * DPR);

  const ctx = canvas.getContext('2d');
  ctx.scale(DPR, DPR);

  const ML = 48, MR = 14, MT = 18, MB = 28;
  const cW = W - ML - MR;
  const cH = H - MT - MB;

  const showLte = _statsChartFilter !== 'nr';
  const showNr  = _statsChartFilter !== 'lte';

  let maxY = 0;
  if (showLte) _statsPciLte.forEach(v => { if (v > maxY) maxY = v; });
  if (showNr)  _statsPciNr.forEach(v => { if (v > maxY) maxY = v; });
  if (!maxY) maxY = 1;

  const PCI_MAX  = 1007;
  const xOf      = pci => ML + (pci / PCI_MAX) * cW;
  const yOf      = cnt => MT + cH - (cnt / maxY) * cH;
  const pxPerPci = cW / PCI_MAX;

  // Theme detection
  const isDark = document.documentElement.getAttribute('data-theme') === 'dark'
    || (!document.documentElement.getAttribute('data-theme')
        && window.matchMedia?.('(prefers-color-scheme: dark)').matches);
  const gridCol  = isDark ? 'rgba(255,255,255,.06)' : 'rgba(0,0,0,.06)';
  const axisCol  = isDark ? 'rgba(255,255,255,.22)' : 'rgba(0,0,0,.22)';
  const labelCol = isDark ? 'rgba(255,255,255,.4)'  : 'rgba(0,0,0,.4)';

  ctx.clearRect(0, 0, W, H);

  // Grid + Y labels
  ctx.font      = '10px system-ui,sans-serif';
  ctx.textAlign = 'right';
  const ySteps  = 4;
  for (let i = 0; i <= ySteps; i++) {
    const val = Math.round(maxY * i / ySteps);
    const y   = yOf(val);
    ctx.fillStyle  = labelCol;
    ctx.fillText(val, ML - 7, y + 3.5);
    ctx.strokeStyle = i === 0 ? axisCol : gridCol;
    ctx.lineWidth   = i === 0 ? 1 : 0.5;
    ctx.beginPath(); ctx.moveTo(ML, y); ctx.lineTo(ML + cW, y); ctx.stroke();
  }

  // X axis
  ctx.strokeStyle = axisCol; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(ML, MT + cH); ctx.lineTo(ML + cW, MT + cH); ctx.stroke();

  // LTE 4G/5G separator at 504
  ctx.save();
  ctx.strokeStyle = isDark ? 'rgba(220,80,80,.22)' : 'rgba(180,50,50,.18)';
  ctx.setLineDash([5, 4]); ctx.lineWidth = 1;
  const sx = xOf(504);
  ctx.beginPath(); ctx.moveTo(sx, MT - 4); ctx.lineTo(sx, MT + cH); ctx.stroke();
  ctx.restore();

  const dotR = Math.max(2.5, Math.min(5, pxPerPci * 2));

  // LTE dots (bleu)
  if (showLte) {
    ctx.fillStyle = 'rgba(52,152,219,.88)';
    for (let pci = 0; pci <= 1007; pci++) {
      if (!_statsPciLte[pci]) continue;
      ctx.beginPath();
      ctx.arc(xOf(pci) + pxPerPci / 2, yOf(_statsPciLte[pci]), dotR, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // NR dots (violet)
  if (showNr) {
    ctx.fillStyle = 'rgba(142,68,173,.88)';
    for (let pci = 0; pci <= 1007; pci++) {
      if (!_statsPciNr[pci]) continue;
      ctx.beginPath();
      ctx.arc(xOf(pci) + pxPerPci / 2, yOf(_statsPciNr[pci]), dotR, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // X labels
  ctx.fillStyle = labelCol; ctx.textAlign = 'center';
  [0, 100, 200, 300, 400, 503, 600, 700, 800, 900, 1007].forEach(pci => {
    const x = xOf(pci);
    ctx.fillText(pci, x, MT + cH + 18);
    ctx.strokeStyle = axisCol; ctx.lineWidth = 0.5;
    ctx.beginPath(); ctx.moveTo(x, MT + cH); ctx.lineTo(x, MT + cH + 4); ctx.stroke();
  });

  // Zone labels
  ctx.font = '10px system-ui,sans-serif';
  if (showLte) {
    ctx.fillStyle = 'rgba(52,152,219,.38)';
    ctx.textAlign = 'center';
    ctx.fillText(typeof t === 'function' ? t('stats.zone-lte') : '◀ 4G LTE', xOf(250), MT + 12);
  }
  if (showNr) {
    ctx.fillStyle = 'rgba(142,68,173,.38)';
    ctx.textAlign = 'center';
    ctx.fillText(typeof t === 'function' ? t('stats.zone-nr') : '5G NR ▶', xOf(756), MT + 12);
  }
}

// ── Tooltip hover ─────────────────────────────────────────────────────────────

function _onChartHover(e) {
  const canvas = document.getElementById('stats-pci-canvas');
  const tip    = document.getElementById('stats-pci-tip');
  if (!canvas || !tip) return;

  const rect = canvas.getBoundingClientRect();
  const x    = e.clientX - rect.left;
  const ML   = 48, MR = 14;
  const cW   = rect.width - ML - MR;

  if (x < ML || x > rect.width - MR) { tip.style.display = 'none'; return; }

  const pci    = Math.min(1007, Math.max(0, Math.round(((x - ML) / cW) * 1007)));
  const cntLte = _statsPciLte[pci] || 0;
  const cntNr  = _statsPciNr[pci]  || 0;
  if (!cntLte && !cntNr) { tip.style.display = 'none'; return; }

  const lines = [`<b>PCI ${pci}</b>`];
  if (cntLte) lines.push(`<span style="color:#3498db">4G : ${cntLte}</span>`);
  if (cntNr)  lines.push(`<span style="color:#9b59b6">5G : ${cntNr}</span>`);
  tip.innerHTML    = lines.join('<br>');
  tip.style.display = 'block';
  const tx = Math.min(x + 12, rect.width - 110);
  tip.style.left   = tx + 'px';
  tip.style.top    = (e.clientY - rect.top - 60) + 'px';
}
