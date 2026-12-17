/* map.js — طبقة الخريطة (Leaflet): الإعداد، العلامات، المسار، الموقع الحي */
(function (global) {
  'use strict';

  const CATEGORY_ICON = { gate: '🚪', college: '🎓', library: '📚', service: '☕' };
  /* مزوّدو البلاط.
   * carto: CartoDB Dark Matter — يعرض حالياً علامة "API KEY REQUIRED" بدون مفتاح (تم التحقق منه).
   * osm_dark: بلاط OpenStreetMap مع فلتر CSS داكن (class: tiles-dark) — يعمل بلا مفتاح؛ للتجربة فقط،
   *           وللإنتاج يلزم مزوّد بلاط مرخّص (راجع DECISIONS_LOG.md). */
  const TILE_PROVIDERS = {
    carto: {
      url: 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',
      options: { subdomains: 'abcd', maxZoom: 20, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OSM</a> &copy; <a href="https://carto.com/attributions">CARTO</a>' }
    },
    osm_dark: {
      url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      options: { maxZoom: 19, className: 'tiles-dark', attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }
    }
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
        maxBounds: this.bounds.pad(0.6), // هامش يسمح بإزاحة الخريطة فوق البطاقة السفلية
        maxBoundsViscosity: 1.0,
        zoomControl: false,
        attributionControl: true
      });
      L.control.zoom({ position: 'topleft' }).addTo(this.map);
      this.map.setMinZoom(this.map.getBoundsZoom(this.bounds, true));

      // مزوّد البلاط: ?tiles=carto|osm_dark ← info.tile_provider ← osm_dark (الافتراضي)
      const pick = new URLSearchParams(location.search).get('tiles') || (tenant.info && tenant.info.tile_provider) || 'osm_dark';
      const prov = TILE_PROVIDERS[pick] || TILE_PROVIDERS.osm_dark;
      L.tileLayer(prov.url, prov.options).addTo(this.map);

      this.map.on('click', () => this.handlers.onMapClick && this.handlers.onMapClick());

      this._drawWalkways();
      this.routeLayer = L.layerGroup().addTo(this.map);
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
        const st = resolveFn(bld);
        const html =
          `<div class="mk mk--${st.status}${bld.id === this.selectedId ? ' is-selected' : ''}">` +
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

    clearUserLocation() {
      if (this.userMarker) { this.userMarker.remove(); this.userAcc.remove(); this.userMarker = this.userAcc = null; }
    }

    /** يرسم المسار: خط متقطع متحرك فوق توهّج عريض */
    drawRoute(latlngs, bottomPad) {
      this.clearRoute();
      L.polyline(latlngs, { className: 'route-glow', weight: 12, lineCap: 'round', lineJoin: 'round', interactive: false }).addTo(this.routeLayer);
      L.polyline(latlngs, { className: 'route-line', color: '#5ec2ff', weight: 5, dashArray: '10 12', lineCap: 'round', lineJoin: 'round', interactive: false }).addTo(this.routeLayer);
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
