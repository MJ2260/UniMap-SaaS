#!/usr/bin/env node
// يبني رسم التوجيه (graph_nodes / graph_edges) لجامعة من ممرات OpenStreetMap الحقيقية.
//   node tools/osm-graph.js <tenant-id> [--osm ملف.json] [--save ملف.json] [--dry]
//
// الخطوات: جلب highway=* داخل حدود الجامعة (Overpass) ← قصّ ما هو خارج مضلع الحرم ← استبعاد الطرق العامة
// ← عقد عند التقاطعات فقط مع تبسيط الانحناءات (Douglas-Peucker ≈ 1.5م) ← الإبقاء على أكبر مكوّن متصل
// ← ربط مدخل كل بناية بأقرب نقطة على الممر (تُشطر الحافة عند نقطة الإسقاط) ← حساب الأوزان بالأمتار.
// مداخل البنايات (entrance_node) وروابط QR لا تتغير. شغّل بعدها: node tools/tenant-tools.js validate <id>
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const id = args[0];
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
if (!id || !/^[a-z0-9-]+$/.test(id)) { console.error('الاستخدام: node tools/osm-graph.js <tenant-id> [--osm file] [--save file] [--dry]'); process.exit(2); }
const file = path.join(__dirname, '..', 'data', 'tenants', id + '.json');
const data = JSON.parse(fs.readFileSync(file, 'utf8'));

const RAD = Math.PI / 180;
const hav = (a, b) => {
  const dLat = (b.lat - a.lat) * RAD, dLng = (b.lng - a.lng) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
};
// إسقاط نقطة على قطعة (تقريب مستوٍ محلي): {t, dist, point}
function project(p, a, b) {
  const mLat = 111320, mLng = 111320 * Math.cos(p.lat * RAD);
  const ax = (a.lng - p.lng) * mLng, ay = (a.lat - p.lat) * mLat, bx = (b.lng - p.lng) * mLng, by = (b.lat - p.lat) * mLat;
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
  return { t, dist: Math.hypot(ax + t * dx, ay + t * dy), point: { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t } };
}
function inPoly(p, poly) { // poly: [[lat,lng],...]
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [yi, xi] = poly[i], [yj, xj] = poly[j];
    if ((yi > p.lat) !== (yj > p.lat) && p.lng < ((xj - xi) * (p.lat - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
function dp(pts, tol) { // Douglas-Peucker على [{lat,lng}]
  if (pts.length < 3) return pts;
  let idx = 0, md = 0;
  for (let i = 1; i < pts.length - 1; i++) { const d = project(pts[i], pts[0], pts[pts.length - 1]).dist; if (d > md) { md = d; idx = i; } }
  if (md <= tol) return [pts[0], pts[pts.length - 1]];
  return dp(pts.slice(0, idx + 1), tol).slice(0, -1).concat(dp(pts.slice(idx), tol));
}

async function loadOsm() {
  if (opt('--osm')) return JSON.parse(fs.readFileSync(opt('--osm'), 'utf8'));
  const b = data.bounds;
  const q = `[out:json][timeout:50];(way[highway](${b.southwest.lat},${b.southwest.lng},${b.northeast.lat},${b.northeast.lng}););out tags geom;`;
  const urls = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
  for (const u of urls) {
    try {
      const r = await fetch(u, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'unimap-tools/1.0' } });
      const t = await r.text();
      if (t.trim().startsWith('{')) { const j = JSON.parse(t); if (opt('--save')) fs.writeFileSync(opt('--save'), t); return j; }
    } catch (e) { /* التالي */ }
    console.error('تعذّر الجلب من', u);
  }
  throw new Error('فشل جلب بيانات Overpass من كل الخوادم (استخدم --osm بملف محفوظ)');
}

const SKIP = new Set(['motorway', 'motorway_link', 'trunk', 'trunk_link', 'primary', 'primary_link', 'secondary', 'secondary_link',
  'tertiary', 'tertiary_link', 'construction', 'proposed', 'raceway', 'bus_guideway', 'corridor', 'elevator']);

(async () => {
  const osm = await loadOsm();
  const poly = data.bounds.polygon;
  if (!poly || poly.length < 3) throw new Error('bounds.polygon مفقود في ملف الجامعة');

  // 1) رسم خام: عقدة لكل نقطة، حافة لكل قطعتين متتاليتين داخل المضلع
  const key = (p) => p.lat.toFixed(7) + ',' + p.lng.toFixed(7);
  const pos = new Map(), adj = new Map();
  const link = (a, b) => { adj.get(a).add(b); adj.get(b).add(a); };
  let used = 0;
  osm.elements.forEach((w) => {
    const t = w.tags || {};
    if (SKIP.has(t.highway) || t.access === 'no' || t.foot === 'no') return;
    used++;
    const g = w.geometry.map((p) => ({ lat: p.lat, lng: p.lon }));
    for (let i = 1; i < g.length; i++) {
      if (!inPoly(g[i - 1], poly) || !inPoly(g[i], poly)) continue;
      const ka = key(g[i - 1]), kb = key(g[i]);
      if (ka === kb) continue;
      [[ka, g[i - 1]], [kb, g[i]]].forEach(([k, p]) => { if (!pos.has(k)) { pos.set(k, p); adj.set(k, new Set()); } });
      link(ka, kb);
    }
  });

  // 2) أكبر مكوّن متصل
  const comp = new Map(); let best = [];
  for (const k of pos.keys()) {
    if (comp.has(k)) continue;
    const st = [k], members = [];
    comp.set(k, k);
    while (st.length) { const x = st.pop(); members.push(x); adj.get(x).forEach((y) => { if (!comp.has(y)) { comp.set(y, k); st.push(y); } }); }
    if (members.length > best.length) best = members;
  }
  const keep = new Set(best);

  // 3) تقليص السلاسل بين التقاطعات + تبسيط
  const isJ = (k) => adj.get(k).size !== 2;
  const seen = new Set();
  const ekey = (a, b) => (a < b ? a + '|' + b : b + '|' + a);
  const nodes = new Map(); // key -> {lat,lng}
  const edges = [];        // [keyA, keyB]
  const addNode = (k, p) => { if (!nodes.has(k)) nodes.set(k, p); };
  for (const j of [...keep].filter(isJ).sort()) {
    for (const n0 of [...adj.get(j)].sort()) {
      if (seen.has(ekey(j, n0))) continue;
      const chain = [pos.get(j)], keys = [j];
      let prev = j, cur = n0;
      seen.add(ekey(prev, cur));
      for (;;) {
        chain.push(pos.get(cur)); keys.push(cur);
        if (isJ(cur)) break;
        const nx = [...adj.get(cur)].find((x) => x !== prev);
        prev = cur; cur = nx;
        if (seen.has(ekey(prev, cur))) break;
        seen.add(ekey(prev, cur));
      }
      const s = dp(chain, 1.5);
      const kk = s.map((p) => key(p));
      kk.forEach((k, i) => addNode(k, s[i]));
      for (let i = 1; i < kk.length; i++) if (kk[i - 1] !== kk[i]) edges.push([kk[i - 1], kk[i]]);
    }
  }

  // 4) أسماء العقد
  const order = [...nodes.keys()].sort();
  const nid = new Map(order.map((k, i) => [k, 'n-j' + String(i + 1).padStart(3, '0')]));
  const gnodes = new Map(order.map((k) => [nid.get(k), { id: nid.get(k), lat: nodes.get(k).lat, lng: nodes.get(k).lng, type: 'junction', label: '' }]));
  let gedges = edges.map(([a, b]) => [nid.get(a), nid.get(b)]);
  const base = gnodes.size;
  let jn = gnodes.size;

  // 5) ربط مداخل البنايات بأقرب نقطة على الممر
  const links = [];
  data.buildings.forEach((b) => {
    const p = b.location;
    let bestE = null;
    gedges.forEach((e, i) => {
      const r = project(p, gnodes.get(e[0]), gnodes.get(e[1]));
      if (!bestE || r.dist < bestE.dist) bestE = { i, dist: r.dist, t: r.t, point: r.point };
    });
    if (!bestE) throw new Error('لا توجد حواف ممرات داخل الحرم');
    const [a, c] = gedges[bestE.i];
    let jid;
    const la = hav(bestE.point, gnodes.get(a)), lc = hav(bestE.point, gnodes.get(c));
    if (la < 1.5) jid = a; else if (lc < 1.5) jid = c;
    else {
      jid = 'n-j' + String(++jn).padStart(3, '0');
      gnodes.set(jid, { id: jid, lat: +bestE.point.lat.toFixed(7), lng: +bestE.point.lng.toFixed(7), type: 'junction', label: '' });
      gedges.splice(bestE.i, 1, [a, jid], [jid, c]);
    }
    links.push({ b, jid, dist: bestE.dist });
  });

  // 6) كتابة العقد والحواف (المداخل تحتفظ بمعرّفاتها)
  const outNodes = [...gnodes.values()].map((n) => ({ id: n.id, lat: +n.lat.toFixed(7), lng: +n.lng.toFixed(7), type: 'junction', label: '' }));
  data.buildings.forEach((b) => outNodes.push({ id: b.entrance_node, lat: b.location.lat, lng: b.location.lng, type: 'entrance', label: b.name.ar }));
  const byId = new Map(outNodes.map((n) => [n.id, n]));
  const outEdges = [];
  const push = (from, to) => outEdges.push({ id: 'e-' + String(outEdges.length + 1).padStart(3, '0'), from, to, weight: Math.max(0.5, Math.round(hav(byId.get(from), byId.get(to)) * 10) / 10), bidirectional: true, accessible: true });
  gedges.forEach(([a, c]) => push(a, c));
  links.forEach((l) => push(l.b.entrance_node, l.jid));

  data.graph_nodes = outNodes;
  data.graph_edges = outEdges;
  data.info.graph_source = 'osm_overpass';

  const total = outEdges.reduce((s, e) => s + e.weight, 0);
  const far = links.filter((l) => l.dist > 40).map((l) => `${l.b.slug}:${Math.round(l.dist)}م`);
  console.log(`ممرات OSM المستخدمة: ${used} • عقد تقاطع/انحناء: ${base} + ${jn - base} نقطة ربط • حواف: ${outEdges.length} • الطول الكلي ≈ ${Math.round(total)} م`);
  console.log('أبعد وصلات المداخل عن الممر:', links.map((l) => Math.round(l.dist)).sort((x, y) => y - x).slice(0, 5).join(', '), 'م', far.length ? '(> 40م: ' + far.join(' ') + ')' : '');
  if (args.includes('--dry')) { console.log('--dry: لم يُكتب شيء'); return; }
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
  console.log('تم تحديث', path.basename(file));
})().catch((e) => { console.error(e.message); process.exit(1); });
