#!/usr/bin/env node
// يجلب بصمات البنايات (building footprints) لجامعة من OpenStreetMap ويحفظها في ملف الجامعة (قسم footprints)
// كي تُرسم مجسّمات ثلاثية الأبعاد (fill-extrusion) في وضع 3D.
//   node tools/osm-buildings.js <tenant-id> [--osm ملف.json] [--save ملف.json] [--dry]
//
// الخطوات: جلب way[building] داخل حدود الجامعة (Overpass، مع إعادة المحاولة) ← إبقاء ما مركزه داخل مضلع الحرم
// ← تبسيط الحدود (≈0.4م) ← الارتفاع: height ثم building:levels×3.2 وإلا يُترك فارغاً (الواجهة تضع 10م)
// ← ربط كل بصمة ببناية الجامعة التي تحتويها (أو الأقرب ضمن 35م) عبر الحقل bid ← حفظ footprints ورفع info.version إلى 5.
// لا يمسّ البنايات ولا رسم التوجيه. شغّل بعدها: node tools/tenant-tools.js validate <id>
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const id = args[0];
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
if (!id || !/^[a-z0-9-]+$/.test(id)) { console.error('الاستخدام: node tools/osm-buildings.js <tenant-id> [--osm file] [--save file] [--dry]'); process.exit(2); }
const file = path.join(__dirname, '..', 'data', 'tenants', id + '.json');
const data = JSON.parse(fs.readFileSync(file, 'utf8'));

const RAD = Math.PI / 180;
const mLat = 111320;
const mLng = (lat) => 111320 * Math.cos(lat * RAD);
function inPoly(p, poly) { // poly: [[lat,lng],...]
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [yi, xi] = poly[i], [yj, xj] = poly[j];
    if ((yi > p.lat) !== (yj > p.lat) && p.lng < ((xj - xi) * (p.lat - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
function distToPoly(p, ring) { // أقرب مسافة (م) من نقطة إلى حدود حلقة [[lat,lng]]
  let best = Infinity;
  for (let i = 1; i < ring.length; i++) {
    const ax = (ring[i - 1][1] - p.lng) * mLng(p.lat), ay = (ring[i - 1][0] - p.lat) * mLat;
    const bx = (ring[i][1] - p.lng) * mLng(p.lat), by = (ring[i][0] - p.lat) * mLat;
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}
function dp(pts, tol) { // Douglas-Peucker على [[lat,lng]]
  if (pts.length < 3) return pts;
  const a = pts[0], b = pts[pts.length - 1];
  let idx = 0, md = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = distToPoly({ lat: pts[i][0], lng: pts[i][1] }, [a, b]);
    if (d > md) { md = d; idx = i; }
  }
  if (md <= tol) return [a, b];
  return dp(pts.slice(0, idx + 1), tol).slice(0, -1).concat(dp(pts.slice(idx), tol));
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function loadOsm() {
  if (opt('--osm')) return JSON.parse(fs.readFileSync(opt('--osm'), 'utf8'));
  const b = data.bounds;
  const q = `[out:json][timeout:50];(way[building](${b.southwest.lat},${b.southwest.lng},${b.northeast.lat},${b.northeast.lng}););out tags geom;`;
  const urls = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
  for (let round = 0; round < 4; round++) {
    for (const u of urls) {
      try {
        const r = await fetch(u, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'unimap-tools/1.0' } });
        const t = await r.text();
        if (t.trim().startsWith('{')) { const j = JSON.parse(t); if (opt('--save')) fs.writeFileSync(opt('--save'), t); return j; }
      } catch (e) { /* التالي */ }
      console.error('تعذّر الجلب من', u);
    }
    await sleep(8000 * (round + 1));
  }
  throw new Error('فشل جلب بيانات Overpass (استخدم --osm بملف محفوظ)');
}

const num = (v) => { const n = parseFloat(String(v || '').replace(',', '.')); return isFinite(n) && n > 0 ? n : null; };

(async () => {
  const osm = await loadOsm();
  const poly = data.bounds.polygon;
  if (!poly || poly.length < 3) throw new Error('bounds.polygon مفقود في ملف الجامعة');

  const fps = [];
  osm.elements.forEach((w) => {
    if (w.type !== 'way' || !w.geometry || w.geometry.length < 4) return;
    let ring = w.geometry.map((p) => [p.lat, p.lon]);
    const first = ring[0], last = ring[ring.length - 1];
    if (first[0] !== last[0] || first[1] !== last[1]) return; // غير مغلقة
    const cen = { lat: ring.reduce((s, p) => s + p[0], 0) / ring.length, lng: ring.reduce((s, p) => s + p[1], 0) / ring.length };
    if (!inPoly(cen, poly)) return;
    ring = dp(ring.slice(0, -1).concat([ring[0]]), 0.4);
    if (ring.length < 4) return;
    const t = w.tags || {};
    let h = num(t.height) || (num(t['building:levels']) ? num(t['building:levels']) * 3.2 : null);
    let min = num(t.min_height) || (num(t['building:min_level']) ? num(t['building:min_level']) * 3.2 : null);
    const fp = { id: 'w' + w.id, ring: ring.map((p) => [+p[0].toFixed(6), +p[1].toFixed(6)]), cen };
    if (h) fp.h = +h.toFixed(1);
    if (min && h && min < h) fp.min = +min.toFixed(1);
    fps.push(fp);
  });

  // ربط كل بناية جامعية ببصمتها: التي تحتوي موقعها، وإلا الأقرب ضمن 35م (ولا تُربط بصمة ببنايتين)
  const taken = new Set();
  const linked = [], unlinked = [];
  data.buildings.forEach((b) => {
    const p = b.location;
    let fp = fps.find((f) => !taken.has(f.id) && inPoly(p, f.ring));
    if (!fp) {
      let bd = 35;
      fps.forEach((f) => { if (taken.has(f.id)) return; const d = distToPoly(p, f.ring); if (d < bd) { bd = d; fp = f; } });
    }
    if (fp) { fp.bid = b.id; taken.add(fp.id); linked.push(b.slug); } else unlinked.push(b.slug);
  });

  // بنايات جامعية غير مرسومة في OSM: مستطيل تقريبي 22×16م حول موقعها (علامة approx) كي ترتفع هي أيضاً. تُستثنى البوابات والمواقف والمعالم (بحيرة…)
  const NO_SOLID = new Set(['gate', 'parking', 'landmark']);
  const approx = [];
  data.buildings.forEach((b) => {
    if (!unlinked.includes(b.slug) || NO_SOLID.has(b.category)) return;
    const dLat = 8 / mLat, dLng = 11 / mLng(b.location.lat), { lat, lng } = b.location;
    approx.push({ id: 'a-' + b.id, bid: b.id, approx: true, ring: [[lat - dLat, lng - dLng], [lat - dLat, lng + dLng], [lat + dLat, lng + dLng], [lat + dLat, lng - dLng], [lat - dLat, lng - dLng]].map((p) => [+p[0].toFixed(6), +p[1].toFixed(6)]) });
  });
  const out = fps.map(({ id: fid, ring, h, min, bid }) => { const o = { id: fid }; if (bid) o.bid = bid; if (h) o.h = h; if (min) o.min = min; o.ring = ring; return o; }).concat(approx);
  if (approx.length) console.log('بصمات تقريبية مضافة:', approx.map((a) => a.bid).join(', '));
  console.log(`بصمات داخل الحرم: ${out.length} (بارتفاع من OSM: ${out.filter((f) => f.h).length})`);
  console.log(`بنايات الجامعة المرتبطة: ${linked.length}/${data.buildings.length}` + (unlinked.length ? ` — بلا بصمة: ${unlinked.join(', ')}` : ''));
  if (args.includes('--dry')) return console.log('(--dry: لم يُحفَظ شيء)');

  data.footprints = out;
  data.info.version = Math.max(data.info.version || 0, 5);
  data.info.footprints_source = 'osm_overpass';
  // كل حلقة إحداثيات في سطر واحد كي يبقى الملف مقروءاً ومختصر الفروق
  const text = JSON.stringify(data, null, 2).replace(/"ring": \[[\s\S]*?\n\s*\]\n/g, (m) => m.replace(/\s*\n\s*/g, ' ').replace(/\[ /g, '[').replace(/ \]/g, ']') + '\n');
  fs.writeFileSync(file, text + '\n');
  console.log('تم الحفظ في', file);
})().catch((e) => { console.error(e.message); process.exit(1); });
