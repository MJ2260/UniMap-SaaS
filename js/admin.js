/* admin.js — لوحة الإدارة: تعديل الخطة/الاشتراكات/الميزات، التصدير كـ JSON، ومولّد QR.
 * لا يوجد خادم: العمل على نسخة في الذاكرة + مسودة في localStorage، والنتيجة تُصدَّر كملف.
 */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const EDITABLE = ['indoor_floors', 'announcements', 'links', 'staff_directory', 'events'];
  const FEATURE_LABEL = { indoor_floors: 'الطوابق والقاعات', announcements: 'الإعلانات', links: 'الروابط', staff_directory: 'دليل الكادر', events: 'الفعاليات' };
  const STATUS = [['active', 'active — مشتركة'], ['free', 'free — مجانية'], ['locked', 'locked — الميزات الإضافية مقفلة']];
  const DEFAULT_TENANT = 'uok-demo';
  const nm = (o) => (o && (o.ar || o.en)) || '';

  const state = { id: null, original: null, data: null, registry: [] };

  /* ---------- أدوات ---------- */
  let toastTimer;
  function toast(msg, ms) {
    const el = $('toast');
    el.textContent = msg; el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, ms || 3000);
  }
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const draftKey = (id) => 'unimap-admin-draft:' + id;
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* التخزين غير متاح */ } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { /* */ } }
  };

  /** الحقول القابلة للتعديل فقط في بناية (للمقارنة مع الأصل) */
  function editable(b) {
    const f = {};
    EDITABLE.forEach((k) => { f[k] = !!(b.features && b.features[k]); });
    return JSON.stringify({ s: b.subscription_status, e: b.expires_at || null, f });
  }

  function dirtyCount() {
    let n = state.data.info.university_plan !== state.original.info.university_plan ? 1 : 0;
    state.data.buildings.forEach((b, i) => { if (editable(b) !== editable(state.original.buildings[i])) n++; });
    return n;
  }

  /* ---------- التحميل ---------- */
  async function loadRegistry() {
    try {
      const r = await fetch('data/tenants/index.json', { cache: 'no-cache' });
      if (!r.ok) throw new Error(r.status);
      state.registry = (await r.json()).tenants || [];
    } catch (e) {
      state.registry = [{ id: DEFAULT_TENANT, name: DEFAULT_TENANT }, { id: 'demo-private', name: 'demo-private' }];
    }
  }

  async function loadTenant(id) {
    if (!/^[a-z0-9-]+$/.test(id)) return toast('معرّف الجامعة غير صالح');
    let data;
    try {
      const r = await fetch(`data/tenants/${id}.json`, { cache: 'no-cache' });
      if (!r.ok) throw new Error(r.status);
      data = await r.json();
    } catch (e) { return toast('تعذّر تحميل الجامعة «' + id + '» (شغّل المشروع عبر خادم محلي)'); }

    state.id = id;
    state.original = data;
    state.data = clone(data);
    // استرجاع المسودة إن وُجدت ومطابقة لبنية الملف
    $('draftNotice').hidden = true;
    const raw = store.get(draftKey(id));
    if (raw) {
      try {
        const d = JSON.parse(raw);
        if (d.buildings && d.buildings.length === data.buildings.length && d.buildings.every((b, i) => b.id === data.buildings[i].id)) {
          state.data = d;
          if (dirtyCount()) $('draftNotice').hidden = false;
        }
      } catch (e) { store.del(draftKey(id)); }
    }
    history.replaceState(null, '', '?tenant=' + id);
    applyIdentity();
    renderAll();
  }

  function applyIdentity() {
    const info = state.data.info;
    const color = info.accent_color || info.primary_color;
    if (/^#[0-9a-f]{3,8}$/i.test(color || '')) document.documentElement.style.setProperty('--accent', color);
    $('tenantName').textContent = nm(info.name);
    $('brand').textContent = [...nm(info.name)][0] || 'U';
    $('tenantSelect').value = state.id;
    $('targetFile').textContent = `data/tenants/${state.id}.json`;
    document.title = `لوحة الإدارة — ${nm(info.name)}`;
  }

  /* ---------- العرض ---------- */
  function renderAll() {
    renderPlan();
    renderBuildings();
    renderQrOptions();
    refreshMeta();
    renderQr();
  }

  function renderPlan() {
    document.querySelectorAll('.seg__opt').forEach((b) => b.classList.toggle('is-on', b.dataset.plan === state.data.info.university_plan));
    $('planBanner').hidden = state.data.info.university_plan !== 'campus_wide';
  }

  function renderBuildings() {
    $('buildings').innerHTML = state.data.buildings.map((b, i) => `
      <article class="card" data-i="${i}">
        <div class="card__head">
          <div><h3>${esc(nm(b.name))}</h3><small>${esc(b.slug)} · ${esc(b.id)}</small></div>
          <span class="tag" data-role="tag"></span>
        </div>
        <div class="row2">
          <label class="field"><span>حالة الاشتراك</span>
            <select data-role="status">${STATUS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label>
          <label class="field"><span>ينتهي في (فارغ = بلا انتهاء)</span>
            <input type="date" data-role="expires"></label>
        </div>
        <div class="feat" data-role="feat">
          <label class="sw sw--fixed"><span>التوجيه الخارجي (routing)</span><span>مجاني دائماً ✓</span></label>
          ${EDITABLE.map((k) => `<label class="sw"><span>${FEATURE_LABEL[k]} <code>${k}</code></span><input type="checkbox" data-feature="${k}"></label>`).join('')}
        </div>
        <p class="hint" data-role="hint"></p>
      </article>`).join('');
    document.querySelectorAll('.card').forEach((card) => {
      const b = state.data.buildings[+card.dataset.i];
      card.querySelector('[data-role=status]').value = b.subscription_status;
      card.querySelector('[data-role=expires]').value = b.expires_at || '';
      card.querySelectorAll('[data-feature]').forEach((c) => { c.checked = !!(b.features && b.features[c.dataset.feature]); });
      refreshCard(card);
    });
  }

  /** يحدّث الشارة والتلميح وحالة التعطيل بدون إعادة بناء الحقول (كي لا يفقد المستخدم التركيز) */
  function refreshCard(card) {
    const b = state.data.buildings[+card.dataset.i];
    // الحالة بحسب الاشتراك المحفوظ (وليس خطة الحرم) لتوضيح ما سيحدث عند العودة لـ per_college
    const own = Features.resolve(b, 'per_college');
    const tag = card.querySelector('[data-role=tag]');
    tag.className = 'tag tag--' + (own.tone || 'free');
    tag.textContent = own.label;
    const isActive = b.subscription_status === 'active';
    card.querySelector('[data-role=feat]').classList.toggle('is-off', !isActive);
    card.querySelectorAll('[data-feature]').forEach((c) => { c.disabled = !isActive; });
    card.querySelector('[data-role=expires]').disabled = !isActive;
    card.classList.toggle('is-dirty', editable(b) !== editable(state.original.buildings[+card.dataset.i]));
    const hint = card.querySelector('[data-role=hint]');
    if (state.data.info.university_plan === 'campus_wide') hint.textContent = '⚡ خطة «كل الحرم»: كل الميزات مفعّلة فعلياً الآن.';
    else if (own.expired) hint.textContent = '⏳ الاشتراك منتهٍ: يعمل كـ free (التوجيه فقط) حتى يُجدَّد.';
    else if (!isActive) hint.textContent = 'الميزات الإضافية تُطبَّق فقط عند الحالة active.';
    else hint.textContent = '';
  }

  function refreshMeta() {
    const n = dirtyCount();
    const pill = $('dirtyCount');
    pill.hidden = n === 0;
    pill.textContent = n + ' تعديل غير مُصدَّر';
  }

  function persistDraft() {
    if (dirtyCount()) store.set(draftKey(state.id), JSON.stringify(state.data));
    else store.del(draftKey(state.id));
  }

  /* ---------- التعديل ---------- */
  function onBuildingChange(e) {
    const card = e.target.closest('.card');
    if (!card) return;
    const b = state.data.buildings[+card.dataset.i];
    const t = e.target;
    b.features = b.features || {};
    if (t.dataset.role === 'status') {
      b.subscription_status = t.value;
      // عند التحويل إلى active دون أي ميزة مفعّلة نفعّل الكل كبداية مريحة
      if (t.value === 'active' && !EDITABLE.some((k) => b.features[k])) {
        EDITABLE.forEach((k) => { b.features[k] = true; });
        card.querySelectorAll('[data-feature]').forEach((c) => { c.checked = true; });
      }
    } else if (t.dataset.role === 'expires') {
      b.expires_at = t.value || null;
    } else if (t.dataset.feature) {
      b.features[t.dataset.feature] = t.checked;
    } else return;
    refreshCard(card);
    refreshMeta();
    persistDraft();
  }

  function setPlan(plan) {
    state.data.info.university_plan = plan;
    renderPlan();
    document.querySelectorAll('.card').forEach(refreshCard);
    refreshMeta();
    persistDraft();
  }

  function resetEdits() {
    if (!dirtyCount() && $('draftNotice').hidden) return toast('لا توجد تعديلات للتراجع عنها');
    if (!confirm('سيتم التخلص من كل التعديلات غير المُصدَّرة لهذه الجامعة. متابعة؟')) return;
    store.del(draftKey(state.id));
    state.data = clone(state.original);
    $('draftNotice').hidden = true;
    renderAll();
    toast('تم التراجع عن التعديلات');
  }

  /* ---------- التصدير ---------- */
  function exportJson() {
    const out = clone(state.data);
    const problems = [];
    out.buildings.forEach((b) => {
      b.features = Object.assign({ routing: true }, b.features, { routing: true }); // التوجيه مجاني دائماً
      EDITABLE.forEach((k) => { b.features[k] = !!b.features[k]; });
      b.expires_at = b.expires_at || null;
      if (b.subscription_status === 'active' && b.expires_at && Features.isExpired(b)) problems.push(nm(b.name));
    });
    const blob = new Blob([JSON.stringify(out, null, 2) + '\n'], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = state.id + '.json';
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast(`تم التصدير: ${state.id}.json — استبدل به data/tenants/${state.id}.json` + (problems.length ? ` (تنبيه: اشتراك منتهٍ لـ ${problems.join('، ')})` : ''), 6000);
  }

  /* ---------- مولّد QR ---------- */
  function renderQrOptions(keep) {
    const bs = state.data.buildings;
    const prevStart = keep ? $('qrStart').value : '';
    const prevTo = keep ? $('qrTo').value : '';
    const opt = (b) => `<option value="${esc(b.slug)}">${esc(nm(b.name))} (${esc(b.slug)})</option>`;
    $('qrStart').innerHTML = '<option value="">— بدون (يبدأ من البوابة الافتراضية)</option>' + bs.map(opt).join('');
    $('qrTo').innerHTML = '<option value="">— بدون وجهة (يفتح الخريطة فقط)</option>' + bs.map(opt).join('');
    const gate = bs.find((b) => b.category === 'gate');
    $('qrStart').value = prevStart || (gate ? gate.slug : '');
    $('qrTo').value = prevTo;
    if (!$('qrBase').value) $('qrBase').value = new URL('./', location.href).href;
  }

  function qrUrl() {
    let base = $('qrBase').value.trim() || new URL('./', location.href).href;
    if (!/^https?:\/\//i.test(base)) base = 'https://' + base;
    const u = new URL(base);
    u.searchParams.set('tenant', state.id);
    if ($('qrStart').value) u.searchParams.set('start', $('qrStart').value);
    if ($('qrTo').value) u.searchParams.set('to', $('qrTo').value);
    return u.href;
  }

  const hexToRgb = (h) => { h = h.replace('#', ''); if (h.length === 3) h = [...h].map((c) => c + c).join(''); const n = parseInt(h.slice(0, 6), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const mixHex = (h, t) => { const [r, g, b] = hexToRgb(h); const m = (v) => Math.round(v + (255 - v) * t); return `rgb(${m(r)},${m(g)},${m(b)})`; };

  function fitText(ctx, text, maxW, size, weight) {
    let s = size;
    do { ctx.font = `${weight} ${s}px Cairo, sans-serif`; s -= 2; } while (ctx.measureText(text).width > maxW && s > 20);
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  let qrToken = 0;
  async function renderQr() {
    const token = ++qrToken;
    const url = qrUrl();
    $('qrUrl').value = url;
    const startB = state.data.buildings.find((b) => b.slug === $('qrStart').value);
    const toB = state.data.buildings.find((b) => b.slug === $('qrTo').value);
    const warn = $('qrWarn');
    warn.hidden = true;
    if (startB && toB && startB === toB) { warn.textContent = 'نقطة البداية والوجهة نفس المكان؛ سيظهر للمستخدم أنه وصل بالفعل.'; warn.hidden = false; }
    if (/localhost|127\.0\.0\.1/.test(url)) { warn.textContent = 'الرابط يشير إلى localhost وسيعمل على جهازك فقط. اكتب عنوان الموقع الحقيقي قبل الطباعة.'; warn.hidden = false; }

    if (!window.qrcode) { warn.textContent = 'تعذّر تحميل مكتبة الباركود (تحقق من الاتصال بالإنترنت).'; warn.hidden = false; return; }
    try { await Promise.all([document.fonts.load('800 60px Cairo'), document.fonts.load('600 30px Cairo')]); } catch (e) { /* خط احتياطي */ }
    if (token !== qrToken) return; // طلب أحدث بدأ
    const qr = qrcode(0, 'H'); // 0 = اختيار الحجم تلقائياً، H = أعلى تصحيح أخطاء
    qr.addData(url);
    qr.make();

    const info = state.data.info;
    const accent = /^#[0-9a-f]{3,8}$/i.test(info.accent_color || info.primary_color || '') ? (info.accent_color || info.primary_color) : '#1a73e8';
    const accent2 = mixHex(accent, 0.55);
    const cv = $('qrCanvas'), ctx = cv.getContext('2d'), W = cv.width, H = cv.height;
    ctx.direction = 'rtl'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';

    // الخلفية
    let g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#0f1730'); g.addColorStop(1, '#070a16');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    g = ctx.createRadialGradient(W * 0.85, 0, 0, W * 0.85, 0, 900); g.addColorStop(0, `rgba(${hexToRgb(accent).join(',')},0.53)`); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    g = ctx.createLinearGradient(0, 0, W, 0); g.addColorStop(0, accent); g.addColorStop(1, accent2);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, 22);

    // اسم الجامعة
    ctx.fillStyle = '#eef2ff'; fitText(ctx, nm(info.name), W - 160, 64, 800); ctx.fillText(nm(info.name), W / 2, 150);
    ctx.fillStyle = '#9aa6c7'; ctx.font = '600 32px Cairo, sans-serif'; ctx.fillText('خريطة وتوجيه الحرم الجامعي', W / 2, 212);

    // لوحة الباركود
    const px = 140, py = 290, ps = 960;
    g = ctx.createLinearGradient(px, py, px + ps, py + ps); g.addColorStop(0, accent); g.addColorStop(1, accent2);
    roundRect(ctx, px - 12, py - 12, ps + 24, ps + 24, 64); ctx.fillStyle = g; ctx.fill();
    roundRect(ctx, px, py, ps, ps, 54); ctx.fillStyle = '#ffffff'; ctx.fill();
    // الوحدات تُرسم مباشرة بخلايا بعدد صحيح من البكسلات (حواف حادة) مع هامش أبيض ≥ 4 وحدات
    const n = qr.getModuleCount(), cell = Math.floor(ps / (n + 8)), total = cell * n;
    const ox = px + Math.floor((ps - total) / 2), oy = py + Math.floor((ps - total) / 2);
    ctx.fillStyle = '#0b1020';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) ctx.fillRect(ox + c * cell, oy + r * cell, cell, cell);

    // اسم المكان
    const place = toB ? nm(toB.name) : startB ? nm(startB.name) : nm(info.name);
    const label = toB ? 'الوجهة' : startB ? 'أنت هنا' : '';
    if (label) { ctx.fillStyle = accent2; ctx.font = '700 34px Cairo, sans-serif'; ctx.fillText(label, W / 2, 1368); }
    ctx.fillStyle = '#ffffff'; fitText(ctx, place, W - 160, 84, 800); ctx.fillText(place, W / 2, 1462);
    if (toB && startB) { ctx.fillStyle = '#9aa6c7'; fitText(ctx, 'ابدأ من: ' + nm(startB.name), W - 200, 38, 600); ctx.fillText('ابدأ من: ' + nm(startB.name), W / 2, 1536); }

    // التذييل
    ctx.fillStyle = '#eef2ff'; ctx.font = '700 38px Cairo, sans-serif'; ctx.fillText('امسح الرمز بكاميرا الجوال لفتح الخريطة', W / 2, 1640);
    ctx.fillStyle = accent2; ctx.font = '800 30px Cairo, sans-serif'; ctx.fillText('UniMap', W / 2, 1700);
  }

  function downloadPng() {
    $('qrCanvas').toBlob((blob) => {
      if (!blob) return toast('تعذّر إنشاء الصورة');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = ['unimap-qr', state.id, $('qrStart').value || 'default', $('qrTo').value ? 'to-' + $('qrTo').value : ''].filter(Boolean).join('-') + '.png';
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      toast('تم تحميل الملصق (PNG بدقة عالية)');
    }, 'image/png');
  }

  /* ---------- طباعة حرارية 80mm ---------- */
  /** QR أسود على أبيض بوحدات صحيحة البكسل (الطابعات الحرارية 203dpi: عرض 72mm ≈ 576 نقطة) → data URL */
  function thermalQrDataUrl(url) {
    const qr = qrcode(0, 'Q'); // Q: تصحيح كافٍ مع وحدات أكبر (أوضح للمسح على الورق الحراري)
    qr.addData(url); qr.make();
    const n = qr.getModuleCount(), cell = Math.max(4, Math.floor(480 / (n + 8))), size = cell * (n + 8);
    const cv = document.createElement('canvas'); cv.width = cv.height = size;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = '#000';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) ctx.fillRect((c + 4) * cell, (r + 4) * cell, cell, cell);
    return cv.toDataURL('image/png');
  }

  function printThermal() {
    if (!window.qrcode) return toast('تعذّر تحميل مكتبة الباركود (تحقق من الاتصال بالإنترنت).');
    const copies = Math.min(100, Math.max(1, parseInt($('thCopies').value, 10) || 1));
    const url = qrUrl();
    const info = state.data.info;
    const startB = state.data.buildings.find((b) => b.slug === $('qrStart').value);
    const toB = state.data.buildings.find((b) => b.slug === $('qrTo').value);
    const place = startB ? nm(startB.name) : nm(info.name);
    const initial = esc([...nm(info.name)][0] || 'U');
    const logo = info.logo && /^[\w./-]+$/.test(info.logo) ? `<img class="rc__logo" src="${esc(info.logo)}" alt="">` : `<div class="rc__logo rc__logo--txt">${initial}</div>`;
    const one = `<div class="rc">
      ${logo}
      <div class="rc__uni">${esc(nm(info.name))}</div>
      <img class="rc__qr" src="${thermalQrDataUrl(url)}" alt="QR">
      <div class="rc__lbl">${startB ? 'أنت هنا' : ''}</div>
      <div class="rc__place">${esc(place)}</div>
      ${toB ? `<div class="rc__to">الوجهة: ${esc(nm(toB.name))}</div>` : ''}
      <div class="rc__txt">امسح الرمز لتحديد موقعك والتوجيه 3D</div>
      <div class="rc__brand">UniMap</div>
    </div>`;
    $('thermal').innerHTML = one.repeat(copies);
    // شعار لا يتحمّل (404): حرف الجامعة الأول بدلاً منه
    $('thermal').querySelectorAll('img.rc__logo').forEach((im) => im.addEventListener('error', () => { const d = document.createElement('div'); d.className = 'rc__logo rc__logo--txt'; d.textContent = [...nm(info.name)][0] || 'U'; im.replaceWith(d); }));
    document.body.classList.add('printing-thermal');
    const done = () => { document.body.classList.remove('printing-thermal'); $('thermal').innerHTML = ''; window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    // ننتظر تحميل الصور (الشعار) لحظة قبل فتح نافذة الطباعة
    const imgs = [...$('thermal').querySelectorAll('img')];
    Promise.all(imgs.map((im) => im.complete ? 0 : new Promise((r) => { im.onload = im.onerror = r; }))).then(() => setTimeout(() => window.print(), 50));
  }

  async function copyUrl() {
    try { await navigator.clipboard.writeText($('qrUrl').value); toast('تم نسخ الرابط'); }
    catch (e) { $('qrUrl').select(); toast('حدّد الرابط وانسخه يدوياً (Ctrl+C)'); }
  }

  /* ---------- الأحداث والتشغيل ---------- */
  function bind() {
    $('buildings').addEventListener('change', onBuildingChange);
    document.querySelectorAll('.seg__opt').forEach((b) => b.addEventListener('click', () => setPlan(b.dataset.plan)));
    $('btnExport').addEventListener('click', exportJson);
    $('btnReset').addEventListener('click', resetEdits);
    $('btnPng').addEventListener('click', downloadPng);
    $('btnThermal').addEventListener('click', printThermal);
    $('btnCopy').addEventListener('click', copyUrl);
    ['qrStart', 'qrTo'].forEach((id) => $(id).addEventListener('change', renderQr));
    let t;
    $('qrBase').addEventListener('input', () => { clearTimeout(t); t = setTimeout(renderQr, 250); });
    $('tenantSelect').addEventListener('change', (e) => {
      if (dirtyCount() && !confirm('لديك تعديلات غير مُصدَّرة (محفوظة كمسودة في هذا المتصفح). التبديل لجامعة أخرى؟')) { e.target.value = state.id; return; }
      loadTenant(e.target.value);
    });
    window.addEventListener('beforeunload', (e) => { if (state.data && dirtyCount()) { e.preventDefault(); e.returnValue = ''; } });
  }

  async function init() {
    await loadRegistry();
    const want = new URLSearchParams(location.search).get('tenant') || DEFAULT_TENANT;
    const ids = state.registry.map((t) => t.id);
    if (!ids.includes(want) && /^[a-z0-9-]+$/.test(want)) state.registry.push({ id: want, name: want });
    $('tenantSelect').innerHTML = state.registry.map((t) => `<option value="${esc(t.id)}">${esc(t.name || t.id)}</option>`).join('');
    bind();
    await loadTenant(want);
  }

  init();
})();
