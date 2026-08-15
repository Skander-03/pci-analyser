// ═══ app-security.js — jeton d'acces local, echappement HTML, anti-injection ═══
// Charge en tout premier (avant tout autre script applicatif) : capture le
// jeton transmis par app_desktop.py dans l'URL au lancement, l'attache a tous
// les appels reseau vers l'API locale, et fournit les helpers d'echappement
// HTML utilises partout ailleurs pour eviter les XSS stockees (noms de
// cellules/sites issus de fichiers uploades, notes libres, noms de fichiers).

(function () {
  'use strict';

  // ── Jeton d'acces local ──────────────────────────────────────────────────
  var params   = new URLSearchParams(location.search);
  var urlToken = params.get('t');
  var urlPid   = params.get('pid');
  if (urlToken) {
    try { sessionStorage.setItem('pci-local-token', urlToken); } catch (_) {}
  }
  // Nettoie le jeton (sensible) et le nonce _= (anti-cache du lanceur
  // desktop) de l'URL -- jamais persistes dans l'historique. `pid`, lui, est
  // CONSERVE : c'est le marqueur qui distingue la "page projet" de la "page
  // d'accueil" pour _initApp() (voir app-auth.js), et il doit survivre a un
  // F5 pour rouvrir le meme projet plutot que de deviner via une heuristique.
  if (urlToken || params.get('_')) {
    var qs = urlPid ? ('?pid=' + encodeURIComponent(urlPid)) : '';
    history.replaceState(null, '', location.pathname + qs + location.hash);
  }

  function _localToken() {
    try { return sessionStorage.getItem('pci-local-token') || ''; } catch (_) { return ''; }
  }
  window.PCI_LOCAL_TOKEN = _localToken;

  var _origFetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    init = init || {};
    var headers = new Headers(init.headers || (input instanceof Request ? input.headers : undefined));
    headers.set('X-Local-Token', _localToken());
    init.headers = headers;
    return _origFetch(input, init);
  };

  var _origXhrOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function () {
    this.__pciTokenPending = true;
    return _origXhrOpen.apply(this, arguments);
  };
  var _origXhrSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function () {
    if (this.__pciTokenPending) {
      try { this.setRequestHeader('X-Local-Token', _localToken()); } catch (_) {}
    }
    return _origXhrSend.apply(this, arguments);
  };

  // Si la page est ouverte sans jeton (acces direct, hors du lanceur), tous
  // les appels API repondront 401 -- message clair plutot qu'un etat confus.
  if (!urlToken && !_localToken()) {
    document.addEventListener('DOMContentLoaded', function () {
      var bar = document.createElement('div');
      bar.textContent = 'Acces direct non autorise — relancez PCI Analyser puis cliquez sur "Ouvrir dans le navigateur".';
      bar.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:99999;background:#c0392b;color:#fff;' +
        'font:600 13px/1.4 "Segoe UI",sans-serif;text-align:center;padding:10px;';
      document.body.appendChild(bar);
    });
  }

  // ── Echappement HTML ─────────────────────────────────────────────────────
  // escHtml : pour texte / attributs delimites par des guillemets doubles
  // (title="...", value="...", contenu de balise). Echappe aussi l'apostrophe
  // (contrairement aux anciens helpers _esc/_htmlEsc du code) pour rester
  // correct meme dans un attribut delimite par des guillemets simples.
  function escHtml(v) {
    if (v === null || v === undefined) return '';
    return String(v)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // escJsAttr : pour une valeur interpolee a l'interieur d'une chaine JS
  // delimitee par des apostrophes, elle-meme a l'interieur d'un attribut HTML
  // delimite par des guillemets doubles -- le motif `onclick="fn('${x}')"`
  // omnipresent dans ce code. Un simple escHtml() ne suffit PAS ici : le
  // navigateur decode les entites HTML de l'attribut AVANT que le JS ne soit
  // evalue au clic, donc &#39; redevient ' et casse quand meme la chaine JS.
  // On echappe donc d'abord pour le contexte JS (\ et '), puis pour
  // l'attribut HTML englobant.
  function escJsAttr(v) {
    if (v === null || v === undefined) return '';
    var jsSafe = String(v)
      .replace(/\\/g, '\\\\')
      .replace(/'/g, "\\'")
      .replace(/\r?\n/g, '\\n');
    return escHtml(jsSafe);
  }

  // ── Anti-injection de formule Excel/CSV (exports) ───────────────────────
  // Un champ texte (nom de site/cellule, note libre) commencant par
  // = + - @ devient une formule executee par Excel a la reouverture du
  // fichier exporte. On neutralise en prefixant d'une apostrophe, comme
  // recommande par l'OWASP pour la "CSV Injection".
  function csvSafe(v) {
    if (v === null || v === undefined || typeof v !== 'string') return v;
    return /^[=+\-@\t\r]/.test(v) ? "'" + v : v;
  }
  function safeRow(arr) {
    return arr.map(csvSafe);
  }

  window.escHtml   = escHtml;
  window.escJsAttr = escJsAttr;
  window.csvSafe   = csvSafe;
  window.safeRow   = safeRow;
})();
