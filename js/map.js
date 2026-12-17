/* map.js — طبقة الخريطة (Leaflet): الإعداد، العلامات، المسار، الموقع الحي */
(function (global) {
  'use strict';

  const CATEGORY_ICON = { gate: '🚪', college: '🎓', library: '📚', service: '☕', cafeteria: '☕', dorm: '🛏️', parking: '🅿️', admin: '🏛️', club: '🎭', mosque: '🕌', landmark: '🌊', facility: '🏢' }; // أيقونة كل تصنيف (category) في ملف الجامعة
  /* مزوّدو البلاط.
   * carto: CartoDB Dark Matter — يعرض حالياً علامة "API KEY REQUIRED" بدون مفتاح (تم التحقق منه).
   * osm_dark: بلاط OpenStreetMap مع فلتر CSS داكن (class: tiles-dark) — يعمل بلا مفتاح؛ للتجربة فقط،
   *           وللإنتاج يلزم مزوّد بلاط مرخّص (راجع DECISIONS_LOG.md). */
  const TILE_PROVIDERS = {
    carto: {
      url: 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',
      options: { subdomains: 'abcd', maxNativeZoom: 19, maxZoom: 22, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OSM</a> &copy; <a href="https://carto.com/attributions">CARTO</a>' }
    },
    osm_dark: {
      url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      options: { maxNativeZoom: 19, maxZoom: 22, className: 'tiles-dark', attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }
    }
  };

  /* الطبقات الأساسية التي يبدّل بينها الطالب: dark (البلاط الداكن أعلاه) وsatellite (Esri World Imagery).
   * satellite: crossOrigin كي يُخزَّن البلاط في كاش الـ SW كاستجابة عادية لا "opaque" (الخادم يرسل CORS).
   * الإسناد (attribution) إلزامي حسب شروط Esri. أبعد تقريب أصلي 19؛ فوقه يُكبَّر البلاط. */
  const BASES = ['dark', 'satellite'];
  const SATELLITE = {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    options: { maxNativeZoom: 19, maxZoom: 22, crossOrigin: true, attribution: 'Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community' }
  };
  /* أيقونات الزر (تمثّل الطبقة التي سيُنتقل إليها): كرة أرضية للقمر الصناعي، وهلال للداكن */
  const SVG_OPEN = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
  const LOCATE_ICON = SVG_OPEN + '<circle cx="12" cy="12" r="3.2"/><circle cx="12" cy="12" r="7.5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>';
  const BASE_ICON = {
    satellite: SVG_OPEN + '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.8 3 2.8 15 0 18M12 3c-2.8 3-2.8 15 0 18"/></svg>',
    dark: SVG_OPEN + '<path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/></svg>'
  };

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  class MapView {
    /**
     * @param {string} elId  معرّف عنصر الخريطة
     * @param {Object} tenant بيانات الجامعة
     * @param {{onBuildingClick:Function, onMapClick:Function}} handlers
     */
    constructor(elId, tenant, handlers) {
      this.tenant = tenant;
      this.handlers = handlers;
      this.markers = new Map();
      this.selectedId = null;

      const b = tenant.bounds;
      this.bounds = L.latLngBounds([b.southwest.lat, b.southwest.lng], [b.northeast.lat, b.northeast.lng]);

      // الخريطة مقفولة على حدود الجامعة
      this.map = L.map(elId, {
        center: [b.center.lat, b.center.lng],
        zoom: b.default_zoom,
        maxZoom: 22, // التكبير يستمر فوق 19 بتكبير بلاط المستوى الأصلي (maxNativeZoom)
        maxBounds: this.bounds.pad(0.6), // هامش يسمح بإزاحة الخريطة فوق البطاقة السفلية
        maxBoundsViscosity: 1.0,
        zoomControl: false,
        attributionControl: true
      });
      L.control.zoom({ position: 'topleft' }).addTo(this.map);
      // أصغر تقريب = المستوى الذي تظهر عنده حدود الجامعة كاملة فقط (يُعاد حسابه عند تغيّر حجم الشاشة)
      this._fitMinZoom();
      this.map.on('resize', () => this._fitMinZoom());

      // مزوّد البلاط: ?tiles=carto|osm_dark ← info.tile_provider ← osm_dark (الافتراضي)
      const pick = new URLSearchParams(location.search).get('tiles') || (tenant.info && tenant.info.tile_provider) || 'osm_dark';
      const prov = TILE_PROVIDERS[pick] || TILE_PROVIDERS.osm_dark;
      this.baseLayers = {
        dark: L.tileLayer(prov.url, prov.options),
        satellite: L.tileLayer(SATELLITE.url, SATELLITE.options)
      };
      this.setBase(BASES.includes(handlers.initialBase) ? handlers.initialBase : 'dark');

      this.map.on('click', () => this.handlers.onMapClick && this.handlers.onMapClick());

      this._drawSpotlight();
      this._watchBoundary();
      this._drawWalkways();
      this.routeLayer = L.layerGroup().addTo(this.map);
    }

    /** يبدّل الطبقة الأساسية (dark | satellite) ويضع class على الخريطة كي يضبط CSS وضوح المسار والعلامات */
    setBase(name) {
      if (!BASES.includes(name)) return;
      BASES.forEach((k) => { if (k !== name && this.map.hasLayer(this.baseLayers[k])) this.map.removeLayer(this.baseLayers[k]); });
      if (!this.map.hasLayer(this.baseLayers[name])) this.baseLayers[name].addTo(this.map).bringToBack();
      this.base = name;
      const el = this.map.getContainer();
      BASES.forEach((k) => el.classList.toggle('base-' + k, k === name));
      this._syncLayerControl();
    }

    /**
     * زر تبديل الطبقة: أيقونة واحدة مدمجة بنفس حجم ومحاذاة أزرار التكبير (تحتها مباشرة).
     * ضغطة واحدة تبدّل بين dark و satellite؛ الأيقونة تُظهر الطبقة التي سيُنتقل إليها،
     * وaria-label/title يصفان الإجراء بلغة الواجهة.
     * @param {(key:string)=>string} label  يعيد نصاً مترجماً (من i18n): layer_to_satellite | layer_to_dark
     * @param {(name:string)=>void} onChange يُستدعى بعد التبديل (للحفظ)
     */
    addLayerSwitcher(label, onChange) {
      const self = this;
      this._layerLabel = label;
      const Ctl = L.Control.extend({
        options: { position: 'topleft' },
        onAdd() {
          const box = L.DomUtil.create('div', 'layer-sw glass');
          const btn = L.DomUtil.create('button', 'layer-sw__btn', box);
          btn.type = 'button';
          L.DomEvent.disableClickPropagation(box);
          L.DomEvent.on(btn, 'click', () => {
            const next = self.base === 'dark' ? 'satellite' : 'dark';
            self.setBase(next);
            if (onChange) onChange(next);
          });
          self._layerBox = box; self._layerBtn = btn;
          return box;
        }
      });
      this._layerCtl = new Ctl().addTo(this.map);
      this._syncLayerControl();
    }

    /**
     * زر التتبع الحي (تحت زر الطبقة): يشغّل/يوقف GPS. الحالة والنص يُحدَّثان بـ setLocateState.
     * @param {()=>void} onClick
     */
    addLocateControl(onClick) {
      const self = this;
      const Ctl = L.Control.extend({
        options: { position: 'topleft' },
        onAdd() {
          const box = L.DomUtil.create('div', 'layer-sw locate-sw glass');
          const btn = L.DomUtil.create('button', 'layer-sw__btn', box);
          btn.type = 'button';
          btn.innerHTML = LOCATE_ICON;
          L.DomEvent.disableClickPropagation(box);
          L.DomEvent.on(btn, 'click', () => onClick());
          self._locateBox = box; self._locateBtn = btn;
          return box;
        }
      });
      new Ctl().addTo(this.map);
    }

    /** يضبط حالة زر التتبع الحي (فعّال؟) ونصه المترجم */
    setLocateState(on, text) {
      if (!this._locateBtn) return;
      this._locateBox.classList.toggle('is-live', !!on);
      this._locateBtn.setAttribute('aria-pressed', String(!!on));
      this._locateBtn.setAttribute('aria-label', text);
      this._locateBtn.title = text;
    }

    /** يحدّث النص المترجم (عند تبديل اللغة) */
    refreshLayerLabels() { this._syncLayerControl(); }

    _syncLayerControl() {
      if (!this._layerBtn) return;
      const next = this.base === 'dark' ? 'satellite' : 'dark';
      const text = this._layerLabel('layer_to_' + next);
      this._layerBtn.innerHTML = BASE_ICON[next];
      this._layerBtn.setAttribute('aria-label', text);
      this._layerBtn.title = text;
      this._layerBtn.classList.toggle('is-sat', this.base === 'satellite');
    }

    /** minZoom تلقائي: حدود الجامعة كاملة داخل الشاشة، دون تصغير أكثر من اللازم */
    _fitMinZoom() {
      const z = this.map.getBoundsZoom(this.bounds.pad(0.05), false);
      this.map.setMinZoom(z);
      if (this.map.getZoom() < z) this.map.setZoom(z);
    }

    /**
     * Campus Spotlight: تعتيم ناعم لكل ما حول الحرم مع فتحة شفافة على شكله.
     * 4 طبقات متراكبة، فتحة كل واحدة أكبر من السابقة، فتزداد العتمة تدريجياً مع الابتعاد (≈0.72 في الأطراف).
     * شكل الفتحة: bounds.polygon [[lat,lng],...] إن وُجد، وإلا مستطيل bounds.
     */
    _drawSpotlight() {
      const b = this.tenant.bounds;
      const sw = b.southwest, ne = b.northeast;
      const base = Array.isArray(b.polygon) && b.polygon.length >= 3
        ? b.polygon
        : [[ne.lat, sw.lng], [ne.lat, ne.lng], [sw.lat, ne.lng], [sw.lat, sw.lng]];
      const c = this.bounds.getCenter();
      const ring = (s) => base.map((p) => [c.lat + (p[0] - c.lat) * s, c.lng + (p[1] - c.lng) * s]);
      const world = [[-85, -180], [-85, 180], [85, 180], [85, -180]];

      const pane = this.map.createPane('mask');
      pane.style.zIndex = 250;            // فوق البلاط (200) وتحت الخطوط والعلامات
      pane.style.pointerEvents = 'none';
      [1, 1.12, 1.3, 1.6].forEach((s) => {
        L.polygon([world, ring(s)], { pane: 'mask', stroke: false, fillColor: '#02040a', fillOpacity: 0.27, interactive: false }).addTo(this.map);
      });
      // حدّ الحرم: خط رفيع متقطع
      L.polygon(ring(1), { className: 'campus-outline', fill: false, weight: 1.5, opacity: 0.55, dashArray: '4 7', interactive: false }).addTo(this.map);
    }

    /** يُبلغ onBoundary عندما يحاول المستخدم سحب الخريطة خارج maxBounds */
    _watchBoundary() {
      const mb = this.map.options.maxBounds;
      this.map.on('drag', () => {
        const size = this.map.getSize();
        const nw = this.map.latLngToContainerPoint(mb.getNorthWest());
        const se = this.map.latLngToContainerPoint(mb.getSouthEast());
        const tol = 2; // بكسل
        // المحور يُفحص فقط إن كانت الحدود أكبر من الشاشة عليه (وإلا لا يمكن السحب أصلاً)
        const hitX = se.x - nw.x > size.x && (nw.x >= -tol || se.x <= size.x + tol);
        const hitY = se.y - nw.y > size.y && (nw.y >= -tol || se.y <= size.y + tol);
        if ((hitX || hitY) && this.handlers.onBoundary) this.handlers.onBoundary();
      });
    }

    /** الممرات كخطوط خافتة للسياق */
    _drawWalkways() {
      const nodes = new Map(this.tenant.graph_nodes.map((n) => [n.id, n]));
      this.tenant.graph_edges.forEach((e) => {
        const a = nodes.get(e.from), c = nodes.get(e.to);
        if (!a || !c) return;
        L.polyline([[a.lat, a.lng], [c.lat, c.lng]], { color: '#ffffff', opacity: 0.14, weight: 4, interactive: false }).addTo(this.map);
      });
    }

    /** يرسم/يحدّث علامات البنايات. resolveFn(building) → حالة الميزات الفعلية */
    renderBuildings(buildings, resolveFn, lang) {
      this.markers.forEach((m) => m.remove());
      this.markers.clear();
      buildings.forEach((bld) => {
        const html =
          `<div class="mk${bld.id === this.selectedId ? ' is-selected' : ''}">` +
          `<div class="mk__dot">${CATEGORY_ICON[bld.category] || '📍'}</div>` +
          `<div class="mk__label">${esc(bld.name[lang] || bld.name.ar)}</div></div>`;
        const icon = L.divIcon({ className: '', html, iconSize: [0, 0] });
        const m = L.marker([bld.location.lat, bld.location.lng], { icon, keyboard: true, title: bld.name[lang] || bld.name.ar, riseOnHover: true });
        m.on('click', (ev) => {
          L.DomEvent.stopPropagation(ev);
          this.handlers.onBuildingClick(bld.id);
        });
        m.addTo(this.map);
        this.markers.set(bld.id, m);
      });
    }

    setSelected(id) {
      this.selectedId = id;
      this.markers.forEach((m, bid) => {
        const el = m.getElement() && m.getElement().querySelector('.mk');
        if (el) el.classList.toggle('is-selected', bid === id);
      });
    }

    /** علامة نقطة البداية */
    setStartMarker(latlng) {
      const icon = L.divIcon({ className: '', html: '<div class="pin"><div class="pin__ring"></div><div class="pin__core"></div></div>', iconSize: [0, 0] });
      if (this.startMarker) this.startMarker.setLatLng(latlng);
      else this.startMarker = L.marker(latlng, { icon, interactive: false, zIndexOffset: 900 }).addTo(this.map);
    }

    /** علامة الموقع الحي + دائرة الدقة */
    setUserLocation(latlng, accuracy) {
      if (!this.userMarker) {
        const icon = L.divIcon({ className: '', html: '<div class="pin pin--user"><div class="pin__ring"></div><div class="pin__core"></div></div>', iconSize: [0, 0] });
        this.userMarker = L.marker(latlng, { icon, interactive: false, zIndexOffset: 1000 }).addTo(this.map);
        this.userAcc = L.circle(latlng, { radius: accuracy || 10, color: '#4da3ff', weight: 1, fillOpacity: 0.1, interactive: false }).addTo(this.map);
      } else {
        this.userMarker.setLatLng(latlng);
        this.userAcc.setLatLng(latlng).setRadius(accuracy || 10);
      }
    }

    /** يحرّك الخريطة نحو المستخدم إن خرج عن الإطار الظاهر (دون تغيير التقريب) */
    keepInView(latlng) {
      if (!this.map.getBounds().pad(-0.18).contains(latlng)) this.map.panTo(latlng, { animate: true, duration: 0.5 });
    }

    clearUserLocation() {
      if (this.userMarker) { this.userMarker.remove(); this.userAcc.remove(); this.userMarker = this.userAcc = null; }
    }

    /** يرسم المسار: خط متقطع متحرك فوق توهّج عريض */
    drawRoute(latlngs, bottomPad, noFit) {
      this.clearRoute();
      L.polyline(latlngs, { className: 'route-glow', weight: 12, lineCap: 'round', lineJoin: 'round', interactive: false }).addTo(this.routeLayer);
      L.polyline(latlngs, { className: 'route-line', weight: 5, dashArray: '10 12', lineCap: 'round', lineJoin: 'round', interactive: false }).addTo(this.routeLayer);
      if (noFit) return;
      this.map.fitBounds(L.latLngBounds(latlngs), { paddingTopLeft: [40, 150], paddingBottomRight: [40, (bottomPad || 330) + 50], maxZoom: 19, animate: true });
    }

    clearRoute() { this.routeLayer.clearLayers(); }

    /** طيران إلى نقطة؛ bottomPad = ارتفاع البطاقة السفلية لإزاحة النقطة فوقها */
    flyTo(latlng, zoom, bottomPad) {
      const z = zoom || Math.max(this.map.getZoom(), 18);
      let target = L.latLng(latlng);
      if (bottomPad) target = this.map.unproject(this.map.project(target, z).add([0, bottomPad / 2]), z);
      this.map.flyTo(target, z, { duration: 0.6 });
    }

    /** هل النقطة داخل حدود الحرم (مع هامش نسبي)؟ */
    inBounds(latlng, pad) {
      return this.bounds.pad(pad || 0).contains([latlng.lat, latlng.lng]);
    }
  }

  global.MapView = MapView;
})(window);
