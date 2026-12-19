/* map.js — طبقة الخريطة (MapLibre GL JS): الإعداد، العلامات، المسار، الموقع الحي، وضع الملاحة المنظوري.
 * واجهة MapView ثابتة (أماكن الإحداثيات [lat,lng] والتقريب بمقياس Leaflet القديم: التقريب هنا = ماب‌لايب + 1)
 * كي لا يتغيّر app.js. البلاط raster (داكن + Esri World Imagery). */
(function (global) {
  'use strict';

  const CATEGORY_ICON = { gate: '🚪', college: '🎓', library: '📚', service: '☕', cafeteria: '☕', dorm: '🛏️', parking: '🅿️', admin: '🏛️', club: '🎭', mosque: '🕌', landmark: '🌊', facility: '🏢' }; // أيقونة كل تصنيف (category) في ملف الجامعة

  /* مقياس التقريب: بلاط 256px في MapLibre يعطي زوماً أقل بواحد من Leaflet لنفس المشهد؛ نحافظ على أرقام Leaflet خارج هذا الملف */
  const toMl = (z) => z - 1;
  const toL = (z) => z + 1;

  /* مزوّدو بلاط الوضع الداكن.
   * osm_dark: بلاط OpenStreetMap يُقلَب لونه داخل WebGL (raster-brightness-min/max عكسيان) — بلا مفتاح؛ للتجربة فقط،
   *           وللإنتاج يلزم مزوّد بلاط مرخّص (راجع DECISIONS_LOG.md).
   * carto: CartoDB Dark Matter — يتطلب مفتاح API حالياً. */
  const TILE_PROVIDERS = {
    carto: {
      tiles: ['a', 'b', 'c', 'd'].map((s) => `https://${s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png`), invert: false,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OSM</a> &copy; <a href="https://carto.com/attributions">CARTO</a>'
    },
    osm_dark: {
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], invert: true,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
    }
  };
  // قلب الألوان + تدوير اللون + تقليل التشبّع (يعادل فلتر CSS القديم: invert hue-rotate brightness saturate)
  const DARK_PAINT = { 'raster-brightness-min': 0.8, 'raster-brightness-max': 0.12, 'raster-hue-rotate': 195, 'raster-saturation': -0.45, 'raster-contrast': -0.05 };

  /* الطبقات الأساسية التي يبدّل بينها الطالب: dark وsatellite (Esri World Imagery). الإسناد إلزامي حسب شروط Esri.
   * أبعد تقريب أصلي للبلاط 18 افتراضياً (في حرم كربلاء المستوى 19 غير متوفر: Esri يعيد بلاطة «Map data not yet available»)؛ فوقه يُكبَّر. يُضبط لكل جامعة بـ info.satellite_max_zoom. */
  const BASES = ['dark', 'satellite'];
  const SATELLITE = {
    tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
    attribution: 'Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community'
  };

  /* وضع الملاحة المنظوري */
  const NAV = { pitch: 55, zoom: 18.5, pauseMs: 8000, userAt: 0.68 /* موضع المستخدم من أعلى المنطقة المرئية عند الميل */ };

  const SVG_OPEN = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
  const LOCATE_ICON = SVG_OPEN + '<circle cx="12" cy="12" r="3.2"/><circle cx="12" cy="12" r="7.5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>';
  const BASE_ICON = {
    satellite: SVG_OPEN + '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.8 3 2.8 15 0 18M12 3c-2.8 3-2.8 15 0 18"/></svg>',
    dark: SVG_OPEN + '<path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/></svg>'
  };
  // بوصلة: الإبرة الحمراء تشير للشمال وتدور عكس اتجاه الخريطة
  const COMPASS_ICON = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M12 2.5 16 12H8z" fill="#ff5b5b"/><path d="M12 21.5 8 12h8z" fill="currentColor" opacity="0.75"/><circle cx="12" cy="12" r="1.6" fill="#0b1020"/></svg>';
  const TILT_ICON = '<span class="tilt-ico" aria-hidden="true">3D</span>';

  const ZOOM_IN = '+', ZOOM_OUT = '−';

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  /* لون متغيّر CSS كسلسلة #hex/rgb يفهمها MapLibre (المتغيّر قد يكون color-mix(...))؛ الـ canvas يحلّه إلى sRGB */
  const cssVar = (n, d) => {
    const v = (getComputedStyle(document.documentElement).getPropertyValue(n) || '').trim();
    if (!v) return d;
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.fillStyle = '#010203'; ctx.fillStyle = v;
    const out = ctx.fillStyle;
    return out === '#010203' || !/^(#|rgb)/.test(out) ? d : out;
  };
  const reduceMotion = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const lngLat = (p) => [p[1], p[0]];
  const emptyFC = () => ({ type: 'FeatureCollection', features: [] });

  /** دائرة دقة الموقع كمضلع GeoJSON (نصف القطر بالأمتار) */
  function circlePolygon(lat, lng, r) {
    const pts = [], n = 48, dLat = r / 111320, dLng = r / (111320 * Math.cos(lat * Math.PI / 180));
    for (let i = 0; i <= n; i++) { const a = (i / n) * 2 * Math.PI; pts.push([lng + dLng * Math.cos(a), lat + dLat * Math.sin(a)]); }
    return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [pts] } };
  }

  /** تسلسل نمط الخط المتقطع المتحرك (وحدات = عرض الخط): يُحرَّك دورياً لإيهام الحركة على المسار */
  function dashSequence(d, g, steps) {
    const seq = [], half = steps >> 1;
    for (let i = 0; i < half; i++) { const s = (d * i) / half; seq.push(s === 0 ? [d, g] : [s, g, d - s]); }
    for (let i = 0; i < steps - half; i++) { const s = (g * i) / (steps - half); seq.push([0, s || 0.0001, d, g - s]); }
    return seq;
  }
  const DASHES = dashSequence(1.3, 2.3, 12);

  class MapView {
    /**
     * @param {string} elId  معرّف عنصر الخريطة
     * @param {Object} tenant بيانات الجامعة
     * @param {{onBuildingClick:Function, onMapClick:Function, onBoundary:Function, initialBase:string}} handlers
     */
    constructor(elId, tenant, handlers) {
      this.tenant = tenant;
      this.handlers = handlers;
      this.markers = new Map();
      this.selectedId = null;
      this.loaded = false;
      this._pending = {};
      // حالة وضع الملاحة
      this.navMode = false; this.tilt = true; this.headingUp = true; this._navFresh = false; this._pauseUntil = 0;

      const b = tenant.bounds;
      this.bounds = { s: b.southwest.lat, w: b.southwest.lng, n: b.northeast.lat, e: b.northeast.lng };
      const mb = this._padded(0.6);

      const pick = new URLSearchParams(location.search).get('tiles') || (tenant.info && tenant.info.tile_provider) || 'osm_dark';
      this.prov = TILE_PROVIDERS[pick] || TILE_PROVIDERS.osm_dark;
      this.base = BASES.includes(handlers.initialBase) ? handlers.initialBase : 'dark';

      // الخريطة مقفولة على حدود الجامعة
      this.map = new maplibregl.Map({
        container: elId,
        style: this._buildStyle(),
        center: [b.center.lng, b.center.lat],
        zoom: toMl(b.default_zoom),
        maxZoom: toMl(22), // التكبير يستمر فوق 19 بتكبير بلاط المستوى الأصلي
        maxPitch: 65,
        maxBounds: [[mb.w, mb.s], [mb.e, mb.n]], // هامش يسمح بإزاحة الخريطة فوق البطاقة السفلية
        renderWorldCopies: false,
        attributionControl: false,
        fadeDuration: 150
      });
      if (/[?&]debug=1/.test(location.search)) global.__map = this.map; // للفحص اليدوي فقط
      this.map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
      this._ctl = document.createElement('div');
      this._ctl.className = 'map-ctl';
      this.map.getContainer().appendChild(this._ctl);
      this._addZoomControl();

      // أصغر تقريب = المستوى الذي تظهر عنده حدود الجامعة كاملة فقط (يُعاد حسابه عند تغيّر حجم الشاشة)
      this._fitMinZoom();
      this.map.on('resize', () => this._fitMinZoom());

      this.map.on('click', () => this.handlers.onMapClick && this.handlers.onMapClick());
      // أي تفاعل يدوي مع الخريطة يوقف تتبع الكاميرا للمستخدم مؤقتاً
      ['dragstart', 'zoomstart', 'rotatestart', 'pitchstart'].forEach((ev) => this.map.on(ev, (e) => { if (e.originalEvent) this._pauseUntil = Date.now() + NAV.pauseMs; }));
      this.map.on('rotate', () => this._syncNav());
      this.map.on('pitch', () => this._syncNav());
      this._watchBoundary();

      this.map.on('load', () => {
        this.loaded = true;
        Object.keys(this._pending).forEach((id) => this._setData(id, this._pending[id]));
        this._pending = {};
        this._applyBase();
        this._applyBldFilter();
        if (this._want3D) this._set3D(true);
        if (this._routeOn) this._startDash();
      });
    }

    /* ---------- أدوات الحدود ---------- */
    _padded(p) {
      const dLat = (this.bounds.n - this.bounds.s) * p, dLng = (this.bounds.e - this.bounds.w) * p;
      return { s: this.bounds.s - dLat, n: this.bounds.n + dLat, w: this.bounds.w - dLng, e: this.bounds.e + dLng };
    }

    /** هل النقطة داخل حدود الحرم (مع هامش نسبي)؟ */
    inBounds(latlng, pad) {
      const b = this._padded(pad || 0);
      return latlng.lat >= b.s && latlng.lat <= b.n && latlng.lng >= b.w && latlng.lng <= b.e;
    }

    /** minZoom تلقائي: حدود الجامعة كاملة داخل الشاشة، دون تصغير أكثر من اللازم */
    _fitMinZoom() {
      const p = this._padded(0.05);
      const cam = this.map.cameraForBounds([[p.w, p.s], [p.e, p.n]], { bearing: 0 });
      if (!cam) return;
      this.map.setMinZoom(cam.zoom);
      if (this.map.getZoom() < cam.zoom) this.map.setZoom(cam.zoom);
    }

    /** يُبلغ onBoundary عندما يحاول المستخدم سحب الخريطة خارج maxBounds */
    _watchBoundary() {
      const mb = this._padded(0.6);
      this.map.on('drag', () => {
        const v = this.map.getBounds();
        const spanX = v.getEast() - v.getWest(), spanY = v.getNorth() - v.getSouth();
        const epsX = spanX * 0.004, epsY = spanY * 0.004;
        // المحور يُفحص فقط إن كانت الحدود أكبر من الشاشة عليه (وإلا لا يمكن السحب أصلاً)
        const hitX = mb.e - mb.w > spanX && (v.getWest() <= mb.w + epsX || v.getEast() >= mb.e - epsX);
        const hitY = mb.n - mb.s > spanY && (v.getSouth() <= mb.s + epsY || v.getNorth() >= mb.n - epsY);
        if ((hitX || hitY) && this.handlers.onBoundary) this.handlers.onBoundary();
      });
    }

    /* ---------- النمط (المصادر والطبقات) ---------- */
    _buildStyle() {
      const b = this.tenant.bounds, sw = { lat: b.southwest.lat, lng: b.southwest.lng }, ne = { lat: b.northeast.lat, lng: b.northeast.lng };
      // Campus Spotlight: 4 طبقات تعتيم متراكبة، فتحة كل واحدة أكبر من السابقة (≈0.72 في الأطراف). شكل الفتحة: bounds.polygon أو مستطيل
      const base = Array.isArray(b.polygon) && b.polygon.length >= 3 ? b.polygon : [[ne.lat, sw.lng], [ne.lat, ne.lng], [sw.lat, ne.lng], [sw.lat, sw.lng]];
      const c = { lat: (this.bounds.s + this.bounds.n) / 2, lng: (this.bounds.w + this.bounds.e) / 2 };
      const ring = (s) => base.map((p) => [c.lng + (p[1] - c.lng) * s, c.lat + (p[0] - c.lat) * s]);
      const close = (r) => r.concat([r[0]]);
      const world = [[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]];
      const mask = { type: 'FeatureCollection', features: [1, 1.12, 1.3, 1.6].map((s, i) => ({ type: 'Feature', properties: { k: i }, geometry: { type: 'Polygon', coordinates: [world, close(ring(s))] } })) };
      const outline = { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: close(ring(1)) } }] };
      const nodes = new Map(this.tenant.graph_nodes.map((n) => [n.id, n]));
      const walk = { type: 'FeatureCollection', features: [] };
      this.tenant.graph_edges.forEach((e) => {
        const a = nodes.get(e.from), d = nodes.get(e.to);
        if (a && d) walk.features.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[a.lng, a.lat], [d.lng, d.lat]] } });
      });
      const visible = (k) => ({ visibility: this.base === k ? 'visible' : 'none' });
      const line = { 'line-cap': 'round', 'line-join': 'round' };
      return {
        version: 8,
        sources: {
          dark: { type: 'raster', tiles: this.prov.tiles, tileSize: 256, maxzoom: 19, attribution: this.prov.attribution },
          satellite: { type: 'raster', tiles: SATELLITE.tiles, tileSize: 256, maxzoom: (this.tenant.info && this.tenant.info.satellite_max_zoom) || 18, attribution: SATELLITE.attribution },
          mask: { type: 'geojson', data: mask }, outline: { type: 'geojson', data: outline }, walk: { type: 'geojson', data: walk },
          acc: { type: 'geojson', data: emptyFC() }, route: { type: 'geojson', data: emptyFC() },
          bld: { type: 'geojson', data: this._footprintsFC() }
        },
        // إضاءة خفيفة من جهة الجنوب الغربي تُبرز جوانب المجسّمات وتظلّل الأخرى
        light: { anchor: 'viewport', color: '#dbe8ff', intensity: 0.42, position: [1.2, 215, 38] },
        layers: [
          { id: 'bg', type: 'background', paint: { 'background-color': cssVar('--bg', '#0b1020') } },
          { id: 'base-dark', type: 'raster', source: 'dark', layout: visible('dark'), paint: this.prov.invert ? DARK_PAINT : {} },
          { id: 'base-satellite', type: 'raster', source: 'satellite', layout: visible('satellite') },
          ...[0, 1, 2, 3].map((i) => ({ id: 'mask-' + i, type: 'fill', source: 'mask', filter: ['==', ['get', 'k'], i], paint: { 'fill-color': '#02040a', 'fill-opacity': 0.27, 'fill-antialias': false } })),
          { id: 'walk', type: 'line', source: 'walk', layout: line, paint: { 'line-color': '#ffffff', 'line-opacity': 0.14, 'line-width': 4 } },
          { id: 'outline', type: 'line', source: 'outline', paint: { 'line-color': '#6cb2ff', 'line-opacity': 0.55, 'line-width': 1.5, 'line-dasharray': [2.7, 4.7] } },
          // مجسّمات البنايات (تظهر في وضع 3D فقط؛ الارتفاع مضروب بـ _k0..1 للنمو السلس). الوجهة والبداية بلون مميّز
          { id: 'bld-3d', type: 'fill-extrusion', source: 'bld', layout: { visibility: 'none' }, paint: {
            'fill-extrusion-color': ['case', ['==', ['get', 'sel'], 1], '#4da3ff', ['==', ['get', 'start'], 1], '#3ddc97',
              ['interpolate', ['linear'], ['get', 'h'], 4, '#1f2a3d', 30, '#2c3e55']],
            'fill-extrusion-height': 0, 'fill-extrusion-base': 0, 'fill-extrusion-opacity': 0.88, 'fill-extrusion-vertical-gradient': true } },
          { id: 'bld-sel', type: 'line', source: 'bld', filter: ['==', ['get', 'sel'], 1], paint: { 'line-color': '#9fd0ff', 'line-width': 3, 'line-blur': 1.5, 'line-opacity': 0.9 } },
          { id: 'acc-fill', type: 'fill', source: 'acc', paint: { 'fill-color': '#4da3ff', 'fill-opacity': 0.1 } },
          { id: 'acc-line', type: 'line', source: 'acc', paint: { 'line-color': '#4da3ff', 'line-width': 1 } },
          { id: 'route-glow', type: 'line', source: 'route', layout: line, paint: { 'line-color': '#6cb2ff', 'line-opacity': 0.28, 'line-width': 12, 'line-blur': 3 } },
          { id: 'route-line', type: 'line', source: 'route', layout: line, paint: { 'line-color': '#6cb2ff', 'line-width': 5, 'line-dasharray': DASHES[0] } }
        ]
      };
    }

    /** بصمات البنايات كـ GeoJSON: h = ارتفاع OSM أو 10م افتراضياً، sel/start لتمييز الوجهة ونقطة البداية */
    _footprintsFC() {
      const fps = (this.tenant && this.tenant.footprints) || [];
      return { type: 'FeatureCollection', features: fps.filter((f) => f.ring && f.ring.length >= 4).map((f) => ({
        type: 'Feature',
        properties: { h: f.h > 0 ? f.h : 10, min: f.min || 0, sel: f.bid && f.bid === this.selectedId ? 1 : 0, start: f.bid && f.bid === this.startBuildingId && f.bid !== this.selectedId ? 1 : 0 },
        geometry: { type: 'Polygon', coordinates: [f.ring.map((p) => [p[1], p[0]])] }
      })) };
    }
    /** مع مسار نشط: مجسّمات البداية والوجهة فقط (لا تحجب المسار)؛ بلا مسار: كل المجسّمات. من لا بصمة له (بوابة/كراج) يُتجاهل */
    _applyBldFilter() {
      if (!this.loaded) return;
      const on = !!this._routeOn;
      if (this._bldFiltered === on) return;
      this._bldFiltered = on;
      this.map.setFilter('bld-3d', on ? ['any', ['==', ['get', 'sel'], 1], ['==', ['get', 'start'], 1]] : null);
    }
    _refreshFootprints() { this._setData('bld', this._footprintsFC()); }

    /** إظهار/إخفاء الارتفاعات بنمو سلس (0 ← 1 خلال 450ms)؛ عند 0 تُخفى الطبقة */
    _set3D(on) {
      this._want3D = !!on;
      if (!this.loaded) return;
      const m = this.map, to = on ? 1 : 0;
      if (this._k === undefined) this._k = 0;
      cancelAnimationFrame(this._kRaf);
      if (on) m.setLayoutProperty('bld-3d', 'visibility', 'visible');
      const from = this._k, t0 = performance.now(), D = 450;
      const step = (t) => {
        const p = Math.min(1, (t - t0) / D), e = p * p * (3 - 2 * p);
        this._k = from + (to - from) * e;
        m.setPaintProperty('bld-3d', 'fill-extrusion-height', ['*', ['get', 'h'], this._k]);
        m.setPaintProperty('bld-3d', 'fill-extrusion-base', ['*', ['get', 'min'], this._k]);
        if (p < 1) this._kRaf = requestAnimationFrame(step);
        else if (!on) m.setLayoutProperty('bld-3d', 'visibility', 'none');
      };
      this._kRaf = requestAnimationFrame(step);
    }
    _sync3D() { this._set3D(this.navMode && this.tilt); }

    _setData(id, data) {
      const s = this.loaded && this.map.getSource(id);
      if (s) s.setData(data); else this._pending[id] = data;
    }

    /** يطبّق الطبقة الأساسية وألوان المسار/الحدّ حسب الطبقة (وضوح فوق صور القمر الصناعي) واللون المميّز للجامعة */
    _applyBase() {
      if (!this.loaded) return;
      const m = this.map, sat = this.base === 'satellite', accent = cssVar('--accent-2', '#6cb2ff');
      BASES.forEach((k) => m.setLayoutProperty('base-' + k, 'visibility', k === this.base ? 'visible' : 'none'));
      m.setPaintProperty('route-glow', 'line-color', sat ? '#050a18' : accent);
      m.setPaintProperty('route-glow', 'line-opacity', sat ? 0.7 : 0.28);
      m.setPaintProperty('route-glow', 'line-width', sat ? 14 : 12);
      m.setPaintProperty('route-glow', 'line-blur', sat ? 0 : 3);
      m.setPaintProperty('route-line', 'line-color', sat ? '#ffffff' : accent);
      m.setPaintProperty('outline', 'line-color', sat ? '#ffffff' : accent);
      m.setPaintProperty('outline', 'line-opacity', sat ? 0.9 : 0.55);
      m.setPaintProperty('outline', 'line-width', sat ? 2 : 1.5);
      m.setPaintProperty('bg', 'background-color', cssVar('--bg', '#0b1020'));
    }

    /** يبدّل الطبقة الأساسية (dark | satellite) ويضع class على الخريطة كي يضبط CSS وضوح العلامات */
    setBase(name) {
      if (!BASES.includes(name)) return;
      this.base = name;
      const el = this.map.getContainer();
      BASES.forEach((k) => el.classList.toggle('base-' + k, k === name));
      this._applyBase();
      this._syncLayerControl();
    }

    /* ---------- أزرار التحكم (عمود واحد بنفس الحجم والمحاذاة) ---------- */
    _tool(cls) {
      const box = document.createElement('div');
      box.className = cls + ' glass';
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'layer-sw__btn';
      box.appendChild(btn); this._ctl.appendChild(box);
      return { box, btn };
    }

    _addZoomControl() {
      const box = document.createElement('div');
      box.className = 'zoom-sw glass';
      [['+', ZOOM_IN, 'Zoom in', () => this.map.zoomIn()], ['-', ZOOM_OUT, 'Zoom out', () => this.map.zoomOut()]].forEach(([, txt, label, fn]) => {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'zoom-sw__btn'; b.textContent = txt; b.setAttribute('aria-label', label); b.title = label;
        b.addEventListener('click', fn); box.appendChild(b);
      });
      this._ctl.appendChild(box);
    }

    /**
     * زر تبديل الطبقة: أيقونة واحدة مدمجة؛ ضغطة واحدة تبدّل dark ⇄ satellite، والأيقونة تُظهر الطبقة التالية.
     * @param {(key:string)=>string} label  يعيد نصاً مترجماً (من i18n): layer_to_satellite | layer_to_dark
     * @param {(name:string)=>void} onChange يُستدعى بعد التبديل (للحفظ)
     */
    addLayerSwitcher(label, onChange) {
      this._layerLabel = label;
      const { box, btn } = this._tool('layer-sw');
      btn.addEventListener('click', () => { const next = this.base === 'dark' ? 'satellite' : 'dark'; this.setBase(next); if (onChange) onChange(next); });
      this._layerBox = box; this._layerBtn = btn;
      this._syncLayerControl();
    }

    /** زر التتبع الحي: يشغّل/يوقف GPS. الحالة والنص يُحدَّثان بـ setLocateState */
    addLocateControl(onClick) {
      const { box, btn } = this._tool('layer-sw locate-sw');
      btn.innerHTML = LOCATE_ICON;
      btn.addEventListener('click', () => onClick());
      this._locateBox = box; this._locateBtn = btn;
    }

    setLocateState(on, text) {
      if (!this._locateBtn) return;
      this._locateBox.classList.toggle('is-live', !!on);
      this._locateBtn.setAttribute('aria-pressed', String(!!on));
      this._locateBtn.setAttribute('aria-label', text);
      this._locateBtn.title = text;
    }

    /** زرّا البوصلة (إعادة الشمال/اتجاه الحركة) والمنظور 3D. label(key) نص مترجم من i18n */
    addNavControls(label) {
      this._navLabel = label;
      const c = this._tool('layer-sw compass-sw');
      c.btn.innerHTML = '<span class="compass-ico">' + COMPASS_ICON + '</span>';
      c.btn.addEventListener('click', () => {
        if (this.navMode && !this.headingUp) { this.headingUp = true; this._pauseUntil = 0; } // العودة لاتجاه الحركة للأمام
        else { this.headingUp = false; this.map.easeTo({ bearing: 0, duration: 500 }); }
        this._syncNav();
      });
      this._compassBox = c.box; this._compassBtn = c.btn;
      const t = this._tool('layer-sw tilt-sw');
      t.btn.innerHTML = TILT_ICON;
      t.btn.addEventListener('click', () => {
        this.tilt = !this.tilt;
        this.map.easeTo({ pitch: this.tilt ? NAV.pitch : 0, duration: 600 });
        if (this.tilt) this._pauseUntil = 0;
        this._sync3D();
        this._syncNav();
      });
      this._tiltBox = t.box; this._tiltBtn = t.btn;
      this._syncNav();
    }

    refreshLayerLabels() { this._syncLayerControl(); this._syncNav(); }

    _syncLayerControl() {
      if (!this._layerBtn) return;
      const next = this.base === 'dark' ? 'satellite' : 'dark';
      const text = this._layerLabel('layer_to_' + next);
      this._layerBtn.innerHTML = BASE_ICON[next];
      this._layerBtn.setAttribute('aria-label', text);
      this._layerBtn.title = text;
      this._layerBtn.classList.toggle('is-sat', this.base === 'satellite');
    }

    _syncNav() {
      if (!this._compassBtn) return;
      const L = this._navLabel, rotated = Math.abs(this.map.getBearing()) > 1 || this.map.getPitch() > 1;
      this._compassBox.hidden = !(this.navMode || rotated);
      this._tiltBox.hidden = !this.navMode;
      const north = !(this.navMode && !this.headingUp);
      const ctext = L(north ? 'compass_north' : 'compass_heading');
      this._compassBtn.setAttribute('aria-label', ctext); this._compassBtn.title = ctext;
      this._compassBtn.firstChild.style.transform = `rotate(${-this.map.getBearing()}deg)`;
      const ttext = L(this.tilt ? 'tilt_exit' : 'tilt_enter');
      this._tiltBtn.setAttribute('aria-label', ttext); this._tiltBtn.title = ttext;
      this._tiltBtn.setAttribute('aria-pressed', String(this.tilt));
      this._tiltBox.classList.toggle('is-on', this.tilt);
    }

    /* ---------- وضع الملاحة المنظوري ---------- */
    /** تفعيل/إيقاف وضع الملاحة: ميل pitch≈55° وتقريب 18.5 وتتبع المستخدم (heading-up). الإيقاف يعيد المنظور المسطّح والشمال لأعلى */
    setNavMode(on) {
      this.navMode = !!on;
      this.map.getContainer().classList.toggle('nav-active', !!on); // CSS يخفّف العلامات والأسماء أثناء الملاحة/المعاينة
      if (on) { this._navFresh = true; this.tilt = true; this.headingUp = true; this._pauseUntil = 0; }
      else this.map.easeTo({ pitch: 0, bearing: 0, duration: 600 });
      this._sync3D();
      this._syncNav();
    }

    /**
     * يتبع المستخدم بكاميرا سلسة (easeTo): يضعه في الثلث السفلي عند الميل ويدير الخريطة نحو اتجاه الحركة.
     * @param {number[]} latlng موقع المستخدم  @param {number|null} bearing اتجاه الحركة بالدرجات (null = أبقِ الحالي)
     * @param {number} bottomPad ارتفاع البطاقة السفلية المحجوب
     */
    followUser(latlng, bearing, bottomPad, instant) {
      if (!this.navMode || Date.now() < this._pauseUntil) return;
      const h = this.map.getContainer().clientHeight, pad = bottomPad || 0;
      // موضع المستخدم على الشاشة: نسبة من الارتفاع المرئي (فوق البطاقة السفلية) — أسفل المنتصف عند الميل ليظهر الطريق أمامه
      const o = { center: lngLat(latlng), duration: instant ? 0 : 800, easing: (t) => t, essential: true,
        offset: [0, (this.tilt ? NAV.userAt : 0.5) * (h - pad) - h / 2] };
      if (this._navFresh) { o.zoom = toMl(NAV.zoom); o.pitch = this.tilt ? NAV.pitch : 0; o.duration = instant ? 0 : 1000; this._navFresh = false; }
      if (this.headingUp) {
        if (bearing != null && !isNaN(bearing)) {
          const cur = this.map.getBearing(), diff = ((bearing - cur + 540) % 360) - 180; // أقصر دوران
          if (Math.abs(diff) >= 2) o.bearing = cur + diff * (instant ? 0.12 : 0.4); // تنعيم
        }
      } else o.bearing = 0;
      this.map.easeTo(o);
    }

    /** يلغي إيقاف التتبع المؤقت (بعد flyTo أو سحب يدوي) كي تتبع الكاميرا من جديد فوراً */
    resumeFollow() { this._pauseUntil = 0; }

    /** يحرّك الخريطة نحو المستخدم إن خرج عن الإطار الظاهر (دون تغيير التقريب) — خارج وضع الملاحة فقط */
    keepInView(latlng) {
      if (this.navMode) return;
      const p = this.map.project(lngLat(latlng)), c = this.map.getContainer();
      const mx = c.clientWidth * 0.18, my = c.clientHeight * 0.18;
      if (p.x < mx || p.x > c.clientWidth - mx || p.y < my || p.y > c.clientHeight - my) this.map.easeTo({ center: lngLat(latlng), duration: 500 });
    }

    /* ---------- العلامات ---------- */
    /** يرسم/يحدّث علامات البنايات */
    renderBuildings(buildings, resolveFn, lang) {
      this.markers.forEach((m) => m.remove());
      this.markers.clear();
      buildings.forEach((bld) => {
        const name = bld.name[lang] || bld.name.ar;
        const el = document.createElement('div');
        el.className = 'mk-wrap'; el.tabIndex = 0; el.setAttribute('role', 'button'); el.setAttribute('aria-label', name); el.title = name;
        el.innerHTML = `<div class="mk${bld.id === this.selectedId ? ' is-selected' : ''}"><div class="mk__dot">${CATEGORY_ICON[bld.category] || '📍'}</div><div class="mk__label">${esc(name)}</div></div>`;
        const fire = (ev) => { ev.stopPropagation(); this.handlers.onBuildingClick(bld.id); };
        el.addEventListener('click', fire);
        el.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); fire(ev); } });
        const m = new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat([bld.location.lng, bld.location.lat]).addTo(this.map);
        this.markers.set(bld.id, m);
      });
      this._applyFocus();
    }

    setSelected(id) {
      this.selectedId = id;
      this.markers.forEach((m, bid) => {
        const el = m.getElement().querySelector('.mk');
        if (el) el.classList.toggle('is-selected', bid === id);
      });
      this._applyFocus();
      this._refreshFootprints();
    }

    /** بناية نقطة البداية (إن كانت بناية) — تبقى واضحة مع الوجهة أثناء وضع الملاحة */
    setStartBuilding(id) { this.startBuildingId = id; this._applyFocus(); this._refreshFootprints(); }

    /** البداية والوجهة فقط تحملان .mk--focus (تبقيان بارزتين في وضع الملاحة؛ الباقي يُخفَّف بـ CSS) */
    _applyFocus() {
      this.markers.forEach((m, bid) => {
        const focus = bid === this.selectedId || bid === this.startBuildingId;
        const el = m.getElement();
        const mk = el.querySelector('.mk');
        if (mk) mk.classList.toggle('mk--focus', focus);
        el.style.zIndex = focus ? 5 : '';
      });
    }

    _pin(cls) {
      const el = document.createElement('div');
      el.className = 'pin-wrap';
      el.innerHTML = `<div class="pin ${cls}"><div class="pin__ring"></div><div class="pin__core"></div></div>`;
      return el;
    }

    /** علامة نقطة البداية */
    setStartMarker(latlng) {
      if (this.startMarker) this.startMarker.setLngLat(lngLat(latlng));
      else { this.startMarker = new maplibregl.Marker({ element: this._pin(''), anchor: 'center' }).setLngLat(lngLat(latlng)).addTo(this.map); this.startMarker.getElement().style.zIndex = 4; }
    }

    /** علامة الموقع الحي + دائرة الدقة */
    setUserLocation(latlng, accuracy) {
      if (!this.userMarker) { this.userMarker = new maplibregl.Marker({ element: this._pin('pin--user'), anchor: 'center' }).setLngLat(lngLat(latlng)).addTo(this.map); this.userMarker.getElement().style.zIndex = 6; }
      else this.userMarker.setLngLat(lngLat(latlng));
      // accuracy = 0 (معاينة يدوية بلا GPS): بلا دائرة دقة
      this._setData('acc', accuracy === 0 ? emptyFC() : { type: 'FeatureCollection', features: [circlePolygon(latlng[0], latlng[1], Math.min(accuracy || 10, 200))] });
    }

    clearUserLocation() {
      if (this.userMarker) { this.userMarker.remove(); this.userMarker = null; }
      this._setData('acc', emptyFC());
    }

    /* ---------- المسار ---------- */
    /** يرسم المسار: خط متقطع متحرك فوق توهّج عريض. يقرّب للمسار كاملاً إلا في noFit أو وضع الملاحة */
    drawRoute(latlngs, bottomPad, noFit) {
      this._setData('route', { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: latlngs.map(lngLat) } }] });
      this._applyBase();
      this._routeOn = true; this._startDash();
      this._applyBldFilter();
      if (noFit || this.navMode) return;
      const pts = latlngs.map(lngLat);
      const bb = pts.reduce((b, c) => b.extend(c), new maplibregl.LngLatBounds(pts[0], pts[0]));
      const cam = this.map.cameraForBounds(bb, { padding: { top: 150, bottom: (bottomPad || 330) + 50, left: 40, right: 40 }, maxZoom: toMl(19), bearing: 0 });
      if (cam) this.map.easeTo({ center: cam.center, zoom: cam.zoom, bearing: 0, pitch: 0, duration: 700 });
    }

    clearRoute() {
      this._routeOn = false; this._stopDash();
      this._applyBldFilter();
      this._setData('route', emptyFC());
    }

    _startDash() {
      if (this._dashTimer || reduceMotion() || !this.loaded) return;
      let i = 0;
      this._dashTimer = setInterval(() => {
        if (document.hidden || !this.map.getLayer('route-line')) return;
        i = (i + 1) % DASHES.length;
        this.map.setPaintProperty('route-line', 'line-dasharray', DASHES[i]);
      }, 90);
    }
    _stopDash() { clearInterval(this._dashTimer); this._dashTimer = null; }

    /** طيران إلى نقطة؛ bottomPad = ارتفاع البطاقة السفلية لإزاحة النقطة فوقها */
    flyTo(latlng, zoom, bottomPad) {
      this._pauseUntil = Date.now() + NAV.pauseMs; // لا تسحب الكاميرا للمستخدم فوراً بعد اختيار وجهة
      const z = zoom || Math.max(toL(this.map.getZoom()), 18);
      this.map.flyTo({ center: lngLat(latlng), zoom: toMl(z), offset: [0, -(bottomPad || 0) / 2], duration: 600, essential: true });
    }
  }

  global.MapView = MapView;
})(window);
