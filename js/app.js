/* app.js — منطق الواجهة: التحميل، البحث، البطاقة السفلية، الميزات، GPS */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ICON = { gate: '🚪', college: '🎓', library: '📚', service: '☕' };
  const LANG = 'ar';
  const DEFAULT_TENANT = 'uok-demo';
  const PLANS = ['per_college', 'campus_wide'];

  const state = {
    tenant: null, plan: 'per_college', graph: null, view: null,
    start: null,          // {nodeId, latlng, label, source: 'default'|'url'|'building'|'gps'}
    selectedId: null, roomId: null, routeOn: false,
    gpsId: null, gpsWarned: false,
    results: [], active: -1
  };

  const T = (o) => (o && (o[LANG] || o.ar)) || '';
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
    toast('هذا حد الحرم الجامعي', false, 2200);
  }

  /* ---------- التحميل ---------- */
  async function init() {
    const params = new URLSearchParams(location.search);
    const tenantId = params.get('tenant') || DEFAULT_TENANT;
    if (!/^[a-z0-9-]+$/.test(tenantId)) return showFatal('معرّف الجامعة في الرابط غير صالح.');
    state.tenantId = tenantId;

    try {
      const res = await fetch(`data/tenants/${tenantId}.json`, { cache: 'no-cache' });
      if (res.status === 404) return showFatal(`الجامعة «${tenantId}» غير موجودة.`);
      if (!res.ok) throw new Error(res.status);
      state.tenant = await res.json();
    } catch (e) {
      return showFatal('تعذّر تحميل بيانات الجامعة. تحقق من الاتصال، أو شغّل المشروع عبر خادم محلي (راجع README).');
    }

    const t = state.tenant;
    const planParam = params.get('plan');
    state.plan = PLANS.includes(planParam) ? planParam : (PLANS.includes(t.info.university_plan) ? t.info.university_plan : 'per_college');
    applyIdentity(t, tenantId);

    state.graph = Router.buildGraph(t.graph_nodes, t.graph_edges);
    state.view = new MapView('map', t, {
      onBuildingClick: (id) => selectBuilding(id),
      onMapClick: () => { hideResults(); dismissSheet(); },
      onBoundary: boundaryToast
    });
    state.view.renderBuildings(t.buildings, resolve, LANG);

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
    $('searchInput').placeholder = `ابحث في ${name}…`;

    const brand = $('brand');
    brand.title = name;
    brand.textContent = '';
    if (info.logo && /^[\w./-]+$/.test(info.logo)) {
      const img = new Image();
      img.alt = name;
      img.onload = () => brand.replaceChildren(img);
      img.src = info.logo;
    }
    if (!brand.firstChild) brand.textContent = [...name][0] || '🎓';

    // manifest خاص بكل جامعة: عند التثبيت يفتح التطبيق على جامعتها
    try {
      const abs = (p) => new URL(p, location.href).href;
      const manifest = {
        name: `${name} — UniMap`, short_name: name.length > 14 ? name.slice(0, 13) + '…' : name,
        id: abs(`./?tenant=${tenantId}`), start_url: abs(`./?tenant=${tenantId}`), scope: abs('./'),
        display: 'standalone', orientation: 'portrait', dir: 'rtl', lang: 'ar',
        background_color: '#0b1020', theme_color: '#0b1020',
        icons: [192, 512].flatMap((s) => [
          { src: abs(`assets/icons/icon-${s}.png`), sizes: `${s}x${s}`, type: 'image/png', purpose: 'any' },
          { src: abs(`assets/icons/icon-${s}.png`), sizes: `${s}x${s}`, type: 'image/png', purpose: 'maskable' }
        ])
      };
      const url = URL.createObjectURL(new Blob([JSON.stringify(manifest)], { type: 'application/manifest+json' }));
      document.querySelector('link[rel=manifest]').setAttribute('href', url);
    } catch (e) { /* يبقى manifest.json الثابت */ }
  }

  /** شاشة خطأ كاملة مع رابط للجامعة الافتراضية */
  function showFatal(msg) {
    const d = document.createElement('div');
    d.className = 'fatal glass';
    const p = document.createElement('p'); p.textContent = msg;
    const a = document.createElement('a'); a.href = './'; a.textContent = 'فتح الجامعة الافتراضية';
    d.append(p, a);
    document.body.append(d);
  }

  /** ?to=<slug>: يحدد الوجهة ويرسم المسار ويفتح البطاقة تلقائياً (QR للفعاليات/الامتحانات) */
  function initDestination(param) {
    if (!param) return;
    const q = param.trim().toLowerCase();
    const bld = state.tenant.buildings.find((b) => b.slug === q || b.id === q || b.id === 'b-' + q);
    if (!bld) return toast('لم يتم التعرف على الوجهة في الرابط', true);
    selectBuilding(bld.id, null, { noFly: true });
    showRoute();
    toast(`${state.start.source === 'url' ? 'أنت الآن قرب: ' + state.start.label + ' · ' : ''}الوجهة: ${T(bld.name)}`);
  }

  /* ---------- نقطة البداية ---------- */
  function nodeLabel(nodeId) {
    const b = state.tenant.buildings.find((x) => x.entrance_node === nodeId);
    if (b) return T(b.name);
    const n = state.graph.nodes.get(nodeId);
    return (n && n.label) || nodeId;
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
    if (param && !nodeId) toast('لم يتم التعرف على نقطة البداية في الرابط، سنبدأ من البوابة الرئيسية', true);
    if (!nodeId) {
      const gate = state.tenant.buildings.find((b) => b.category === 'gate');
      nodeId = gate ? gate.entrance_node : state.tenant.graph_nodes[0].id;
      source = 'default';
    }
    setStart({ nodeId, source });
    if (source === 'url' && !new URLSearchParams(location.search).get('to')) toast(`أنت الآن قرب: ${nodeLabel(nodeId)}`);
  }

  function setStart({ nodeId, latlng, label, source }) {
    const n = state.graph.nodes.get(nodeId);
    state.start = { nodeId, latlng: latlng || { lat: n.lat, lng: n.lng }, label: label || nodeLabel(nodeId), source };
    state.view.setStartMarker(source === 'gps' ? [n.lat, n.lng] : [n.lat, n.lng]);
    $('startChipText').textContent = 'البداية: ' + state.start.label;
    if (state.selectedId) { refreshRouteIfOn(); renderSheet(); }
  }

  /* ---------- حساب المسار ---------- */
  function computeRoute(bld) {
    const s = state.start;
    const r = Router.shortestPath(state.graph, s.nodeId, bld.entrance_node);
    if (!r) return null;
    const pts = r.path.map((id) => { const n = state.graph.nodes.get(id); return [n.lat, n.lng]; });
    let distance = r.distance;
    if (s.source === 'gps') {
      const n0 = state.graph.nodes.get(s.nodeId);
      distance += Router.haversine(s.latlng, n0);
      pts.unshift([s.latlng.lat, s.latlng.lng]);
    }
    return { latlngs: pts, distance, seconds: Router.walkingSeconds(distance) };
  }

  function showRoute() {
    const bld = bldById(state.selectedId);
    if (!bld || !resolve(bld).features.routing) return;
    const r = computeRoute(bld);
    if (!r) return toast('لا يوجد مسار مشي متاح إلى هذه الوجهة', true);
    state.routeOn = true;
    if (r.latlngs.length < 2 || r.distance < 1) { state.view.clearRoute(); toast('أنت عند هذه البناية بالفعل'); }
    else state.view.drawRoute(r.latlngs, sheetH());
    renderSheet();
  }

  const sheetOpen = () => $('sheet').classList.contains('is-open');
  /** الارتفاع المحجوب أسفل الخريطة: البطاقة إن كانت مفتوحة، وإلا الشريط المصغّر */
  const sheetH = () => (sheetOpen() ? $('sheet').offsetHeight : $('miniBar').classList.contains('is-open') ? $('miniBar').offsetHeight + 12 : 0);

  function hideRoute() { state.routeOn = false; state.view.clearRoute(); renderSheet(); }

  function refreshRouteIfOn() {
    if (!state.routeOn) return;
    const bld = bldById(state.selectedId);
    const r = bld && resolve(bld).features.routing ? computeRoute(bld) : null;
    if (r && r.latlngs.length > 1 && r.distance >= 1) {
      // أثناء التتبع الحي لا نعيد ضبط تقريب الخريطة
      if (state.start.source === 'gps') state.view.routeLayer.clearLayers(), drawLive(r.latlngs);
      else state.view.drawRoute(r.latlngs, sheetH());
    } else { state.routeOn = false; state.view.clearRoute(); }
  }

  function drawLive(latlngs) {
    const z = state.view.map.getZoom(), c = state.view.map.getCenter();
    state.view.drawRoute(latlngs, sheetH());
    state.view.map.setView(c, z, { animate: false });
  }

  /* ---------- البطاقة السفلية ---------- */
  function selectBuilding(id, roomId, opts) {
    const bld = bldById(id);
    if (!bld) return;
    const same = state.selectedId === id;
    if (!same) { state.routeOn = false; state.view.clearRoute(); }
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
    state.selectedId = null; state.roomId = null; state.routeOn = false;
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
    const info = !r ? 'لا يوجد مسار متاح' : r.distance < 1 ? 'وصلت إلى الوجهة 👋'
      : Router.formatDistance(r.distance) + ' · ' + Router.formatDuration(r.seconds);
    bar.innerHTML = `<div class="mini__info"><b>${esc(T(bld.name))}</b><span>${esc(info)}</span></div>
      <button class="mini__btn" data-act="details" type="button">التفاصيل</button>
      <button class="mini__btn mini__btn--danger" data-act="cancel" type="button">إلغاء المسار</button>`;
  }

  function renderSheet() {
    const bld = bldById(state.selectedId);
    if (!bld) return;
    const fx = resolve(bld);
    const f = fx.features;
    const route = f.routing ? computeRoute(bld) : null;
    const gpsOn = state.gpsId !== null;

    let stats = '';
    if (f.routing) {
      if (!route) stats = '<div class="note note--warn">لا يوجد مسار مشي متاح إلى هذه الوجهة.</div>';
      else if (route.distance < 1) stats = '<div class="note note--info">أنت عند هذه البناية الآن 👋</div>';
      else stats = `<div class="stats">
        <div class="stat"><b>${Router.formatDistance(route.distance)}</b><span>المسافة من: ${esc(state.start.label)}</span></div>
        <div class="stat"><b>${Router.formatDuration(route.seconds)}</b><span>مشياً (${Router.WALK_SPEED} م/ث)</span></div></div>`;
    }

    let notes = '';
    if (fx.locked) {
      notes += '<div class="note note--locked">🔒 الميزات الإضافية لهذه البناية غير مفعّلة حالياً. التوجيه إليها متاح دائماً.</div>';
    } else if (fx.expired) {
      notes += `<div class="note note--warn">⏳ انتهى اشتراك هذه البناية بتاريخ ${esc(bld.expires_at)}، لذلك تعمل حالياً بالميزات الأساسية (التوجيه فقط).</div>`;
    } else if (!f.indoor_floors && bld.floors.length) {
      notes += '<div class="note note--info">ℹ️ تفاصيل الطوابق والقاعات وإرشادات الوصول متاحة للبنايات المشتركة.</div>';
    }

    let floors = '';
    if (f.indoor_floors && bld.floors.length) {
      floors = '<div class="floors"><h3>الطوابق والقاعات</h3>' + bld.floors.map((fl, i) => {
        const hasHit = fl.rooms.some((r) => r.id === state.roomId);
        const open = hasHit || (!state.roomId && i === 0);
        return `<details class="floor"${open ? ' open' : ''}><summary><span>${esc(T(fl.name))}</span><small>${fl.rooms.length} قاعات</small></summary>` +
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
          <div class="s-en">${esc(bld.name.en || '')}</div>
          <span class="badge badge--${fx.tone}">${esc(fx.label)}</span></div>
      </div>
      ${stats}
      <div class="actions">
        <button class="btn btn--primary" data-act="${state.routeOn ? 'hide' : 'route'}" ${canRoute ? '' : 'disabled'}>${state.routeOn ? 'إخفاء المسار' : 'عرض المسار'}</button>
        <button class="btn${gpsOn ? ' is-on' : ''}" data-act="gps" ${f.routing ? '' : 'disabled'}>${gpsOn ? '● إيقاف التتبع الحي' : 'تتبع موقعي الحي (GPS)'}</button>
      </div>
      ${f.routing && !isStartHere ? '<button class="link-btn" data-act="setstart">📍 اجعل هذه البناية نقطة البداية</button>' : ''}
      ${notes}${floors}`;
    renderMini();
  }

  /* ---------- البحث ---------- */
  function buildItems() {
    const items = [];
    state.tenant.buildings.forEach((b) => {
      const fx = resolve(b);
      items.push({ type: 'b', bid: b.id, icon: ICON[b.category] || '📍', title: T(b.name), sub: 'بناية',
        hay: norm([b.name.ar, b.name.en, (b.tags || []).join(' '), 'بناية'].join(' ')) });
      if (fx.features.indoor_floors) {
        b.floors.forEach((fl) => fl.rooms.forEach((r) => items.push({
          type: 'r', bid: b.id, rid: r.id, icon: '🚪', title: T(r.name),
          sub: `${T(fl.name)} · ${T(b.name)} · رقم ${r.number}`,
          hay: norm([r.name.ar, r.name.en, r.number, fl.name.ar, b.name.ar, b.name.en].join(' '))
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
      : '<li class="r-empty">لا توجد نتائج مطابقة</li>';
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

  /* ---------- GPS الحي ---------- */
  function toggleGps() {
    if (state.gpsId !== null) return stopGps(true);
    if (!navigator.geolocation) return toast('المتصفح لا يدعم تحديد الموقع', true);
    state.gpsWarned = false;
    state.gpsId = navigator.geolocation.watchPosition(onPosition, onGpsError, { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
    toast('جارٍ تحديد موقعك…');
    renderSheet();
  }

  function stopGps(announce) {
    if (state.gpsId !== null) navigator.geolocation.clearWatch(state.gpsId);
    state.gpsId = null;
    state.view.clearUserLocation();
    if (announce) toast('تم إيقاف التتبع الحي');
    if (state.selectedId) renderSheet();
  }

  function onPosition(pos) {
    const ll = { lat: pos.coords.latitude, lng: pos.coords.longitude };
    if (!state.view.inBounds(ll, 0.15)) {
      if (!state.gpsWarned) { toast('أنت خارج حدود الحرم الجامعي حالياً، سيبقى التوجيه من نقطة البداية الحالية', true); state.gpsWarned = true; }
      return;
    }
    state.gpsWarned = false;
    state.view.setUserLocation([ll.lat, ll.lng], pos.coords.accuracy);
    const near = Router.nearestNode(state.graph, ll);
    if (near) setStart({ nodeId: near.node.id, latlng: ll, label: 'موقعك الحي (قرب ' + nodeLabel(near.node.id) + ')', source: 'gps' });
  }

  function onGpsError(err) {
    const msg = err.code === 1 ? 'تم رفض إذن الموقع. فعّله من إعدادات المتصفح.' : 'تعذّر تحديد موقعك حالياً.';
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
    state.view.renderBuildings(state.tenant.buildings, resolve, LANG);
    state.view.setSelected(state.selectedId);
    if (state.selectedId) {
      const bld = bldById(state.selectedId);
      if (!resolve(bld).features.routing) { state.routeOn = false; state.view.clearRoute(); if (state.gpsId !== null) stopGps(false); }
      renderSheet();
    }
    if (!$('searchResults').hidden) runSearch();
    toast(plan === 'campus_wide' ? 'خطة الحرم الكامل: كل الميزات مفعّلة للجميع ✨' : 'خطة حسب الكلية: الميزات حسب اشتراك كل بناية');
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
    $('startChip').addEventListener('click', () => state.view.flyTo([state.start.latlng.lat, state.start.latlng.lng], 18));
    $('sheetClose').addEventListener('click', dismissSheet);
    $('backdrop').addEventListener('pointerdown', (e) => { e.preventDefault(); hideResults(); input.blur(); });

    $('miniBar').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      if (btn.dataset.act === 'details') openSheet();
      else if (btn.dataset.act === 'cancel') { deselect(); toast('تم إلغاء المسار'); }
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
        toast(`تم تحديد نقطة البداية: ${T(bld.name)}`);
      }
    });
  }

  window.addEventListener('offline', () => toast('أنت غير متصل — تعمل الخريطة من الذاكرة المحفوظة', true));
  window.addEventListener('online', () => toast('عاد الاتصال بالإنترنت'));

  init();
})();
