'use strict';
var app = document.getElementById('app');
var COLORS = ['#8b6cff', '#ff5c7a', '#1fb6a6', '#f29f05', '#3d8bfd'];
var ADULT = /(xxx|adult|porn|18\s*\+|\+\s*18|erotic)/i;
var KIDS = /(kid|enfant|jeunesse|famil|anim|cartoon|dessin)/i;

function load(k, d) { try { var v = JSON.parse(localStorage.getItem(k)); return v === null ? d : v; } catch (e) { return d; } }
function save(k, v) { if (k.indexOf('data_') === 0) dataCache = null; try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { toast('Sauvegarde impossible : mémoire pleine'); } }

var account = load('account', null);
var profiles = load('profiles', []);
var profile = null;
var cat = null;            // catalogue en mémoire
var history_ = [];         // pile d'écrans pour le bouton Retour
var current = null;

function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function toast(m) { var t = document.getElementById('toast'); t.textContent = m; t.style.display = 'block'; clearTimeout(toast.t); toast.t = setTimeout(function () { t.style.display = 'none'; }, 3000); }

/* ---------- Réseau et API Xtream ---------- */
var pending = {}, reqId = 0;
window.onFetch = function (id, ok, b64) {
  var p = pending[id]; if (!p) return; delete pending[id];
  var bin = atob(b64), bytes = new Uint8Array(bin.length);
  for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  var text = new TextDecoder('utf-8').decode(bytes);
  if (!ok) return p.reject(new Error(text));
  try { p.resolve(JSON.parse(text)); } catch (e) { p.reject(new Error('Réponse du serveur illisible')); }
};
function getJSON(url) {
  if (window.Native) return new Promise(function (resolve, reject) { var id = ++reqId; pending[id] = { resolve: resolve, reject: reject }; Native.fetch(id, url); });
  return fetch(url).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
}
function api(acc, action, extra) {
  return getJSON(acc.server + '/player_api.php?username=' + encodeURIComponent(acc.user) + '&password=' + encodeURIComponent(acc.pass) + (action ? '&action=' + action : '') + (extra || ''));
}
function streamUrl(type, id, ext) {
  return account.server + '/' + type + '/' + encodeURIComponent(account.user) + '/' + encodeURIComponent(account.pass) + '/' + id + '.' + ext;
}

/* ---------- Écrans et navigation ---------- */
function show(fn, replace) {
  if (current && !replace) history_.push({ fn: current, focus: focusKey() });
  current = fn; window.scrollTo(0, 0); fn();
  app.classList.remove('enter'); void app.offsetWidth; app.classList.add('enter');
}
function reset(fn) { history_ = []; current = null; show(fn); }
function focusKey() { var a = document.activeElement; return a && a.getAttribute ? a.getAttribute('data-k') : null; }
function focusFirst(sel, key) {
  var el = null;
  if (key) el = Array.prototype.filter.call(document.querySelectorAll('[data-k]'), function (e) { return e.getAttribute('data-k') === key; })[0];
  el = el || document.querySelector(sel || '#heroplay') || document.querySelector('.card') || document.querySelector('.f');
  if (el) { el.focus(); reveal(el); }
}
window.appBack = function () {
  var a = document.activeElement;
  if (current === homeScreen && a && a.closest && a.closest('main')) {
    window.scrollTo(0, 0);
    var tab = document.querySelector('nav .tab.on'); if (tab) tab.focus();
    return true;
  }
  var h = history_.pop();
  if (!h) return false;
  current = h.fn; window.scrollTo(0, 0); wantKey = h.focus; current(); if (h.focus) focusFirst(null, h.focus); wantKey = null;
  return true;
};
function reveal(el) {
  var track = el.closest('.track');
  if (track) track.style.scrollBehavior = fast ? 'auto' : 'smooth';
  if (track) track.scrollLeft = el.offsetLeft - track.offsetLeft - 48 - (el.offsetParent === track ? -track.offsetLeft : 0);
  var box = el.closest('.grid,.cats,.prog');
  if (box) { el.scrollIntoView({ block: 'nearest' }); window.scrollTo(0, 0); return; }
  if (el.closest('nav')) return;
  var r = el.getBoundingClientRect();
  if (el.closest('.hero')) window.scrollTo({ top: 0, behavior: 'smooth' });
  else if (r.top < 120 || r.bottom > innerHeight - 40) window.scrollBy({ top: r.top - 280, behavior: fast ? 'auto' : 'smooth' });
}
// Navigation à la télécommande : on va vers l'élément le plus proche dans la direction demandée
document.addEventListener('keydown', function (e) {
  var dirs = { 37: [-1, 0], 38: [0, -1], 39: [1, 0], 40: [0, 1] };
  var a = document.activeElement;
  if (e.keyCode === 27 || (e.keyCode === 8 && !(a && a.tagName === 'INPUT'))) { e.preventDefault(); window.appBack(); return; }
  if (e.keyCode === 13 && a && a.tagName !== 'INPUT' && a.click) { e.preventDefault(); a.click(); return; }
  var d = dirs[e.keyCode]; if (!d) return;
  // touche maintenue : un déplacement toutes les 90 ms au plus, sans défilement animé
  fast = e.repeat;
  if (e.repeat && e.timeStamp - lastMove < 90) { e.preventDefault(); return; }
  lastMove = e.timeStamp;
  if (a && a.tagName === 'INPUT' && d[0]) return;
  e.preventDefault();
  if (!a || !a.classList.contains('f')) { focusFirst(); return; }
  if (d[1] && moveRow(a, d[1])) return;
  if (a.classList.contains('cat') && moveCat(a, d)) return;
  if (a.parentNode.classList.contains('prog') && moveProg(a, d)) return;
  if (a.parentNode.classList.contains('grid') && moveGrid(a, d)) return;
  var track = a.closest('.track');
  if (d[0] && track) {
    var sib = d[0] > 0 ? a.nextElementSibling : a.previousElementSibling;
    if (sib) { sib.focus(); reveal(sib); }
    return;
  }
  var all = Array.prototype.slice.call(document.querySelectorAll('.f'));
  var r = a.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2, best = null, score = 1e9;
  all.forEach(function (el) {
    if (el === a || (track && el.closest('.track') === track)) return;
    var q = el.getBoundingClientRect(), dx = q.left + q.width / 2 - cx, dy = q.top + q.height / 2 - cy;
    var main = d[0] ? dx * d[0] : dy * d[1], cross = Math.abs(d[0] ? dy : dx);
    if (main <= 4) return;
    var s = main + cross * (d[0] ? 4 : 0.35);
    // entre deux rangées, la rangée la plus proche prime
    if (d[1] && !a.closest('.grid,.cats')) s = Math.abs(d[1] > 0 ? q.top - r.bottom : r.top - q.bottom) * 10 + cross * 0.1;
    if (s < score) { score = s; best = el; }
  });
  if (best) { best.focus(); reveal(best); }
});
var fast = false, lastMove = 0;
function moveRow(a, dir) {
  var row = a.closest('.row'); if (!row) return false;
  var next = dir > 0 ? row.nextElementSibling : row.previousElementSibling;
  if (!next && dir > 0) return true;
  if (!next || !next.classList.contains('row')) return false;
  var x = a.getBoundingClientRect().left, best = null, gap = 1e9;
  var cards = next.querySelectorAll('.card');
  for (var i = 0; i < cards.length; i++) {
    var left = cards[i].getBoundingClientRect().left, g = Math.abs(left - x);
    if (g < gap) { gap = g; best = cards[i]; } else if (left > x) break;
  }
  go(best);
  return true;
}
function go(el) { if (el) { el.focus(); reveal(el); } }
function moveCat(a, d) {
  if (d[1]) { go((d[1] > 0 ? a.nextElementSibling : a.previousElementSibling) || (d[1] < 0 ? document.querySelector('nav .tab.on') : null)); return true; }
  if (d[0] > 0) { a.pick(); go(document.querySelector('.grid .card, .prog .ep')); }
  return true;
}
function moveProg(a, d) {
  if (d[1]) go((d[1] > 0 ? a.nextElementSibling : a.previousElementSibling) || (d[1] < 0 ? document.querySelector('nav .tab.on') : null));
  else if (d[0] < 0) go(document.querySelector('.cat.on'));
  return true;
}
function moveGrid(a, d) {
  var cards = Array.prototype.slice.call(a.parentNode.querySelectorAll('.card'));
  var i = cards.indexOf(a), cols = 1;
  while (cols < cards.length && cards[cols].offsetTop === cards[0].offsetTop) cols++;
  if (d[0] < 0) go(i % cols ? cards[i - 1] : document.querySelector('.cat.on'));
  else if (d[0] > 0) { if (i % cols < cols - 1) go(cards[i + 1]); }
  else if (d[1] < 0) go(i >= cols ? cards[i - cols] : document.querySelector('#q') || document.querySelector('nav .tab.on'));
  else if (Math.floor(i / cols) < Math.floor((cards.length - 1) / cols)) go(cards[Math.min(i + cols, cards.length - 1)]);
  return true;
}
function on(sel, fn) { Array.prototype.forEach.call(app.querySelectorAll(sel), function (el) { el.addEventListener('click', function () { fn(el); }); }); }

/* ---------- Connexion ---------- */
function loginScreen() {
  var a = account || { server: '', user: '', pass: '' };
  app.innerHTML = '<div class="center"><div class="logo">VELORA</div><h1>Connexion Xtream Codes</h1>' +
    '<input class="f" id="server" placeholder="URL du serveur (http://exemple.com:8080)" value="' + esc(a.server) + '">' +
    '<input class="f" id="user" placeholder="Nom d\'utilisateur" value="' + esc(a.user) + '">' +
    '<input class="f" id="pass" type="password" placeholder="Mot de passe" value="' + esc(a.pass) + '">' +
    '<div class="error" id="err"></div><div class="f btn primary" tabindex="0" id="go">Se connecter</div></div>';
  var val = function (id) { return document.getElementById(id).value.trim(); };
  on('#go', function () {
    var server = val('server').replace(/\/+$/, '').replace(/\/(player_api|get)\.php.*$/, '');
    if (server && !/^https?:\/\//i.test(server)) server = 'http://' + server;
    var acc = { server: server, user: val('user'), pass: val('pass') };
    var err = document.getElementById('err');
    if (!acc.server || !acc.user || !acc.pass) { err.textContent = 'Remplissez les trois champs.'; return; }
    err.textContent = 'Connexion…';
    api(acc).then(function (r) {
      var u = r && r.user_info;
      if (!u || String(u.auth) === '0') throw new Error('Identifiants refusés');
      if (u.status && u.status !== 'Active') throw new Error('Compte inactif (' + u.status + ')');
      account = acc; save('account', acc); cat = null; reset(profilesScreen);
    }).catch(function (e) { err.textContent = 'Échec : ' + e.message; });
  });
  focusFirst('#server');
}

/* ---------- Profils ---------- */
var managing = false;
function profilesScreen() {
  app.innerHTML = '<div class="center"><div class="logo">VELORA</div><h1>' + (managing ? 'Gérer les profils' : 'Qui regarde ?') + '</h1><div class="profiles">' +
    profiles.map(function (p) { return '<div class="f profile" tabindex="0" data-k="' + p.id + '" data-id="' + p.id + '"><div class="avatar" style="background:' + p.color + '">' + (managing ? '✎' : esc(p.name.charAt(0).toUpperCase())) + '</div>' + esc(p.name) + (p.kids ? ' · Enfant' : '') + '</div>'; }).join('') +
    (profiles.length < 5 ? '<div class="f profile" tabindex="0" id="add"><div class="avatar" style="background:#222431">+</div>Ajouter</div>' : '') +
    '</div><div><div class="f btn" tabindex="0" id="manage">' + (managing ? 'Terminé' : 'Gérer les profils') + '</div><div class="f btn" tabindex="0" id="logout">Changer de compte Xtream</div></div></div>';
  on('.profile[data-id]', function (el) {
    var p = profiles.filter(function (x) { return x.id === el.getAttribute('data-id'); })[0];
    if (managing) return show(function () { editProfile(p); });
    profile = p; loadCatalog();
  });
  on('#add', function () { show(function () { editProfile(null); }); });
  on('#manage', function () { managing = !managing; profilesScreen(); });
  on('#logout', function () { reset(loginScreen); });
  focusFirst('.profile');
}
function editProfile(p) {
  var draft = p ? { id: p.id, name: p.name, color: p.color, kids: p.kids } : { id: 'p' + Date.now(), name: '', color: COLORS[profiles.length % 5], kids: false };
  app.innerHTML = '<div class="center"><h1>' + (p ? 'Modifier le profil' : 'Nouveau profil') + '</h1><input class="f" id="name" maxlength="14" placeholder="Prénom" value="' + esc(draft.name) + '">' +
    '<div style="margin:8px 0 20px">' + COLORS.map(function (c) { return '<div class="f swatch' + (c === draft.color ? ' on' : '') + '" tabindex="0" data-c="' + c + '" style="background:' + c + '"></div>'; }).join('') + '</div>' +
    '<div class="f btn" tabindex="0" id="kids"></div><div style="margin-top:16px"><div class="f btn primary" tabindex="0" id="ok">Enregistrer</div>' + (p ? '<div class="f btn" tabindex="0" id="del">Supprimer</div>' : '') + '</div></div>';
  var k = document.getElementById('kids');
  var label = function () { k.textContent = 'Profil enfant : ' + (draft.kids ? 'Oui' : 'Non'); }; label();
  on('#kids', function () { draft.kids = !draft.kids; label(); });
  on('.swatch', function (el) { draft.color = el.getAttribute('data-c'); Array.prototype.forEach.call(app.querySelectorAll('.swatch'), function (s) { s.classList.toggle('on', s === el); }); });
  on('#ok', function () {
    draft.name = document.getElementById('name').value.trim() || 'Profil ' + (profiles.length + (p ? 0 : 1));
    if (p) Object.assign(p, draft); else profiles.push(draft);
    save('profiles', profiles); window.appBack();
  });
  var armed = false;
  on('#del', function (el) {
    if (!armed) { armed = true; el.textContent = 'Confirmer la suppression'; return; }
    profiles = profiles.filter(function (x) { return x.id !== p.id; }); save('profiles', profiles);
    try { localStorage.removeItem('data_' + p.id); } catch (e) {}
    window.appBack();
  });
  focusFirst('#name');
}
var dataCache = null;
function data() {
  if (!dataCache || dataCache.id !== profile.id) dataCache = { id: profile.id, value: load('data_' + profile.id, { progress: {}, list: {} }) };
  return dataCache.value;
}
function setData(d) { save('data_' + profile.id, d); }

/* ---------- Dates de sortie ---------- */
// La liste Xtream ne donne souvent que l'année : la date exacte vient de la fiche du film, mise en cache
var dates = {};
function parseDate(v) {
  var t = String(v || '').trim(), m;
  if ((m = t.match(/^((?:19|20)\d{2})-(\d{2})-(\d{2})/))) return m[1] + '-' + m[2] + '-' + m[3];
  if ((m = t.match(/^(\d{2})[-\/.](\d{2})[-\/.]((?:19|20)\d{2})$/))) return m[3] + '-' + m[2] + '-' + m[1];
  if ((m = t.match(/^((?:19|20)\d{2})$/))) return m[1] + '-00-00';
  return '';
}
function yearInName(n) {
  var m = String(n).match(/[(\[]((?:19|20)\d{2})[)\]]/) || String(n).match(/[-|]\s*((?:19|20)\d{2})\s*$/);
  return m && +m[1] <= new Date().getFullYear() + 1 ? m[1] + '-00-00' : '';
}
function dateOf(i) { return (i.type === 'movie' && dates[i.id]) || i.date || ''; }
function byRelease(a, b) { var x = dateOf(a), y = dateOf(b); return x === y ? b.added - a.added : x < y ? 1 : -1; }
function rememberDate(id, info) {
  dates[id] = parseDate(info && (info.releasedate || info.release_date || info.releaseDate));
}
function saveDates() { save('dates_' + account.server, dates); }
var dateRun = 0;
// Complète en douceur les dates des 200 films les plus récents, une requête à la fois
function fetchDates() {
  var run = ++dateRun, acc = account, errors = 0;
  var todo = cat.movie.slice().sort(byRelease).slice(0, 200).filter(function (i) { return dates[i.id] === undefined && !/-[1-9]\d$|-0[1-9]$/.test(i.date); });
  var n = 0;
  var next = function () {
    if (run !== dateRun || account !== acc) return;
    if (n >= todo.length || errors > 4) { saveDates(); return; }
    var it = todo[n++];
    api(acc, 'get_vod_info', '&vod_id=' + it.id).then(function (r) { rememberDate(it.id, r && r.info); if (n % 20 === 0) saveDates(); }, function () { errors++; }).then(function () { setTimeout(next, 250); });
  };
  next();
}

/* ---------- Direct : chaînes françaises et qualité ---------- */
function flat(s) { return String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toUpperCase(); }
var FRENCH = /(^|[^A-Z])(FR|FRA|FRANCE|FRENCH|FRANCAIS|FRANCAISE|VF|VFF)([^A-Z]|$)/;
function isFrench(name, category) {
  var n = flat(name), m = n.match(/^[\s|\[(★•#]*([A-Z]{2,3})\s*[|\]):\-]/);
  // un préfixe de pays (UK:, |DE|, AR - ...) prime sur le reste ; les préfixes de qualité sont ignorés
  if (m && !/^(HD|FHD|UHD|SD|HQ|VIP|TV|RAW)$/.test(m[1]) && !/^(TF1|M6|W9|TMC|RMC|BFM|LCI|OCS|RTL|CNN|BBC|MTV)$/.test(m[1])) return /^(FR|FRA|VF|VFF)$/.test(m[1]);
  return FRENCH.test(n) || FRENCH.test(flat(category));
}
function quality(name) {
  var n = flat(name);
  var has = function (re) { return new RegExp('(^|[^A-Z0-9])(' + re + ')([^A-Z0-9]|$)').test(n); };
  if (has('8K')) return 6;
  if (has('4K|UHD|2160P?')) return 5;
  if (has('FHD|FULL ?HD|1080[PI]?')) return 4;
  if (has('HD|720P?')) return 3;
  if (has('LQ|LOW|360P?|480P?')) return 0;
  if (has('SD|576[PI]?')) return 1;
  return 2;
}
function isCanal(name) { return /CANAL\s*(\+|PLUS)/.test(flat(name)); }
function prepareLive() {
  var names = {}; cat.cats.live.forEach(function (c) { names[String(c.category_id)] = c.category_name; });
  var fr = cat.live.filter(function (i) { return isFrench(i.name, names[i.cat]); });
  if (fr.length) cat.live = fr; else if (cat.live.length) toast('Aucune chaîne française reconnue : toutes les chaînes sont affichées');
  var used = {};
  cat.live.forEach(function (i, n) { i.q = quality(i.name); if (i.q === 2) i.q = quality(i.name + ' ' + (names[i.cat] || '')); i.n = n; used[i.cat] = 1; });
  cat.live.sort(function (a, b) { return b.q - a.q || a.n - b.n; });
  cat.cats.live = cat.cats.live.filter(function (c) { return used[String(c.category_id)]; });
}

/* ---------- Catalogue ---------- */
function loadCatalog() {
  app.innerHTML = '<div class="center"><div class="logo">VELORA</div><h1>Chargement de votre catalogue…</h1><div class="loader"><i id="load"></i></div></div>';
  var pid = profile.id;
  memo = {};
  var ready = function () { memo = {}; if (profile && profile.id === pid) reset(homeScreen); };
  if (cat && !cat.offline) return ready();
  var names = ['get_vod_categories', 'get_vod_streams', 'get_series_categories', 'get_series', 'get_live_categories', 'get_live_streams'];
  var failed = 0, done = 0;
  var step = function (r) { var el = document.getElementById('load'); if (el) el.style.width = (++done / names.length * 100) + '%'; return r; };
  Promise.all(names.map(function (n) { return api(account, n).then(function (r) { return Array.isArray(r) ? r : []; }).catch(function () { failed++; return []; }).then(step); })).then(function (r) {
    if (failed === names.length) {
      toast('Serveur injoignable');
      if (!Object.keys(downloads()).length) return reset(loginScreen);
      cat = { offline: true, cats: { movie: [], series: [], live: [] }, movie: [], series: [], live: [] };
      return reset(downloadsScreen);
    }
    var norm = function (list, type) {
      return list.map(function (x) {
        var id = type === 'series' ? x.series_id : x.stream_id;
        return { type: type, id: String(id), key: type + ':' + id, name: x.name || x.title || 'Sans titre', img: x.stream_icon || x.cover || '', cat: String(x.category_id), rating: parseFloat(x.rating) || 0, added: Number(x.added || x.last_modified) || 0, ext: x.container_extension || 'mp4', archive: Number(x.tv_archive) === 1 ? Number(x.tv_archive_duration) || 1 : 0, back: firstBackdrop(x), date: parseDate(x.releaseDate || x.release_date || x.releasedate) || parseDate(x.year) || yearInName(x.name || x.title), plot: x.plot || '' };
      });
    };
    cat = { cats: { movie: r[0], series: r[2], live: r[4] }, movie: norm(r[1], 'movie'), series: norm(r[3], 'series'), live: norm(r[5], 'live') };
    if (failed) toast('Une partie du catalogue n\'a pas pu être chargée');
    prepareLive();
    dates = load('dates_' + account.server, {});
    setTimeout(fetchDates, 20000);
    ready();
  });
}
// Les listes calculées sont gardées en mémoire tant que le profil et le catalogue ne changent pas
var memo = {};
function cached(key, make) { return memo[key] || (memo[key] = make()); }
function catNames(type) { return cached('names' + type, function () { var m = {}; cat.cats[type].forEach(function (c) { m[String(c.category_id)] = c.category_name || ''; }); return m; }); }
function catName(type, id) { return catNames(type)[id] || ''; }
function isAdult(i) { var m = cached('adult' + i.type, function () { var o = {}, n = catNames(i.type); Object.keys(n).forEach(function (k) { o[k] = ADULT.test(n[k]); }); return o; }); return !!m[i.cat]; }
function allowedCats(type) {
  return cat.cats[type].filter(function (c) { var n = c.category_name || ''; return profile.kids ? KIDS.test(n) && !ADULT.test(n) : true; });
}
// ne jamais trier ce tableau sur place : utiliser slice() ou filter() d'abord
function items(type) {
  if (!profile.kids) return cat[type];
  return cached('items' + type, function () {
    var ok = {}; allowedCats(type).forEach(function (c) { ok[String(c.category_id)] = 1; });
    return cat[type].filter(function (i) { return ok[i.cat]; });
  });
}
function byKey() { return cached('bykey', function () { var m = {}; ['movie', 'series', 'live'].forEach(function (t) { items(t).forEach(function (i) { m[i.key] = i; }); }); return m; }); }
function newest(type) { return cached('new' + type, function () { return items(type).filter(function (i) { return !isAdult(i); }).sort(function (a, b) { return b.added - a.added; }).slice(0, 20); }); }
function topRated() { return cached('top', function () { return items('movie').filter(function (i) { return !isAdult(i); }).sort(function (a, b) { return b.rating - a.rating || b.added - a.added; }).slice(0, 10); }); }
// les 100 derniers ajouts au serveur, du plus récent au plus ancien
function lastAdded(type) { return cached('last' + type, function () { return items(type).filter(function (i) { return !isAdult(i); }).sort(function (a, b) { return b.added - a.added; }).slice(0, 100); }); }
function released(type) { return cached('released' + type, function () { return items(type).slice().sort(byRelease); }); }

/* ---------- Suggestions ---------- */
// Score = goût du profil pour la catégorie (historique + Ma liste) + note + nouveauté
function suggestions(d, map) {
  var taste = {}, seen = {};
  Object.keys(d.progress).forEach(function (k) {
    var p = d.progress[k], it = map[p.parent || k]; if (!it || it.type === 'live') return;
    seen[it.key] = 1; var c = it.type + it.cat; taste[c] = (taste[c] || 0) + 2;
  });
  Object.keys(d.list).forEach(function (k) { var it = map[k]; if (it) { var c = it.type + it.cat; taste[c] = (taste[c] || 0) + 1; seen[k] = 1; } });
  var max = Math.max.apply(null, Object.keys(taste).map(function (k) { return taste[k]; }).concat([1]));
  var today = Date.now() / 1000;
  var best = [];
  ['movie', 'series'].forEach(function (type) {
    items(type).forEach(function (i) {
      var s = (taste[type + i.cat] || 0) / max * 10 + Math.min(i.rating, 10) * 0.4 + Math.max(0, 2 - (today - i.added) / 7776000);
      if (best.length === 20 && s <= best[19].s) return;
      if (seen[i.key] || isAdult(i)) return;
      var at = best.length; while (at && best[at - 1].s < s) at--;
      best.splice(at, 0, { i: i, s: s }); if (best.length > 20) best.pop();
    });
  });
  return best.map(function (x) { return x.i; });
}

/* ---------- Fond d'ambiance ---------- */
var backdrops = {}, ambientTimer, ambientWanted = null;
// les images TMDB existent en plusieurs tailles : inutile de décoder des affiches géantes
function sized(u, w) { return String(u).replace(/(image\.tmdb\.org\/t\/p\/)[^\/]+\//, '$1' + w + '/'); }
function bgUrl(u) { return 'url("' + String(u).replace(/["\\\n]/g, '') + '")'; }
function ambient(it) {
  var el = document.getElementById('ambient-img');
  ambientWanted = it && it.key;
  if (!it || it.type === 'live' || !it.img && !it.back) { el.style.opacity = 0; return; }
  var draw = function (u, wide) { el.style.backgroundImage = bgUrl(sized(u, wide ? 'w1280' : 'w500')); el.className = wide ? 'wide' : 'poster-bg'; el.style.opacity = wide ? 0.75 : 0.35; };
  var known = it.back || backdrops[it.key];
  if (known) return draw(known, true);
  draw(it.img, false);
  if (it.type !== 'movie' || known === '') return;
  api(account, 'get_vod_info', '&vod_id=' + it.id).then(function (r) {
    backdrops[it.key] = firstBackdrop(r && r.info);
    if (ambientWanted === it.key && backdrops[it.key]) draw(backdrops[it.key], true);
  }).catch(function () {});
}
function firstBackdrop(info) { var b = info && info.backdrop_path; return String((Array.isArray(b) ? b[0] : b) || ''); }
document.addEventListener('focusin', function (e) {
  var el = e.target;
  if (!cat || !el.classList || !el.classList.contains('card')) return;
  clearTimeout(ambientTimer);
  ambientTimer = setTimeout(function () { if (document.activeElement === el) ambient(byKey()[el.getAttribute('data-key')]); }, 500);
});

/* ---------- Téléchargements ---------- */
function downloads() { return load('downloads', {}); }
function states() {
  var m = {};
  try { JSON.parse(window.Native ? Native.downloads() : '[]').forEach(function (x) { m[x.key] = x; }); } catch (e) {}
  return m;
}
function stateText(s) {
  if (!s) return 'Fichier introuvable';
  if (s.status === 'ok') return '✓ Disponible hors connexion';
  if (s.status === 'failed') return '✕ Échec' + (s.reason === 1006 ? ' : mémoire pleine' : '');
  return (s.status === 'paused' ? 'En attente ' : 'Téléchargement ') + (s.pct >= 0 ? s.pct + ' %' : '…');
}
function startDownload(entry) {
  if (!window.Native) return toast('Téléchargement disponible uniquement sur la TV');
  var s = states()[entry.key];
  if (s && s.status !== 'failed') return toast(stateText(s));
  var error = Native.download(entry.key, entry.url, entry.label, entry.ext);
  if (error) return toast(error);
  var all = downloads();
  var safe = cat && items(entry.type).filter(function (i) { return i.key === (entry.parent || entry.key); })[0];
  all[entry.key] = { label: entry.label, parent: entry.parent, ext: entry.ext, at: Date.now(), kids: !!(profile.kids && safe) || !!(safe && KIDS.test(catName(entry.type, safe.cat))) };
  save('downloads', all); toast('Téléchargement lancé : ' + entry.label);
}
function localUrls() {
  var m = {}, s = states();
  Object.keys(s).forEach(function (k) { if (s[k].status === 'ok') m[k] = s[k].url; });
  return m;
}
function myDownloads() {
  var all = downloads();
  return Object.keys(all).filter(function (k) { return !profile.kids || all[k].kids; }).sort(function (a, b) { return all[b].at - all[a].at; });
}
function downloadsScreen() {
  var all = downloads(), keys = myDownloads(), s = states();
  app.innerHTML = nav('dl') + '<div class="page" id="dls">' + (keys.length ? keys.map(function (k) {
    return '<div class="line"><div class="f ep" tabindex="0" data-k="dl' + esc(k) + '" data-key="' + esc(k) + '">' + esc(all[k].label) + '<span class="state">' + esc(stateText(s[k])) + '</span></div><div class="f btn del" tabindex="0" data-key="' + esc(k) + '">Supprimer</div></div>';
  }).join('') : '<div class="meta">Aucun téléchargement. Ouvrez la fiche d\'un film ou d\'une série pour en ajouter.</div>') + '</div>';
  bindNav();
  on('.ep', function (el) {
    var k = el.getAttribute('data-key'), now = states()[k];
    if (!now || now.status !== 'ok') return toast(stateText(now));
    var p = data().progress[k];
    play([{ key: k, url: now.url, title: all[k].label, parent: all[k].parent, label: all[k].label }], 0, p && !p.done ? p.pos : 0);
  });
  on('.del', function (el) {
    if (el.textContent !== 'Confirmer') { el.textContent = 'Confirmer'; return; }
    var k = el.getAttribute('data-key'), list = downloads();
    if (window.Native) Native.removeDownload(k);
    delete list[k]; save('downloads', list); downloadsScreen(); focusFirst('.ep');
  });
  focusFirst('.ep');
  var root = document.getElementById('dls');
  var tick = setInterval(function () {
    if (!document.body.contains(root)) return clearInterval(tick);
    var now = states();
    Array.prototype.forEach.call(root.querySelectorAll('.ep'), function (el) { el.querySelector('.state').textContent = stateText(now[el.getAttribute('data-key')]); });
  }, 2000);
}

/* ---------- Replay ---------- */
function utf8(b64) {
  try { return new TextDecoder('utf-8').decode(Uint8Array.from(atob(b64 || ''), function (c) { return c.charCodeAt(0); })); } catch (e) { return String(b64 || ''); }
}
function replayScreen() {
  var list = items('live').filter(function (i) { return i.archive && !ADULT.test(catName('live', i.cat)); });
  app.innerHTML = nav('replay') + '<div class="page">' + (list.length ? '<div class="grid" style="width:1184px"></div>' : '<div class="meta">Votre serveur ne propose le replay sur aucune de ces chaînes.</div>') + '</div>';
  bindNav();
  if (!list.length) return;
  var grid = app.querySelector('.grid'), map = byKey();
  // mêmes affiches que le direct, mais le clic ouvre le programme passé
  list.forEach(function (i) {
    var tmp = document.createElement('div'); tmp.innerHTML = card(i, { row: 'g' });
    var el = tmp.firstChild; el.addEventListener('click', function () { show(function () { programScreen(map[i.key]); }); }); grid.appendChild(el);
  });
  focusFirst('.card');
}
function programScreen(ch) {
  app.innerHTML = '<div class="page" style="padding-top:30px"><h1 style="margin-top:0">Replay · ' + esc(ch.name) + '</h1><div class="split"><div class="cats" style="height:580px"></div><div class="prog"><div class="meta">Chargement du programme…</div></div></div></div>';
  var days = app.querySelector('.cats'), prog = app.querySelector('.prog');
  api(account, 'get_simple_data_table', '&stream_id=' + ch.id).then(function (r) {
    if (!document.body.contains(prog)) return;
    var now = Date.now() / 1000, shows = ((r && r.epg_listings) || []).map(function (e) {
      return { start: Number(e.start_timestamp), stop: Number(e.stop_timestamp), local: String(e.start || ''), title: utf8(e.title) };
    }).filter(function (e) { return e.stop <= now && e.start >= now - ch.archive * 86400 && e.local.length >= 16; }).sort(function (a, b) { return b.start - a.start; });
    if (!shows.length) { prog.innerHTML = '<div class="meta">Aucune émission disponible en replay sur cette chaîne.</div>'; return; }
    var dayOf = function (e) { return e.local.slice(0, 10); };
    var list = shows.map(dayOf).filter(function (d, i, a) { return a.indexOf(d) === i; });
    var shown = null, timer;
    var pick = function (el) {
      clearTimeout(timer);
      var day = el.getAttribute('data-d'); if (day === shown) return; shown = day;
      Array.prototype.forEach.call(days.children, function (c) { c.classList.toggle('on', c === el); });
      var saved = data().progress;
      prog.scrollTop = 0;
      prog.innerHTML = shows.filter(function (e) { return dayOf(e) === day; }).map(function (e) {
        var key = 'replay:' + ch.id + ':' + e.start, p = saved[key];
        return '<div class="f ep" tabindex="0" data-k="' + key + '" data-s="' + e.start + '">' + esc(e.local.slice(11, 16).replace(':', ' h ') + '   ' + e.title) + (p && p.done ? '  ✓' : '') + '</div>';
      }).join('');
      Array.prototype.forEach.call(prog.children, function (row) {
        row.addEventListener('click', function () {
          var e = shows.filter(function (x) { return String(x.start) === row.getAttribute('data-s'); })[0];
          var key = row.getAttribute('data-k'), p = data().progress[key];
          // le serveur attend l'heure de début dans son propre fuseau : AAAA-MM-JJ:HH-MM
          var at = e.local.slice(0, 10) + ':' + e.local.slice(11, 13) + '-' + e.local.slice(14, 16);
          var url = account.server + '/timeshift/' + encodeURIComponent(account.user) + '/' + encodeURIComponent(account.pass) + '/' + Math.ceil((e.stop - e.start) / 60) + '/' + at + '/' + ch.id + '.ts';
          play([{ key: key, url: url, title: ch.name + ' · ' + e.title, label: e.title }], 0, p && !p.done ? p.pos : 0);
        });
      });
    };
    days.innerHTML = list.map(function (d) { return '<div class="f cat" tabindex="0" data-d="' + esc(d) + '">' + esc(new Date(d + 'T12:00:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })) + '</div>'; }).join('');
    Array.prototype.forEach.call(days.children, function (el) {
      el.pick = function () { pick(el); };
      el.addEventListener('click', el.pick);
      el.addEventListener('focus', function () { clearTimeout(timer); timer = setTimeout(function () { if (document.activeElement === el) pick(el); }, 300); });
    });
    pick(days.firstChild); focusFirst('.cat');
  }).catch(function (e) { if (document.body.contains(prog)) prog.innerHTML = '<div class="meta">Programme indisponible : ' + esc(e.message) + '</div>'; });
}

/* ---------- Composants ---------- */
function card(it, o) {
  o = o || {};
  var p = data().progress[o.pkey || it.key];
  var pct = p && p.dur ? Math.min(100, p.pos / p.dur * 100) : 0;
  var q = it.type === 'live' ? ['', 'SD', '', 'HD', 'FHD', '4K', '8K'][it.q] : '';
  var badge = o.isNew && Date.now() / 1000 - it.added < 7 * 86400 ? 'NOUVEAU' : q;
  return '<div class="f card' + (it.type === 'live' ? ' wide' : '') + (o.rank ? ' ranked' : '') + '" tabindex="0" data-k="' + esc((o.row || '') + it.key) + '" data-key="' + esc(it.key) + '"' + (o.resume ? ' data-resume="' + esc(o.resume) + '"' : '') + '>' +
    '<div class="poster"><div class="ph">' + esc(it.name) + '</div>' + (it.img ? '<img loading="lazy" decoding="async" src="' + esc(sized(it.img, 'w342')) + '" onerror="this.remove()">' : '') +
    (pct ? '<div class="bar" style="width:' + pct + '%"></div>' : '') + (badge ? '<div class="badge">' + badge + '</div>' : '') + '</div>' + (o.rank ? '<div class="rank">' + o.rank + '</div>' : '') + '<div class="name">' + esc(o.label || it.name) + '</div>' + (o.sub ? '<div class="sub">' + esc(o.sub) + '</div>' : '') + '</div>';
}
function row(title, cards) { return cards.length ? '<div class="row"><h3>' + esc(title) + '</h3><div class="track">' + cards.join('') + '</div></div>' : ''; }
function nav(tab) {
  var t = [['home', 'Accueil'], ['live', 'TV en direct'], ['movie', 'Films'], ['series', 'Séries'], ['replay', 'Replay'], ['list', 'Ma liste'], ['search', 'Recherche'], ['dl', 'Téléchargements']];
  return '<nav><div class="logo">VELORA</div>' + t.map(function (x) { return '<div class="f tab' + (x[0] === tab ? ' on' : '') + '" tabindex="0" data-k="tab' + x[0] + '" data-tab="' + x[0] + '">' + x[1] + '</div>'; }).join('') +
    '<div id="clock">' + hourNow() + '</div><div class="f tab me" tabindex="0" data-tab="profiles" style="background:' + profile.color + ';color:#fff">' + esc(profile.name) + '</div></nav>';
}
function hourNow() { return new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }); }
setInterval(function () { var c = document.getElementById('clock'); if (c) c.textContent = hourNow(); }, 10000);
function bindNav() {
  on('[data-tab]', function (el) {
    var t = el.getAttribute('data-tab');
    if (t === 'profiles') { managing = false; return reset(profilesScreen); }
    history_ = [];
    if (t !== 'home') history_.push({ fn: homeScreen, focus: 'tab' + t });
    current = null;
    var fn = t === 'home' ? homeScreen : t === 'dl' ? downloadsScreen : t === 'replay' ? replayScreen : t === 'search' ? searchScreen : t === 'list' ? listScreen : function () { browseScreen(t); };
    current = fn; window.scrollTo(0, 0); fn(); focusFirst(null, 'tab' + t);
  });
}
function bindCards(map, live) {
  on('.card', function (el) {
    var it = map[el.getAttribute('data-key')]; if (!it) return;
    var resume = el.getAttribute('data-resume');
    if (it.type === 'live') return playLive(it, live || items('live').filter(function (x) { return x.cat === it.cat; }));
    if (resume) return resumePlay(it, resume);
    show(function () { detailScreen(it); });
  });
}

/* ---------- Accueil ---------- */
function continueList(d, map) {
  var seen = {};
  return Object.keys(d.progress).map(function (k) { return { k: k, p: d.progress[k] }; }).sort(function (a, b) { return b.p.at - a.p.at; })
    .filter(function (x) { var par = x.p.parent || x.k; if (seen[par] || !map[par] || map[par].type === 'live') return false; seen[par] = 1; return !x.p.done; }).slice(0, 20);
}
function homeScreen() {
  var d = data(), map = byKey();
  var cont = continueList(d, map), sug = suggestions(d, map);
  var movies = newest('movie'), series = newest('series'), top = topRated();
  var hero = sug[0] || movies[0] || series[0];
  var because = '';
  var last = Object.keys(d.progress).sort(function (a, b) { return d.progress[b].at - d.progress[a].at; }).map(function (k) { return map[d.progress[k].parent || k]; }).filter(function (i) { return i && i.type !== 'live'; })[0];
  if (last) because = row('Parce que vous avez regardé ' + last.name, items(last.type).filter(function (i) { return i.cat === last.cat && i.key !== last.key; }).sort(function (a, b) { return b.rating - a.rating; }).slice(0, 20).map(function (i) { return card(i, { row: 'b' }); }));
  var lives = Object.keys(d.progress).filter(function (k) { return map[k] && map[k].type === 'live'; }).sort(function (a, b) { return d.progress[b].at - d.progress[a].at; }).slice(0, 12).map(function (k) { return map[k]; });
  // à la une : les 5 premières suggestions défilent
  var featured = sug.concat(movies).filter(function (i, n, a) { return a.indexOf(i) === n; }).slice(0, 5);
  var at = 0, hero = featured[0];
  app.innerHTML = nav('home') + '<main>' + (hero ? '<div class="hero"><div class="txt"><div class="kicker">À LA UNE</div><h2 id="htitle"></h2><div class="meta" id="hmeta"></div><div class="plot" id="hplot"></div><div class="actions"><div class="f btn primary" tabindex="0" id="heroplay" data-k="heroplay">▶ Regarder</div><div class="f btn" tabindex="0" id="hero" data-k="hero">ⓘ Plus d\'infos</div></div><div class="dots" id="dots">' + featured.map(function () { return '<i></i>'; }).join('') + '</div></div></div>' : '<div class="page"><h1>Aucun contenu pour ce profil</h1></div>') +
    row('Reprendre la lecture', cont.map(function (x) {
      var par = x.p.parent || x.k, left = x.p.dur ? Math.max(1, Math.round((x.p.dur - x.p.pos) / 60000)) : 0;
      return card(map[par], { row: 'c', pkey: x.k, resume: x.k, label: x.p.label || map[par].name, sub: left ? 'Reste ' + left + ' min' : 'Épisode suivant' });
    })) +
    row('Chaînes regardées récemment', lives.map(function (i) { return card(i, { row: 'l' }); })) +
    row('Suggestions pour ' + profile.name, sug.map(function (i) { return card(i, { row: 's' }); })) +
    because +
    row('Top 10 des films les mieux notés', top.map(function (i, n) { return card(i, { row: 't', rank: n + 1 }); })) +
    row('Films ajoutés récemment', movies.map(function (i) { return card(i, { row: 'm', isNew: true }); })) +
    row('Séries mises à jour', series.map(function (i) { return card(i, { row: 'r' }); })) + '</main>';
  bindNav(); bindCards(map);
  if (!hero) return focusFirst('.tab');
  var root = app.querySelector('.hero');
  var draw = function () {
    var it = featured[at];
    hero = it;
    document.getElementById('htitle').textContent = it.name;
    document.getElementById('hmeta').textContent = meta(it);
    document.getElementById('hplot').textContent = it.plot || 'Sélectionné pour ' + profile.name;
    Array.prototype.forEach.call(document.getElementById('dots').children, function (d, n) { d.className = n === at ? 'on' : ''; });
    var txt = root.firstChild; txt.classList.remove('in'); void txt.offsetWidth; txt.classList.add('in');
    ambient(it);
  };
  draw();
  var turn = setInterval(function () {
    if (!document.body.contains(root)) return clearInterval(turn);
    var a = document.activeElement;
    // on ne change pas le fond pendant qu'on parcourt les affiches
    if (window.scrollY > 20 || (a && a.classList.contains('card')) || featured.length < 2) return;
    at = (at + 1) % featured.length; draw();
  }, 9000);
  on('#hero', function () { var it = hero; show(function () { detailScreen(it); }); });
  on('#heroplay', function () {
    var it = hero;
    if (it.type === 'movie') return play([{ key: it.key, url: streamUrl('movie', it.id, it.ext), title: it.name }], 0, 0);
    show(function () { detailScreen(it); });
  });
  focusFirst('#heroplay');
}
function frDate(d) { return !d ? '' : /-00-00$/.test(d) ? d.slice(0, 4) : d.split('-').reverse().join('/'); }
function showDate(it) { var m = document.querySelector('.meta'); if (m) m.textContent = meta(it); }
function meta(it) { return [it.type === 'series' ? 'Série' : 'Film', frDate(dateOf(it)), catName(it.type, it.cat), it.rating ? '★ ' + it.rating.toFixed(1) : ''].filter(Boolean).join('  ·  '); }

/* ---------- Catalogue, Ma liste, Recherche ---------- */
var selectedCat = {}, wantKey = null;
function fillGrid(grid, list, map) {
  var n = 0;
  grid.innerHTML = ''; grid.scrollTop = 0;
  var more = function () {
    var chunk = list.slice(n, n + 60); n += chunk.length;
    var tmp = document.createElement('div'); tmp.innerHTML = chunk.map(function (i) { return card(i, { row: 'g' }); }).join('');
    Array.prototype.slice.call(tmp.children).forEach(function (el) {
      el.addEventListener('click', function () { var it = map[el.getAttribute('data-key')]; if (it.type === 'live') playLive(it, list); else show(function () { detailScreen(it); }); });
      el.addEventListener('focus', function () { if (n < list.length && Array.prototype.indexOf.call(grid.children, el) > n - 13) more(); });
      grid.appendChild(el);
    });
    if (!list.length) grid.innerHTML = '<div class="meta">Rien à afficher.</div>';
  };
  more();
  if (wantKey && wantKey.charAt(0) === 'g') {
    var at = list.map(function (i) { return 'g' + i.key; }).indexOf(wantKey);
    while (at >= n) more();
  }
}
function browseScreen(type) {
  var map = byKey(), cats = allowedCats(type), all = items(type);
  if (type !== 'live') all = released(type);
  if (type === 'live' && all.some(function (i) { return isCanal(i.name); })) cats = [{ category_id: 'canal', category_name: 'Canal+' }].concat(cats);
  if (type === 'movie') cats = [{ category_id: 'new', category_name: 'Nouveaux films ajoutés' }].concat(cats);
  cats = [{ category_id: 'all', category_name: { movie: 'Tous les films', series: 'Toutes les séries', live: 'Toutes les chaînes' }[type] }].concat(cats);
  var sel = selectedCat[type] || (cats[0] && String(cats[0].category_id));
  app.innerHTML = nav(type) + '<div class="page split"><div class="cats">' + cats.map(function (c) { var id = String(c.category_id); return '<div class="f cat' + (id === sel ? ' on' : '') + '" tabindex="0" data-k="cat' + esc(id) + '" data-c="' + esc(id) + '">' + esc(c.category_name) + '</div>'; }).join('') + '</div><div class="grid"></div></div>';
  var grid = app.querySelector('.grid');
  var shown = sel, timer;
  var fill = function () { shown = sel; fillGrid(grid, (sel === 'new' ? lastAdded(type) : all).filter(function (i) { if (sel === 'new') return true; if (sel === 'canal') return isCanal(i.name); return sel === 'all' ? !isAdult(i) : i.cat === sel; }), map); };
  fill(); bindNav();
  var pick = function (el) {
    clearTimeout(timer); sel = selectedCat[type] = el.getAttribute('data-c');
    Array.prototype.forEach.call(app.querySelectorAll('.cat'), function (c) { c.classList.toggle('on', c === el); });
    if (sel !== shown) fill();
  };
  on('.cat', pick);
  Array.prototype.forEach.call(app.querySelectorAll('.cat'), function (el) {
    el.pick = function () { pick(el); };
    el.addEventListener('focus', function () { clearTimeout(timer); timer = setTimeout(function () { if (document.activeElement === el) pick(el); }, 300); });
  });
  focusFirst('.cat.on');
}
function listScreen() {
  var map = byKey(), d = data();
  app.innerHTML = nav('list') + '<div class="page"><div class="grid" style="width:1184px"></div></div>';
  fillGrid(app.querySelector('.grid'), Object.keys(d.list).sort(function (a, b) { return d.list[b] - d.list[a]; }).map(function (k) { return map[k]; }).filter(Boolean), map);
  bindNav(); focusFirst('.card');
}
var lastQuery = '';
function searchScreen() {
  var map = byKey();
  app.innerHTML = nav('search') + '<div class="page"><input class="f" id="q" placeholder="Film, série ou chaîne" value="' + esc(lastQuery) + '"><div class="grid" style="width:1184px;height:520px"></div></div>';
  var q = document.getElementById('q'), grid = app.querySelector('.grid');
  var plain = function (s) { return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); };
  var run = function () {
    lastQuery = q.value; var s = plain(q.value.trim());
    if (s.length < 2) { grid.innerHTML = '<div class="meta">Tapez au moins 2 caractères.</div>'; return; }
    fillGrid(grid, items('movie').concat(items('series'), items('live')).filter(function (i) { return (i.plain || (i.plain = plain(i.name))).indexOf(s) >= 0; }).slice(0, 120), map);
  };
  var t; q.addEventListener('input', function () { clearTimeout(t); t = setTimeout(run, 350); });
  run(); bindNav(); focusFirst('#q');
}

/* ---------- Bande-annonce ---------- */
function trailerUrl(it, info) {
  var t = String((info && (info.youtube_trailer || info.trailer)) || '').trim();
  var m = t.match(/(?:v=|youtu\.be\/|embed\/)([\w-]{11})/) || t.match(/^([\w-]{11})$/);
  if (m) return 'https://www.youtube.com/watch?v=' + m[1];
  var title = it.name.replace(/^[^|:\-]{0,6}[|:\-]\s*/, '').replace(/[\[(|].*$/, '').trim() || it.name;
  return 'https://www.youtube.com/results?search_query=' + encodeURIComponent(title + ' bande annonce vf');
}
function openTrailer(url) { if (window.Native) Native.trailer(url); else window.lastTrailer = url; }

/* ---------- Fiche et épisodes ---------- */
function toggleList(it, el) {
  var d = data(); if (d.list[it.key]) delete d.list[it.key]; else d.list[it.key] = Date.now();
  setData(d); el.textContent = d.list[it.key] ? '✓ Dans ma liste' : '+ Ma liste';
}
function detailScreen(it) {
  var d = data();
  app.innerHTML = '<div class="hero"><div class="txt"><h2>' + esc(it.name) + '</h2><div class="meta">' + esc(meta(it)) + '</div><div class="plot" id="plot">' + esc(it.plot) + '</div><div id="actions"><div class="f btn" tabindex="0" id="fav">' + (d.list[it.key] ? '✓ Dans ma liste' : '+ Ma liste') + '</div></div></div></div><div class="page" style="padding-top:10px" id="more"></div>';
  ambient(it);
  on('#fav', function (el) { toggleList(it, el); });
  focusFirst('#fav');
  var actions = document.getElementById('actions');
  var button = function (id, label, primary, fn) {
    var b = document.createElement('div'); b.className = 'f btn' + (primary ? ' primary' : ''); b.tabIndex = 0; b.id = id; b.textContent = label;
    b.addEventListener('click', fn); actions.insertBefore(b, document.getElementById('fav')); return b;
  };
  var alive = function () { return document.getElementById('actions') === actions; };
  var trailer = trailerUrl(it, null);
  button('trailer', '🎬 Bande-annonce', false, function () { openTrailer(trailer); });
  var setTrailer = function (i) { trailer = trailerUrl(it, i); };
  var setPlot = function (i) { if (i && (i.plot || i.description)) document.getElementById('plot').textContent = i.plot || i.description; };
  if (it.type === 'movie') {
    var p = d.progress[it.key];
    var queue = [{ key: it.key, url: streamUrl('movie', it.id, it.ext), title: it.name }];
    var b;
    if (p && !p.done && p.pos > 0) { b = button('resume', '▶ Reprendre à ' + clock(p.pos), true, function () { play(queue, 0, p.pos); }); button('restart', '↺ Depuis le début', false, function () { play(queue, 0, 0); }); }
    else b = button('play', '▶ Lecture', true, function () { play(queue, 0, 0); });
    button('dl', '⬇ Télécharger', false, function () { startDownload({ type: 'movie', key: it.key, url: streamUrl('movie', it.id, it.ext), label: it.name, ext: it.ext }); });
    b.focus();
    api(account, 'get_vod_info', '&vod_id=' + it.id).then(function (r) { if (!r) return; rememberDate(it.id, r.info); saveDates(); if (alive()) { backdrops[it.key] = firstBackdrop(r.info); ambient(it); setPlot(r.info); setTrailer(r.info); showDate(it); } }).catch(function () {});
    return;
  }
  api(account, 'get_series_info', '&series_id=' + it.id).then(function (r) {
    if (!alive()) return;
    setPlot(r.info); setTrailer(r.info);
    var eps = episodesOf(it, r);
    if (!eps.length) { document.getElementById('more').textContent = 'Aucun épisode.'; return; }
    var prog = data().progress;
    var lastIdx = -1, lastAt = 0;
    eps.forEach(function (e, i) { var p = prog[e.key]; if (p && p.at >= lastAt) { lastAt = p.at; lastIdx = i; } });
    var idx = lastIdx < 0 ? 0 : lastIdx, pos = 0;
    if (lastIdx >= 0) { var lp = prog[eps[lastIdx].key]; if (lp.done) idx = Math.min(lastIdx + 1, eps.length - 1); else pos = lp.pos; }
    button('play', (pos ? '▶ Reprendre ' : '▶ Lire ') + eps[idx].code, true, function () { play(eps, idx, pos); }).focus();
    var seasons = eps.map(function (e) { return e.season; }).filter(function (s, i, a) { return a.indexOf(s) === i; });
    var more = document.getElementById('more');
    var drawSeason = function (s) {
      var pr = data().progress;
      document.getElementById('eps').innerHTML = eps.map(function (e, i) {
        if (e.season !== s) return ''; var p = pr[e.key];
        return '<div class="line"><div class="f ep" tabindex="0" data-i="' + i + '" data-k="' + e.key + '">' + esc(e.code + '  ' + e.name) + (p && p.done ? '  ✓' : '') + (p && !p.done && p.dur ? '<div class="bar" style="width:' + (p.pos / p.dur * 100) + '%"></div>' : '') + '</div><div class="f btn get" tabindex="0" data-i="' + i + '">⬇</div></div>';
      }).join('');
      Array.prototype.forEach.call(document.querySelectorAll('.get'), function (el) {
        el.addEventListener('click', function () { var e = eps[+el.getAttribute('data-i')]; startDownload({ type: 'series', key: e.key, url: e.url, label: e.label, parent: e.parent, ext: e.ext }); });
      });
      Array.prototype.forEach.call(document.querySelectorAll('.ep'), function (el) {
        el.addEventListener('click', function () { var i = +el.getAttribute('data-i'), p = data().progress[eps[i].key]; play(eps, i, p && !p.done ? p.pos : 0); });
      });
    };
    more.innerHTML = '<div>' + seasons.map(function (s) { return '<div class="f btn season" tabindex="0" data-s="' + esc(s) + '">Saison ' + esc(s) + '</div>'; }).join('') + '</div><div class="episodes" id="eps"></div>';
    Array.prototype.forEach.call(more.querySelectorAll('.season'), function (el) { el.addEventListener('click', function () { drawSeason(el.getAttribute('data-s')); }); });
    drawSeason(eps[idx].season);
  }).catch(function (e) { if (alive()) document.getElementById('more').textContent = 'Épisodes indisponibles : ' + e.message; });
}
function episodesOf(it, r) {
  var out = [], seasons = (r && r.episodes) || {};
  Object.keys(seasons).sort(function (a, b) { return a - b; }).forEach(function (s) {
    (seasons[s] || []).forEach(function (e) {
      var code = 'S' + s + ' É' + e.episode_num;
      out.push({ season: String(s), code: code, name: e.title || '', key: 'ep:' + e.id, parent: it.key, ext: e.container_extension || 'mp4', label: it.name + ' · ' + code, title: it.name + ' · ' + code, url: streamUrl('series', e.id, e.container_extension || 'mp4') });
    });
  });
  return out;
}

/* ---------- Lecture et progression ---------- */
var playing = null;
function play(queue, index, pos) {
  var local = localUrls();
  queue = queue.map(function (q) { return local[q.key] ? Object.assign({}, q, { url: local[q.key] }) : q; });
  playing = { pid: profile.id, queue: queue };
  var payload = JSON.stringify({ queue: queue.map(function (q) { return { key: q.key, url: q.url, title: q.title, epg: q.epg || '' }; }), index: index, position: Math.floor(pos || 0), live: queue[index].key.indexOf('live:') === 0 });
  save('playing', { pid: profile.id, queue: queue.map(function (q) { return { key: q.key, parent: q.parent, label: q.label }; }) });
  if (window.Native) Native.play(payload); else { window.lastPlay = JSON.parse(payload); toast('Lecture disponible uniquement sur la TV'); }
}
function playLive(it, list) {
  var q = list.map(function (i) { var epg = account.server + '/player_api.php?username=' + encodeURIComponent(account.user) + '&password=' + encodeURIComponent(account.pass) + '&action=get_short_epg&limit=6&stream_id=' + i.id;
    return { key: i.key, url: streamUrl('live', i.id, 'ts'), title: i.name, epg: epg };
  });
  play(q, Math.max(0, list.map(function (i) { return i.key; }).indexOf(it.key)), 0);
}
function resumePlay(it, key) {
  var p = data().progress[key];
  if (it.type === 'movie') return play([{ key: it.key, url: streamUrl('movie', it.id, it.ext), title: it.name }], 0, p.pos);
  api(account, 'get_series_info', '&series_id=' + it.id).then(function (r) {
    var eps = episodesOf(it, r), i = eps.map(function (e) { return e.key; }).indexOf(key);
    if (i < 0) return show(function () { detailScreen(it); });
    play(eps, i, p.pos);
  }).catch(function () { toast('Impossible de reprendre cet épisode'); });
}
// Appelé par le lecteur : { "clé": {pos, dur, at} } en millisecondes
window.onProgress = function (updates) {
  playing = playing || load('playing', null);
  if (!playing) return;
  var d = load('data_' + playing.pid, { progress: {}, list: {} });
  Object.keys(updates).forEach(function (k) {
    var u = updates[k];
    var q = playing.queue.filter(function (x) { return x.key === k; })[0] || {};
    var live = k.indexOf('live:') === 0;
    if (!live && u.pos < 10000 && !d.progress[k]) return;
    var done = !live && u.dur > 0 && u.pos / u.dur > 0.92;
    d.progress[k] = { pos: live ? 0 : u.pos, dur: live ? 0 : u.dur, at: u.at || Date.now(), done: done, parent: q.parent, label: q.label };
    // épisode terminé : proposer le suivant dans « Reprendre la lecture »
    if (done && q.parent) {
      var n = playing.queue[playing.queue.indexOf(q) + 1];
      if (n && !d.progress[n.key]) d.progress[n.key] = { pos: 0, dur: 0, at: (u.at || Date.now()) + 1, done: false, parent: n.parent, label: n.label };
    }
  });
  var keys = Object.keys(d.progress);
  if (keys.length > 500) keys.sort(function (a, b) { return d.progress[a].at - d.progress[b].at; }).slice(0, keys.length - 500).forEach(function (k) { delete d.progress[k]; });
  save('data_' + playing.pid, d);
};
window.onPlayerClosed = function () { if (current && profile) { var f = focusKey(); wantKey = f; current(); if (f) focusFirst(null, f); wantKey = null; } };
function clock(ms) { var s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60); return (h ? h + ' h ' : '') + (h && m < 10 ? '0' : '') + m + ' min'; }

if (account) reset(profilesScreen); else reset(loginScreen);
if (window.Native) Native.ready();
