#!/usr/bin/env node
// أدوات صيانة ملفات الجامعات (بدون اعتماديات).
//   node tools/tenant-tools.js weights  <tenant-id>   يعيد حساب weight لكل حافة بمعادلة Haversine (بالأمتار)
//   node tools/tenant-tools.js validate <tenant-id>   يفحص سلامة الملف (حواف، مداخل، slug، اتصال الرسم)
const fs = require('fs');
const path = require('path');

const [cmd, id] = process.argv.slice(2);
if (!cmd || !id || !/^[a-z0-9-]+$/.test(id)) {
  console.error('الاستخدام: node tools/tenant-tools.js <weights|validate> <tenant-id>');
  process.exit(2);
}
const file = path.join(__dirname, '..', 'data', 'tenants', id + '.json');
const data = JSON.parse(fs.readFileSync(file, 'utf8'));

function haversine(a, b) {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

const nodes = new Map(data.graph_nodes.map((n) => [n.id, n]));

if (cmd === 'weights') {
  let bad = 0;
  data.graph_edges.forEach((e) => {
    const a = nodes.get(e.from), b = nodes.get(e.to);
    if (!a || !b) { console.error('حافة تالفة:', e.id); bad++; return; }
    e.weight = Math.round(haversine(a, b) * 10) / 10;
  });
  if (bad) process.exit(1);
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
  console.log(`تم تحديث ${data.graph_edges.length} حافة في ${id}.json`);
} else if (cmd === 'validate') {
  const errs = [];
  const info = data.info || {};
  if (info.id !== id) errs.push(`info.id (${info.id}) لا يطابق اسم الملف (${id})`);
  if (!(info.accent_color || info.primary_color)) errs.push('info.accent_color مفقود');
  try {
    const reg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'tenants', 'index.json'), 'utf8'));
    if (!(reg.tenants || []).some((t) => t.id === id)) errs.push('الجامعة غير مسجّلة في data/tenants/index.json');
  } catch (e) { errs.push('data/tenants/index.json مفقود أو تالف'); }
  const ids = new Set(), slugs = new Set();
  data.graph_nodes.forEach((n) => { if (ids.has(n.id)) errs.push('عقدة مكررة: ' + n.id); ids.add(n.id); });
  data.graph_edges.forEach((e) => {
    if (!nodes.has(e.from) || !nodes.has(e.to)) errs.push(`حافة ${e.id}: عقدة غير موجودة`);
    else if (!(e.weight > 0)) errs.push(`حافة ${e.id}: الوزن غير صالح (شغّل weights)`);
  });
  data.buildings.forEach((b) => {
    if (!b.slug) errs.push(`البناية ${b.id}: slug مفقود`);
    else if (slugs.has(b.slug)) errs.push('slug مكرر: ' + b.slug);
    slugs.add(b.slug);
    if (!nodes.has(b.entrance_node)) errs.push(`البناية ${b.id}: entrance_node غير موجود`);
  });
  // الاتصال: كل المداخل قابلة للوصول من أول مدخل
  const adj = new Map([...nodes.keys()].map((k) => [k, []]));
  data.graph_edges.forEach((e) => { if (adj.has(e.from) && adj.has(e.to)) { adj.get(e.from).push(e.to); adj.get(e.to).push(e.from); } });
  const entrances = data.buildings.map((b) => b.entrance_node).filter((n) => nodes.has(n));
  if (entrances.length) {
    const seen = new Set([entrances[0]]), q = [entrances[0]];
    while (q.length) for (const nb of adj.get(q.shift())) if (!seen.has(nb)) { seen.add(nb); q.push(nb); }
    entrances.forEach((n) => { if (!seen.has(n)) errs.push('المدخل غير متصل بالرسم: ' + n); });
  }
  const b = data.bounds;
  data.buildings.forEach((x) => {
    const l = x.location;
    if (l.lat < b.southwest.lat || l.lat > b.northeast.lat || l.lng < b.southwest.lng || l.lng > b.northeast.lng) errs.push(`البناية ${x.id} خارج bounds`);
  });
  if (errs.length) { console.error(`✗ ${id}: ${errs.length} مشكلة`); errs.forEach((e) => console.error('  - ' + e)); process.exit(1); }
  console.log(`✓ ${id}: سليم (${data.buildings.length} بنايات، ${nodes.size} عقدة، ${data.graph_edges.length} حافة)`);
} else { console.error('أمر غير معروف: ' + cmd); process.exit(2); }
