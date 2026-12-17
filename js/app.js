/* app.js — منطق الواجهة: التحميل، البحث، البطاقة السفلية، الميزات، GPS */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ICON = { gate: '🚪', college: '🎓', library: '📚', service: '☕', cafeteria: '☕', dorm: '🛏️', parking: '🅿️', admin: '🏛️', club: '🎭', mosque: '🕌', landmark: '🌊', facility: '🏢' }; // أيقونة كل تصنيف (category) في ملف الجامعة
  const DEFAULT_TENANT = 'uok-demo';
  const PLANS = ['per_college', 'campus_wide'];

  const state = {
    tenant: null, plan: 'per_college', graph: null, view: null,
    start: null,          // {nodeId, latlng, label, source: 'default'|'url'|'building'|'gps'}
    selectedId: null, roomId: null, routeOn: false,
    gpsId: null, gpsWarned: false,
    live: null,           // {dest, pts:[[lat,lng]...], off, lastReroute, arrived} — المسار المتبقي أثناء التتبع الحي
    results: [], active: -1
  };

  const REROUTE_M = 28;        // الانحراف عن المسار (م) الذي يستدعي إعادة التوجيه
  const REROUTE_GAP_MS = 4000; // أقل فاصل بين إعادتَي توجيه
  const ARRIVE_M = 12;         // المسافة المتبقية التي تُعدّ وصولاً
  const MAX_ACC_M = 60;        // قراءات GPS أقل دقة من هذا لا تُحتسب انحرافاً

  const T = (o) => I18n.pick(o);          // اسم ثنائي اللغة: الإنجليزي إن وُجد وإلا العربي
  const tr = (k, p) => I18n.t(k, p);      // نص واجهة مترجم
  const bldById = (id) => state.tenant.buildings.find((b) => b.id === id);
  const resolve = (b) => Features.resolve(b, state.plan);

  /* ---------- أدوات ---------- */
  /** تطبيع النص العربي للبحث: إزالة التشكيل وتوحيد الهمزات والتاء المربوطة والأرقام */
  function norm(s) {
    return String(s || '').toLowerCase()
      .replace(/[ً-ٰٟـ]/g, '')
      .replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
      .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
      .replace(/\s+/g, ' ').trim();
  }

  let toastTimer;
  function toast(msg, warn, ms) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.toggle('is-warn', !!warn);
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, ms || 4200);
  }

  /** إشعار حد الحرم: مرة واحدة ثم تهدئة 3 ثوانٍ كي لا يزعج المستخدم */
  let lastBoundary = 0;
  function boundaryToast() {
    const now = Date.now();
    if (now - lastBoundary < 3000) return;
    lastBoundary = now;
    toast(tr('boundary'), false, 2200);
  }

  /* ---------- الطبقة الأساسية (داكن / قمر صناعي) ---------- */
  const BASE_KEY = 'unimap-base';
  /** ?base=satellite|dark ← المحفوظة في المتصفح ← dark */
  function initialBase(param) {
    if (param === 'dark' || param === 'satellite') return param;
    try { const v = localStorage.getItem(BASE_KEY); if (v === 'dark' || v === 'satellite') return v; } catch (e) { /* تخزين محظور */ }
    return 'dark';
  }
  function saveBase(name) { try { localStorage.setItem(BASE_KEY, name); } catch (e) { /* وضع خاص */ } }

  /* ---------- التحميل ---------- */
  async function init() {
    const params = new URLSearchParams(location.search);
    const tenantId = params.get('tenant') || DEFAULT_TENANT;
    I18n.set(I18n.detect()); I18n.apply();   // لغة أولية (?lang ← المحفوظة ← ar) قبل تحميل الجامعة
    if (!/^[a-z0-9-]+$/.test(tenantId)) return showFatal(tr('fatal_bad_id'));
    state.tenantId = tenantId;

    try {
      const res = await fetch(`data/tenants/${tenantId}.json`, { cache: 'no-cache' });
      if (res.status === 404) return showFatal(tr('fatal_404', { id: tenantId }));
      if (!res.ok) throw new Error(res.status);
      state.tenant = await res.json();
    } catch (e) {
      return showFatal(tr('fatal_load'));
    }

    const t = state.tenant;
    I18n.set(I18n.detect(t.info.default_language)); I18n.apply();   // الافتراضية للجامعة إن لم تُحدَّد/تُحفظ لغة
    const planParam = params.get('plan');
    state.plan = PLANS.includes(planParam) ? planParam : (PLANS.includes(t.info.university_plan) ? t.info.university_plan : 'per_college');
    applyIdentity(t, tenantId);

    state.graph = Router.buildGraph(t.graph_nodes, t.graph_edges);
    try {
    state.view = new MapView('map', t, {
      onBuildingClick: (id) => selectBuilding(id),
      onMapClick: () => { hideResults(); dismissSheet(); },
      onBoundary: boundaryToast,
      initialBase: initialBase(params.get('base'))
    });
    } catch (err) { console.error(err); return showFatal(tr('fatal_webgl')); }
    state.view.addLayerSwitcher((k) => tr(k), saveBase);
    state.view.addLocateControl(toggleGps);
    state.view.addNavControls((k) => tr(k));
    syncGpsUI();
    // مفتاح التبديل التجريبي للخطة (يكشف نوع الاشتراك): مخفي عن الطلاب، يظهر للاختبار فقط بـ ?demo=1
    if (params.get('demo') !== '1') { const d = document.querySelector('.demo'); if (d) d.remove(); }
    state.view.renderBuildings(t.buildings, resolve, I18n.lang);

    bindUI();
    syncPlanButtons();
    initStart(params.get('start'));
    initDestination(params.get('to'));
  }

  /** هوية الجامعة: الاسم، الشعار، اللون (--accent)، عنوان الصفحة، وmanifest خاص بها */
  function applyIdentity(t, tenantId) {
    const info = t.info, name = T(info.name);
    const color = info.accent_color || info.primary_color; // primary_color: اسم قديم (v3)
    if (/^#[0-9a-f]{3,8}$/i.test(color || '')) document.documentElement.style.setProperty('--accent', color);
    document.title = `${name} — UniMap`;
    $('searchInput').placeholder = tr('search_in', { name });

    const brand = $('brand');
    brand.title = name;
    // عند تبديل اللغة نُبقي الشعار إن كان صورة محمّلة، ونحدّث الحرف الأول فقط
    const logoImg = brand.querySelector('img');
    if (logoImg) logoImg.alt = name;
    else {
      brand.textContent = '';
      if (info.logo && /^[\w./-]+$/.test(info.logo)) {
        const img = new Image();
        img.alt = name;
        img.onload = () => brand.replaceChildren(img);
        img.src = info.logo;
      }
      if (!brand.firstChild) brand.textContent = [...name][0] || '🎓';
    }
    // ملاحظة: manifest ثابت (manifest.json) عمداً؛ manifest الـ Blob كان يمنع تثبيت PWA على Chrome (انظر DECISIONS_LOG الخطوة 10)
  }

  /** شاشة خطأ كاملة مع رابط للجامعة الافتراضية */
  function showFatal(msg) {
    const d = document.createElement('div');
    d.className = 'fatal glass';
    const p = document.createElement('p'); p.textContent = msg;
    const a = document.createElement('a'); a.href = './'; a.textContent = tr('fatal_open');
    d.append(p, a);
    document.body.append(d);
  }

  /** ?to=<slug>: يحدد الوجهة ويرسم المسار ويفتح البطاقة تلقائياً (QR للفعاليات/الامتحانات) */
  function initDestination(param) {
    if (!param) return;
    const q = param.trim().toLowerCase();
    const bld = state.tenant.buildings.find((b) => b.slug === q || b.id === q || b.id === 'b-' + q);
    if (!bld) return toast(tr('dest_unknown'), true);
    selectBuilding(bld.id, null, { noFly: true });
    showRoute();
    toast(`${state.start.source === 'url' ? tr('near_you', { place: startLabel() }) + ' · ' : ''}${tr('dest_is', { name: T(bld.name) })}`);
  }

  /* ---------- نقطة البداية ---------- */
  function nodeLabel(nodeId) {
    const b = state.tenant.buildings.find((x) => x.entrance_node === nodeId);
    if (b) return T(b.name);
    const n = state.graph.nodes.get(nodeId);
    if (n && n.label) return n.label;
    // عقدة تقاطع بلا اسم: أقرب بناية إليها
    let best = null, bd = Infinity;
    state.tenant.buildings.forEach((x) => { const d = Router.haversine(n || x.location, x.location); if (d < bd) { bd = d; best = x; } });
    return best ? T(best.name) : nodeId;
  }

  /** يطابق قيمة ?start= مع slug/معرّف بناية أو معرّف عقدة */
  function findStartNode(q) {
    q = String(q || '').trim().toLowerCase();
    if (!q) return null;
    const b = state.tenant.buildings.find((x) => x.slug === q || x.id === q || x.id === 'b-' + q);
    if (b) return b.entrance_node;
    if (state.graph.nodes.has(q)) return q;
    if (state.graph.nodes.has('n-' + q)) return 'n-' + q;
    return null;
  }

  function initStart(param) {
    let nodeId = param ? findStartNode(param) : null;
    let source = 'url';
    if (param && !nodeId) toast(tr('start_unknown'), true);
    if (!nodeId) {
      const gate = state.tenant.buildings.find((b) => b.category === 'gate');
      nodeId = gate ? gate.entrance_node : state.tenant.graph_nodes[0].id;
      source = 'default';
    }
    setStart({ nodeId, source });
    if (source === 'url' && !new URLSearchParams(location.search).get('to')) toast(tr('near_you', { place: nodeLabel(nodeId) }));
  }

  /** اسم نقطة البداية بلغة الواجهة الحالية (يُحسب عند العرض كي يتبدّل مع اللغة) */
  function startLabel() {
    const place = nodeLabel(state.start.nodeId);
    return state.start.source === 'gps' ? tr('live_near', { place }) : place;
  }
  function renderStartChip() { $('startChipText').textContent = tr('start_prefix', { place: startLabel() }); }

  function setStart({ nodeId, latlng, source }) {
    const n = state.graph.nodes.get(nodeId);
    state.start = { nodeId, latlng: latlng || { lat: n.lat, lng: n.lng }, source };
    state.view.setStartMarker([n.lat, n.lng]);
    renderStartChip();
    if (state.selectedId) { refreshRouteIfOn(); renderSheet(); }
  }

  /* ---------- حساب المسار ---------- */
  function computeRoute(bld) {
    const s = state.start;
    if (s.source === 'gps') {
      // أثناء التتبع الحي: المسار المتبقي المقصوص إن وُجد، وإلا أقصر مسار من الموقع الحي
      let pts;
      if (state.live && state.live.dest === bld.id) pts = state.live.pts;
      else { const g = Router.routeFromPoint(state.graph, s.latlng, bld.entrance_node); pts = g && g.pts; }
      if (!pts) return null;
      const d = Router.pathLength(pts);
      return { latlngs: pts, distance: d, seconds: Router.walkingSeconds(d) };
    }
    const r = Router.shortestPath(state.graph, s.nodeId, bld.entrance_node);
    if (!r) return null;
    const pts = r.path.map((id) => { const n = state.graph.nodes.get(id); return [n.lat, n.lng]; });
    return { latlngs: pts, distance: r.distance, seconds: Router.walkingSeconds(r.distance) };
  }

  function showRoute() {
    const bld = bldById(state.selectedId);
    if (!bld || !resolve(bld).features.routing) return;
    const r = computeRoute(bld);
    if (!r) return toast(tr('no_path_toast'), true);
    state.routeOn = true;
    state.live = state.start.source === 'gps' ? { dest: bld.id, pts: r.latlngs, off: 0, lastReroute: 0, arrived: false } : null;
    if (r.latlngs.length < 2 || r.distance < 1) { state.view.clearRoute(); toast(tr('already_here')); }
    else state.view.drawRoute(r.latlngs, sheetH());
    renderSheet();
  }

  const sheetOpen = () => $('sheet').classList.contains('is-open');
  /** الارتفاع المحجوب أسفل الخريطة: البطاقة إن كانت مفتوحة، وإلا الشريط المصغّر */
  const sheetH = () => (sheetOpen() ? $('sheet').offsetHeight : $('miniBar').classList.contains('is-open') ? $('miniBar').offsetHeight + 12 : 0);

  function hideRoute() { state.routeOn = false; state.live = null; state.view.clearRoute(); renderSheet(); }

  function refreshRouteIfOn() {
    if (!state.routeOn) return;
    const bld = bldById(state.selectedId);
    const r = bld && resolve(bld).features.routing ? computeRoute(bld) : null;
    if (r && r.latlngs.length > 1 && r.distance >= 1) {
      state.live = null;
      state.view.drawRoute(r.latlngs, sheetH());
    } else { state.routeOn = false; state.live = null; state.view.clearRoute(); }
  }

  /* ---------- البطاقة السفلية ---------- */
  function selectBuilding(id, roomId, opts) {
    const bld = bldById(id);
    if (!bld) return;
    const same = state.selectedId === id;
    if (!same) { state.routeOn = false; state.live = null; state.view.clearRoute(); }
    state.selectedId = id;
    state.roomId = roomId || null;
    state.view.setSelected(id);
    hideResults();
    openSheet();
    // إعادة فتح بناية عليها مسار نشط: لا نحرّك الخريطة كي يبقى المسار ظاهراً
    if (!(same && state.routeOn) && !(opts && opts.noFly)) state.view.flyTo([bld.location.lat, bld.location.lng], 18, sheetH());
    const hit = $('sheetBody').querySelector('.room.is-hit');
    if (hit) setTimeout(() => hit.scrollIntoView({ block: 'center', behavior: 'smooth' }), 380);
  }

  function openSheet() {
    if (!state.selectedId) return;
    renderSheet();
    $('sheet').classList.add('is-open');
    $('sheet').setAttribute('aria-hidden', 'false');
    renderMini();
  }

  /** إغلاق البطاقة: إن وُجد مسار أو GPS نشط تُصغَّر إلى الشريط السفلي ويبقى المسار، وإلا يُلغى الاختيار */
  function dismissSheet() {
    if (!state.selectedId || !sheetOpen()) return;
    if (state.routeOn || state.gpsId !== null) {
      $('sheet').classList.remove('is-open');
      $('sheet').setAttribute('aria-hidden', 'true');
      renderMini();
    } else deselect();
  }

  /** إلغاء كامل: يمسح الاختيار والمسار ويخفي البطاقة والشريط */
  function deselect() {
    state.selectedId = null; state.roomId = null; state.routeOn = false; state.live = null;
    state.view.clearRoute(); state.view.setSelected(null);
    $('sheet').classList.remove('is-open');
    $('sheet').setAttribute('aria-hidden', 'true');
    renderMini();
  }

  /** الشريط السفلي المصغّر: يظهر عند وجود مسار/GPS نشط والبطاقة مغلقة */
  function renderMini() {
    const bar = $('miniBar');
    const bld = bldById(state.selectedId);
    const show = !!bld && !sheetOpen() && (state.routeOn || state.gpsId !== null);
    bar.classList.toggle('is-open', show);
    bar.setAttribute('aria-hidden', String(!show));
    if (!show) return;
    const r = resolve(bld).features.routing ? computeRoute(bld) : null;
    const info = !r ? tr('mini_no_path') : r.distance < 1 ? tr('arrived')
      : I18n.distance(r.distance) + ' · ' + I18n.duration(r.seconds);
    bar.innerHTML = `<div class="mini__info"><b>${esc(T(bld.name))}</b><span>${esc(info)}</span></div>
      <button class="mini__btn" data-act="details" type="button">${esc(tr('details'))}</button>
      <button class="mini__btn mini__btn--danger" data-act="cancel" type="button">${esc(tr('cancel_route'))}</button>`;
  }

  function renderSheet() {
    const bld = bldById(state.selectedId);
    if (!bld) return;
    const f = resolve(bld).features;
    const route = f.routing ? computeRoute(bld) : null;

    let stats = '';
    if (f.routing) {
      if (!route) stats = `<div class="note note--warn">${esc(tr('note_nopath'))}</div>`;
      else if (route.distance < 1) stats = `<div class="note note--info">${esc(tr('note_here'))}</div>`;
      else stats = `<div class="stats">
        <div class="stat"><b>${esc(I18n.distance(route.distance))}</b><span>${esc(tr('dist_from', { place: startLabel() }))}</span></div>
        <div class="stat"><b>${esc(I18n.duration(route.seconds))}</b><span>${esc(tr('walking', { speed: Router.WALK_SPEED }))}</span></div></div>`;
    }

    let floors = '';
    if (f.indoor_floors && bld.floors.length) {
      floors = `<div class="floors"><h3>${esc(tr('floors_h'))}</h3>` + bld.floors.map((fl, i) => {
        const hasHit = fl.rooms.some((r) => r.id === state.roomId);
        const open = hasHit || (!state.roomId && i === 0);
        return `<details class="floor"${open ? ' open' : ''}><summary><span>${esc(T(fl.name))}</span><small>${esc(I18n.rooms(fl.rooms.length))}</small></summary>` +
          fl.rooms.map((r) => `<div class="room${r.id === state.roomId ? ' is-hit' : ''}" data-room="${esc(r.id)}">
            <div class="room__top"><span>${esc(T(r.name))}</span><span class="room__num">${esc(r.number)}</span></div>
            <p class="room__dir">🧭 ${esc(T(r.directions))}</p>
            ${r.image ? `<img src="${esc(r.image)}" alt="${esc(T(r.name))}" loading="lazy">` : ''}</div>`).join('') + '</details>';
      }).join('') + '</div>';
    }

    const canRoute = f.routing && route && route.distance >= 1;
    const isStartHere = state.start.nodeId === bld.entrance_node && state.start.source !== 'gps';
    $('sheetBody').innerHTML = `
      <div class="s-head">
        <div class="s-ico">${ICON[bld.category] || '📍'}</div>
        <div><h2 class="s-title">${esc(T(bld.name))}</h2>
          <div class="s-en" dir="${I18n.other() === 'ar' ? 'rtl' : 'ltr'}">${esc(bld.name[I18n.other()] || '')}</div></div>
      </div>
      ${stats}
      <div class="actions">
        <button class="btn btn--primary" data-act="${state.routeOn ? 'hide' : 'route'}" ${canRoute ? '' : 'disabled'}>${esc(state.routeOn ? tr('hide_route') : tr('show_route'))}</button>
        <button class="btn${gpsOn() ? ' is-on' : ''}" data-act="gps" ${f.routing ? '' : 'disabled'}>${esc(gpsOn() ? tr('gps_on') : tr('gps_off'))}</button>
      </div>
      ${f.routing && !isStartHere ? `<button class="link-btn" data-act="setstart">${esc(tr('set_start'))}</button>` : ''}
      ${floors}`;
    renderMini();
  }

  /* ---------- البحث ---------- */
  function buildItems() {
    const items = [];
    state.tenant.buildings.forEach((b) => {
      const fx = resolve(b);
      // البحث يطابق الاسمين العربي والإنجليزي معاً بغض النظر عن لغة الواجهة
      items.push({ type: 'b', bid: b.id, icon: ICON[b.category] || '📍', title: T(b.name), sub: tr('type_building'),
        hay: norm([b.name.ar, b.name.en, (b.tags || []).join(' '), 'بناية building'].join(' ')) });
      if (fx.features.indoor_floors) {
        b.floors.forEach((fl) => fl.rooms.forEach((r) => items.push({
          type: 'r', bid: b.id, rid: r.id, icon: '🚪', title: T(r.name),
          sub: tr('room_sub', { floor: T(fl.name), building: T(b.name), n: r.number }),
          hay: norm([r.name.ar, r.name.en, r.number, fl.name.ar, fl.name.en, b.name.ar, b.name.en].join(' '))
        })));
      }
    });
    return items;
  }

  function runSearch() {
    const q = norm($('searchInput').value);
    $('searchClear').hidden = !q;
    const all = buildItems();
    const tokens = q.split(' ').filter(Boolean);
    state.results = (tokens.length ? all.filter((it) => tokens.every((t) => it.hay.includes(t))) : all.filter((it) => it.type === 'b')).slice(0, 12);
    state.active = state.results.length ? 0 : -1;
    renderResults();
  }

  function renderResults() {
    const ul = $('searchResults');
    $('backdrop').hidden = false;
    ul.innerHTML = state.results.length
      ? state.results.map((it, i) => `<li role="option" data-i="${i}" class="${i === state.active ? 'is-active' : ''}">
          <span class="r-ico">${it.icon}</span><span class="r-main"><div class="r-title">${esc(it.title)}</div><div class="r-sub">${esc(it.sub)}</div></span></li>`).join('')
      : `<li class="r-empty">${esc(tr('no_results'))}</li>`;
    ul.hidden = false;
  }

  function hideResults() { $('searchResults').hidden = true; $('backdrop').hidden = true; }

  function pickResult(i) {
    const it = state.results[i];
    if (!it) return;
    $('searchInput').value = it.title;
    $('searchClear').hidden = false;
    $('searchInput').blur();
    selectBuilding(it.bid, it.rid);
  }

  /* ---------- GPS الحي (ملاحة أثناء المشي) ---------- */
  const gpsOn = () => state.gpsId !== null;

  /** يزامن زر التتبع الحي على الخريطة (حالته ونصه المترجم) */
  function syncGpsUI() { state.view.setLocateState(gpsOn(), tr(gpsOn() ? 'live_stop' : 'live_start')); }

  function toggleGps() {
    if (gpsOn()) return stopGps(true);
    if (!navigator.geolocation) return toast(tr('gps_unsupported'), true);
    state.gpsWarned = false;
    state.view.setNavMode(true); // ميل المنظور + تتبع الكاميرا + اتجاه الحركة للأمام
    state.gpsId = navigator.geolocation.watchPosition(onPosition, onGpsError, { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 });
    toast(tr('gps_locating'));
    syncGpsUI();
    if (state.selectedId) renderSheet(); else renderMini();
  }

  function stopGps(announce) {
    if (gpsOn()) navigator.geolocation.clearWatch(state.gpsId);
    state.gpsId = null; state.live = null;
    state.view.setNavMode(false);
    state.view.clearUserLocation();
    syncGpsUI();
    if (announce) toast(tr('gps_stopped'));
    if (state.selectedId) renderSheet();
  }

  function onPosition(pos) {
    const ll = { lat: pos.coords.latitude, lng: pos.coords.longitude };
    if (!state.view.inBounds(ll, 0.15)) {
      if (!state.gpsWarned) { toast(tr('gps_outside'), true); state.gpsWarned = true; }
      return;
    }
    state.gpsWarned = false;
    state.view.setUserLocation([ll.lat, ll.lng], pos.coords.accuracy);
    const near = Router.nearestNode(state.graph, ll);
    if (!near) return;
    state.start = { nodeId: near.node.id, latlng: ll, source: 'gps' };
    state.view.setStartMarker([near.node.lat, near.node.lng]);
    renderStartChip();
    liveStep(ll, pos.coords.accuracy);
    state.view.followUser([ll.lat, ll.lng], headingFor(pos, ll), sheetH());
  }

  /** اتجاه الحركة: coords.heading عند المشي الفعلي، وإلا اتجاه المسار القادم (~15م أمام المستخدم)؛ null = أبقِ الاتجاه الحالي */
  function headingFor(pos, ll) {
    const h = pos.coords.heading;
    if (typeof h === 'number' && !isNaN(h) && pos.coords.speed > 0.7) return h;
    if (state.routeOn && state.live && state.live.pts.length > 1) {
      const ahead = Router.pointAlong(state.live.pts, 15);
      if (Router.haversine(ll, ahead) > 3) return Router.bearing(ll, ahead);
    }
    return null;
  }

  /**
   * خطوة ملاحة لكل قراءة GPS: قصّ المسار المتبقي (الجزء الذي مشاه المستخدم يختفي) وتحديث المسافة والوقت،
   * وإن ابتعد أكثر من REROUTE_M عن المسار (قراءتان متتاليتان) يُعاد حساب المسار من موقعه الحالي.
   */
  function liveStep(ll, acc) {
    const bld = bldById(state.selectedId);
    if (!bld || !resolve(bld).features.routing) { state.live = null; return; }
    if (state.routeOn) {
      let live = state.live && state.live.dest === bld.id ? state.live : null;
      let rerouted = false;
      if (live) {
        const sn = Router.snapToPath(live.pts, ll);
        if (!sn || sn.dist <= REROUTE_M) {
          live.off = 0;
          if (sn) live.pts = [[sn.point.lat, sn.point.lng]].concat(live.pts.slice(sn.index + 1));
        } else if (!(acc > MAX_ACC_M)) {
          live.off++;
          if (live.off >= 2 && Date.now() - live.lastReroute > REROUTE_GAP_MS) rerouted = true;
        }
      }
      if (!live || rerouted) {
        const g = Router.routeFromPoint(state.graph, ll, bld.entrance_node);
        if (g) {
          state.live = live = { dest: bld.id, pts: g.pts, off: 0, lastReroute: rerouted ? Date.now() : 0, arrived: false };
          if (rerouted) toast(tr('rerouted'), false, 2200);
        }
      }
      if (live) {
        const d = Router.pathLength(live.pts);
        if (d >= 1 && live.pts.length > 1) state.view.drawRoute(live.pts, sheetH(), true); else state.view.clearRoute();
        if (d < ARRIVE_M && !live.arrived) { live.arrived = true; toast(tr('live_arrived')); }
        else if (d >= ARRIVE_M * 2) live.arrived = false;
      }
    }
    updateLiveStats();
  }

  /** يحدّث أرقام المسافة والوقت في البطاقة/الشريط دون إعادة رسم البطاقة (كي لا تنطوي الطوابق المفتوحة) */
  function updateLiveStats() {
    const bld = bldById(state.selectedId);
    if (!bld) return;
    if (sheetOpen()) {
      const r = resolve(bld).features.routing ? computeRoute(bld) : null;
      const bs = $('sheetBody').querySelectorAll('.stat b');
      if (r && r.distance >= 1 && bs.length === 2) {
        bs[0].textContent = I18n.distance(r.distance);
        bs[1].textContent = I18n.duration(r.seconds);
        $('sheetBody').querySelector('.stat span').textContent = tr('dist_from', { place: startLabel() });
      } else renderSheet();
    }
    renderMini();
  }

  function onGpsError(err) {
    const msg = err.code === 1 ? tr('gps_denied') : tr('gps_fail');
    toast(msg, true);
    stopGps(false);
  }

  /* ---------- الخطة التجريبية ---------- */
  function syncPlanButtons() {
    document.querySelectorAll('.demo__opt').forEach((b) => b.classList.toggle('is-on', b.dataset.plan === state.plan));
  }

  function setPlan(plan) {
    if (plan === state.plan) return;
    state.plan = plan;
    syncPlanButtons();
    state.view.renderBuildings(state.tenant.buildings, resolve, I18n.lang);
    state.view.setSelected(state.selectedId);
    if (state.selectedId) {
      const bld = bldById(state.selectedId);
      if (!resolve(bld).features.routing) { state.routeOn = false; state.view.clearRoute(); if (state.gpsId !== null) stopGps(false); }
      renderSheet();
    }
    if (!$('searchResults').hidden) runSearch();
  }

  /** تبديل اللغة AR ⇄ EN: يحفظ الاختيار ويعيد رسم كل ما يعتمد على اللغة دون إعادة تحميل */
  function setLanguage(lang) {
    I18n.set(lang, true);
    I18n.apply();
    const u = new URL(location.href);
    if (u.searchParams.has('lang')) { u.searchParams.set('lang', I18n.lang); history.replaceState(null, '', u); }
    applyIdentity(state.tenant, state.tenantId);
    renderStartChip();
    state.view.refreshLayerLabels();
    syncGpsUI();
    state.view.renderBuildings(state.tenant.buildings, resolve, I18n.lang);
    state.view.setSelected(state.selectedId);
    if (state.selectedId) renderSheet();
    renderMini();
    if (!$('searchResults').hidden) runSearch();
    $('toast').hidden = true;
  }

  /** مقبض السحب: السحب للأسفل يصغّر البطاقة */
  function bindDrag() {
    const grip = $('sheetGrip'), sheet = $('sheet');
    let y0 = null, dy = 0, t0 = 0;
    grip.addEventListener('pointerdown', (e) => {
      y0 = e.clientY; dy = 0; t0 = e.timeStamp;
      grip.setPointerCapture(e.pointerId);
      sheet.style.transition = 'none';
    });
    grip.addEventListener('pointermove', (e) => {
      if (y0 === null) return;
      dy = Math.max(0, e.clientY - y0);
      sheet.style.transform = `translateY(${dy}px)`;
    });
    const end = (e) => {
      if (y0 === null) return;
      const velocity = dy / Math.max(1, e.timeStamp - t0);
      const go = dy > 90 || (dy > 30 && velocity > 0.5);
      y0 = null;
      if (go) dismissSheet();           // الصنف يتغيّر والانتقال يكمل من موضع السحب
      sheet.style.transition = '';
      sheet.style.transform = '';
    };
    grip.addEventListener('pointerup', end);
    grip.addEventListener('pointercancel', end);
    grip.addEventListener('click', () => { if (dy < 5) dismissSheet(); });
  }

  /* ---------- الأحداث ---------- */
  function bindUI() {
    const input = $('searchInput');
    input.addEventListener('focus', runSearch);
    input.addEventListener('input', runSearch);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!state.results.length) return;
        state.active = (state.active + (e.key === 'ArrowDown' ? 1 : -1) + state.results.length) % state.results.length;
        renderResults();
      } else if (e.key === 'Enter') { e.preventDefault(); pickResult(Math.max(state.active, 0)); }
      else if (e.key === 'Escape') { hideResults(); input.blur(); }
    });
    $('searchResults').addEventListener('mousedown', (e) => {
      const li = e.target.closest('li[data-i]');
      if (li) { e.preventDefault(); pickResult(+li.dataset.i); }
    });
    $('searchClear').addEventListener('click', () => { input.value = ''; runSearch(); input.focus(); });
    document.addEventListener('pointerdown', (e) => { if (!e.target.closest('.search')) hideResults(); });

    document.querySelectorAll('.demo__opt').forEach((b) => b.addEventListener('click', () => setPlan(b.dataset.plan)));
    $('langBtn').addEventListener('click', () => setLanguage(I18n.other()));
    $('startChip').addEventListener('click', () => state.view.flyTo([state.start.latlng.lat, state.start.latlng.lng], 18));
    $('sheetClose').addEventListener('click', dismissSheet);
    $('backdrop').addEventListener('pointerdown', (e) => { e.preventDefault(); hideResults(); input.blur(); });

    $('miniBar').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      if (btn.dataset.act === 'details') openSheet();
      else if (btn.dataset.act === 'cancel') { deselect(); toast(tr('route_cancelled')); }
    });
    bindDrag();

    $('sheetBody').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-act]');
      if (!btn || btn.disabled) return;
      const act = btn.dataset.act;
      if (act === 'route') showRoute();
      else if (act === 'hide') hideRoute();
      else if (act === 'gps') toggleGps();
      else if (act === 'setstart') {
        const bld = bldById(state.selectedId);
        if (state.gpsId !== null) stopGps(false);
        setStart({ nodeId: bld.entrance_node, source: 'building' });
        toast(tr('start_set', { name: T(bld.name) }));
      }
    });
  }

  window.addEventListener('offline', () => toast(tr('offline'), true));
  window.addEventListener('online', () => toast(tr('online')));

  init();
})();
