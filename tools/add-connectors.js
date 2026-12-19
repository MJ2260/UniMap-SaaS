#!/usr/bin/env node
// يضيف وصلات مدخل بديلة لكل بناية كي لا يُجبَر المسار على الالتفاف عبر نقطة ربط وحيدة (الأقرب فقط).
//   node tools/add-connectors.js <tenant-id> [--max 2] [--dry]
//
// المشكلة: tools/osm-graph.js يربط كل مدخل بأقرب نقطة على الممر فقط. إن كانت تلك النقطة في الاتجاه المعاكس لوجهة المستخدم
// (البناية بين ممرّين) صار المسار يذهب بعيداً ثم يعود. هنا نضيف حتى --max وصلات إضافية (افتراضي 2) إلى نقاط أخرى على ممرات
// مختلفة، بشروط: (1) المسافة ≤ min(max(1.5×الأقرب, الأقرب+20م), 80م)، (2) تبعد ≥ 20م عن نقاط الربط الأخرى لنفس المدخل،
// (3) الخط المستقيم من المدخل لا يخترق بصمة بناية أخرى (footprints إن وُجدت). تُشطر الحافة عند نقطة الإسقاط، والأوزان Haversine.
// يطبع قبل/بعد: متوسط أطوال الرحلات بين كل البنايات وأسوأ التحسينات. لا يغيّر شيئاً مع --dry. شغّل بعده validate.
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const id = args[0];
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
if (!id || !/^[a-z0-9-]+$/.test(id)) { console.error('الاستخدام: node tools/add-connectors.js <tenant-id> [--max 2] [--dry]'); process.exit(2); }
const MAX_EXTRA = +opt('--max', 2);
const file = path.join(__dirname, '..', 'data', 'tenants', id + '.json');
const data = JSON.parse(fs.readFileSync(file, 'utf8'));

const RAD = Math.PI / 180, mLat = 111320;
const mLng = (lat) => 111320 * Math.cos(lat * RAD);
const hav = (a, b) => {
  const dLat = (b.lat - a.lat) * RAD, dLng = (b.lng - a.lng) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
};
function project(p, a, b) {
  const g = mLng(p.lat);
  const ax = (a.lng - p.lng) * g, ay = (a.lat - p.lat) * mLat, bx = (b.lng - p.lng) * g, by = (b.lat - p.lat) * mLat;
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
  return { t, dist: Math.hypot(ax + t * dx, ay + t * dy), point: { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t } };
}
// تقاطع قطعتين (إحداثيات مترية محلية)
function segX(p, q, r, s) {
  const d = (q[0] - p[0]) * (s[1] - r[1]) - (q[1] - p[1]) * (s[0] - r[0]);
  if (Math.abs(d) < 1e-9) return false;
  const u = ((r[0] - p[0]) * (s[1] - r[1]) - (r[1] - p[1]) * (s[0] - r[0])) / d;
  const v = ((r[0] - p[0]) * (q[1] - p[1]) - (r[1] - p[1]) * (q[0] - p[0])) / d;
  return u > 0 && u < 1 && v > 0 && v < 1;
}
const toXY = (p, o) => [(p.lng - o.lng) * mLng(o.lat), (p.lat - o.lat) * mLat];
function crossesFootprint(a, b, fp) { // الخط a→b يقطع حدود الحلقة؟
  const o = a, A = [0, 0], B = toXY(b, o);
  for (let i = 1; i < fp.ring.length; i++) {
    const r = toXY({ lat: fp.ring[i - 1][0], lng: fp.ring[i - 1][1] }, o), s = toXY({ lat: fp.ring[i][0], lng: fp.ring[i][1] }, o);
    if (segX(A, B, r, s)) return true;
  }
  return false;
}

let nodes = new Map(data.graph_nodes.map((n) => [n.id, n]));
let edges = data.graph_edges.map((e) => ({ ...e }));

function allPairsStats(label) {
  const ids = [...nodes.keys()], adj = new Map(ids.map((i) => [i, []]));
  edges.forEach((e) => { adj.get(e.from).push([e.to, e.weight]); adj.get(e.to).push([e.from, e.weight]); });
  const ents = data.buildings.map((b) => b.entrance_node);
  const dist = {};
  ents.forEach((s) => {
    const d = new Map(ids.map((i) => [i, Infinity])); d.set(s, 0);
    const q = new Set(ids);
    while (q.size) { let u = null, m = Infinity; q.forEach((x) => { if (d.get(x) < m) { m = d.get(x); u = x; } }); if (u === null) break; q.delete(u); adj.get(u).forEach(([v, w]) => { if (d.get(u) + w < d.get(v)) d.set(v, d.get(u) + w); }); }
    dist[s] = d;
  });
  let sum = 0, n = 0, sumRatio = 0;
  const rows = {};
  for (let i = 0; i < ents.length; i++) for (let j = i + 1; j < ents.length; j++) {
    const d = dist[ents[i]].get(ents[j]); sum += d; n++;
    const straight = hav(nodes.get(ents[i]), nodes.get(ents[j]));
    sumRatio += d / Math.max(straight, 1);
    rows[ents[i] + '|' + ents[j]] = d;
  }
  console.log(`${label}: متوسط الرحلة ${(sum / n).toFixed(1)}م، متوسط نسبة (المسار/الخط المستقيم) ${(sumRatio / n).toFixed(2)}، عدد الحواف ${edges.length}`);
  return rows;
}

const before = allPairsStats('قبل');
const fps = data.footprints || [];
let jn = Math.max(0, ...[...nodes.keys()].map((k) => +((k.match(/^n-j(\d+)$/) || [0, 0])[1])));
let en = Math.max(0, ...edges.map((e) => +((e.id.match(/(\d+)$/) || [0, 0])[1])));
const added = [];

data.buildings.forEach((b) => {
  const E = nodes.get(b.entrance_node);
  const own = fps.filter((f) => f.bid === b.id);
  const others = fps.filter((f) => f.bid !== b.id);
  const mine = edges.filter((e) => e.from === b.entrance_node || e.to === b.entrance_node);
  const attach = mine.map((e) => nodes.get(e.from === b.entrance_node ? e.to : e.from));
  const d0 = Math.min(...attach.map((a) => hav(E, a)));
  const dmax = Math.min(Math.max(d0 * 1.5, d0 + 20), 80);
  for (let k = 0; k < MAX_EXTRA; k++) {
    let best = null;
    edges.forEach((e) => {
      if (e.from === b.entrance_node || e.to === b.entrance_node) return;
      if (nodes.get(e.from).type === 'entrance' || nodes.get(e.to).type === 'entrance') return; // لا نربط بوصلات مداخل أخرى
      const r = project(E, nodes.get(e.from), nodes.get(e.to));
      if (r.dist > dmax) return;
      if (attach.some((a) => hav(a, r.point) < 20)) return;
      if (others.some((f) => crossesFootprint(E, r.point, f))) return;
      if (!best || r.dist < best.dist) best = { e, ...r };
    });
    if (!best) break;
    const { e, t, point } = best;
    const A = nodes.get(e.from), C = nodes.get(e.to);
    let jid;
    if (hav(point, A) < 1.5) jid = A.id; else if (hav(point, C) < 1.5) jid = C.id;
    else {
      jid = 'n-j' + String(++jn).padStart(3, '0');
      nodes.set(jid, { id: jid, lat: +point.lat.toFixed(7), lng: +point.lng.toFixed(7), type: 'junction', label: '' });
      const w = (a, c) => Math.max(0.5, Math.round(hav(nodes.get(a), nodes.get(c)) * 10) / 10);
      const idx = edges.indexOf(e);
      const e1 = { ...e, to: jid, weight: w(e.from, jid) };
      const e2 = { ...e, id: 'e-' + String(++en).padStart(3, '0'), from: jid, weight: w(jid, e.to) };
      edges.splice(idx, 1, e1, e2);
    }
    const ne = { id: 'e-' + String(++en).padStart(3, '0'), from: b.entrance_node, to: jid, weight: Math.max(0.5, Math.round(hav(E, nodes.get(jid)) * 10) / 10), bidirectional: true, accessible: true };
    edges.push(ne);
    attach.push(nodes.get(jid));
    added.push(`${b.slug}→${jid} (${Math.round(ne.weight)}م)`);
  }
});

console.log(`وصلات مضافة: ${added.length}\n  ` + added.join('\n  '));
const after = allPairsStats('بعد');
const imp = Object.keys(before).map((k) => ({ k, gain: before[k] - after[k], before: before[k], after: after[k] })).filter((x) => x.gain > 1).sort((a, b) => b.gain - a.gain);
const slug = (e) => (data.buildings.find((b) => b.entrance_node === e) || {}).slug;
console.log(`رحلات تحسّنت: ${imp.length} من ${Object.keys(before).length}`);
imp.slice(0, 12).forEach((x) => { const [a, c] = x.k.split('|'); console.log(`  ${slug(a)} ↔ ${slug(c)}: ${Math.round(x.before)}م ← ${Math.round(x.after)}م (−${Math.round(x.gain)})`); });

if (args.includes('--dry')) { console.log('(--dry: لم يُحفَظ شيء)'); process.exit(0); }
data.graph_nodes = [...nodes.values()];
data.graph_edges = edges;
const text = JSON.stringify(data, null, 2).replace(/"ring": \[[\s\S]*?\n\s*\]\n/g, (m) => m.replace(/\s*\n\s*/g, ' ').replace(/\[ /g, '[').replace(/ \]/g, ']') + '\n');
fs.writeFileSync(file, text + '\n');
console.log('تم الحفظ في', file);
