/* router.js — بناء الرسم البياني وخوارزمية Dijkstra لأقصر مسار مشي */
(function (global) {
  'use strict';

  const WALK_SPEED = 1.4; // م/ث

  /** المسافة بالأمتار بين نقطتين {lat,lng} (Haversine) */
  function haversine(a, b) {
    const R = 6371000;
    const rad = Math.PI / 180;
    const dLat = (b.lat - a.lat) * rad;
    const dLng = (b.lng - a.lng) * rad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }

  /** يبني قائمة الجوار من graph_nodes/graph_edges. الحواف ثنائية الاتجاه افتراضياً. */
  function buildGraph(nodes, edges, opts) {
    const accessibleOnly = !!(opts && opts.accessibleOnly);
    const byId = new Map();
    const adj = new Map();
    nodes.forEach((n) => { byId.set(n.id, n); adj.set(n.id, []); });
    edges.forEach((e) => {
      if (!byId.has(e.from) || !byId.has(e.to)) return; // حافة تالفة: تُتجاهل
      if (accessibleOnly && e.accessible === false) return;
      const w = typeof e.weight === 'number' ? e.weight : haversine(byId.get(e.from), byId.get(e.to));
      adj.get(e.from).push({ to: e.to, w });
      if (e.bidirectional !== false) adj.get(e.to).push({ to: e.from, w });
    });
    return { nodes: byId, adj };
  }

  /** كومة صغرى (Min-Heap) بسيطة لقائمة الأولوية */
  class MinHeap {
    constructor() { this.a = []; }
    get size() { return this.a.length; }
    push(item) {
      const a = this.a; a.push(item);
      let i = a.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (a[p].d <= a[i].d) break;
        [a[p], a[i]] = [a[i], a[p]]; i = p;
      }
    }
    pop() {
      const a = this.a; const top = a[0]; const last = a.pop();
      if (a.length) {
        a[0] = last; let i = 0;
        for (;;) {
          const l = 2 * i + 1, r = l + 1; let m = i;
          if (l < a.length && a[l].d < a[m].d) m = l;
          if (r < a.length && a[r].d < a[m].d) m = r;
          if (m === i) break;
          [a[m], a[i]] = [a[i], a[m]]; i = m;
        }
      }
      return top;
    }
  }

  /**
   * Dijkstra: أقصر مسار بين عقدتين.
   * @returns {{path:string[], distance:number}|null} null إذا لا يوجد مسار.
   */
  function shortestPath(graph, from, to) {
    if (!graph.nodes.has(from) || !graph.nodes.has(to)) return null;
    if (from === to) return { path: [from], distance: 0 };
    const dist = new Map([[from, 0]]);
    const prev = new Map();
    const heap = new MinHeap();
    heap.push({ id: from, d: 0 });
    while (heap.size) {
      const { id, d } = heap.pop();
      if (d > (dist.get(id) ?? Infinity)) continue; // مدخل قديم
      if (id === to) break;
      for (const { to: nb, w } of graph.adj.get(id)) {
        const nd = d + w;
        if (nd < (dist.get(nb) ?? Infinity)) {
          dist.set(nb, nd); prev.set(nb, id); heap.push({ id: nb, d: nd });
        }
      }
    }
    if (!dist.has(to)) return null;
    const path = [to];
    while (path[0] !== from) path.unshift(prev.get(path[0]));
    return { path, distance: dist.get(to) };
  }

  /** أقرب عقدة في الرسم إلى نقطة {lat,lng} */
  function nearestNode(graph, point) {
    let best = null, bd = Infinity;
    graph.nodes.forEach((n) => {
      const d = haversine(point, n);
      if (d < bd) { bd = d; best = n; }
    });
    return best ? { node: best, distance: bd } : null;
  }

  /** إسقاط نقطة p على القطعة a→b (إحداثيات {lat,lng}) بتقريب مستوٍ محلي. يعيد {point, dist(م), t∈[0,1]} */
  function projectOnSegment(p, a, b) {
    const mLat = 111320, mLng = 111320 * Math.cos(p.lat * Math.PI / 180);
    const ax = (a.lng - p.lng) * mLng, ay = (a.lat - p.lat) * mLat;
    const bx = (b.lng - p.lng) * mLng, by = (b.lat - p.lat) * mLat;
    const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
    const t = len2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
    const qx = ax + t * dx, qy = ay + t * dy;
    return { point: { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t }, dist: Math.hypot(qx, qy), t };
  }

  /** طول مسار [[lat,lng],...] بالأمتار */
  function pathLength(pts) {
    let d = 0;
    for (let i = 1; i < pts.length; i++) d += haversine({ lat: pts[i - 1][0], lng: pts[i - 1][1] }, { lat: pts[i][0], lng: pts[i][1] });
    return d;
  }

  /** أقرب نقطة على مسار [[lat,lng],...] لنقطة المستخدم: {index: رقم القطعة، point, dist} */
  function snapToPath(pts, ll) {
    let best = null;
    for (let i = 0; i < pts.length - 1; i++) {
      const s = projectOnSegment(ll, { lat: pts[i][0], lng: pts[i][1] }, { lat: pts[i + 1][0], lng: pts[i + 1][1] });
      if (!best || s.dist < best.dist) best = { index: i, point: s.point, dist: s.dist };
    }
    return best;
  }

  /**
   * أقصر مسار من نقطة حرة (موقع المستخدم) إلى عقدة وجهة: نُسقط الموقع على أقرب حافة في الرسم
   * ونجرّب طرفيها، فلا يرجع المسار إلى عقدة "خلف" المستخدم دون داعٍ.
   * @returns {{pts:number[][], distance:number}|null}
   */
  function routeFromPoint(graph, ll, destNode) {
    let edge = null;
    graph.adj.forEach((list, from) => list.forEach(({ to }) => {
      const s = projectOnSegment(ll, graph.nodes.get(from), graph.nodes.get(to));
      if (!edge || s.dist < edge.dist) edge = { from, to, dist: s.dist };
    }));
    if (!edge) return null;
    let best = null;
    [edge.from, edge.to].forEach((id) => {
      const sp = shortestPath(graph, id, destNode);
      if (!sp) return;
      const n = graph.nodes.get(id);
      const total = haversine(ll, n) + sp.distance;
      if (!best || total < best.total) best = { total, id, sp };
    });
    if (!best) return null;
    const pts = [[ll.lat, ll.lng]].concat(best.sp.path.map((id) => { const n = graph.nodes.get(id); return [n.lat, n.lng]; }));
    return { pts, distance: pathLength(pts) };
  }

  /** الاتجاه (درجات من الشمال مع عقارب الساعة) من a إلى b */
  function bearing(a, b) {
    const k = Math.PI / 180, dl = (b.lng - a.lng) * k;
    const y = Math.sin(dl) * Math.cos(b.lat * k);
    const x = Math.cos(a.lat * k) * Math.sin(b.lat * k) - Math.sin(a.lat * k) * Math.cos(b.lat * k) * Math.cos(dl);
    return (Math.atan2(y, x) / k + 360) % 360;
  }

  /** النقطة على مسار [[lat,lng],...] التي تبعد m متراً عن بدايته (أو نهايته إن كان أقصر) */
  function pointAlong(pts, m) {
    let acc = 0;
    for (let i = 1; i < pts.length; i++) {
      const a = { lat: pts[i - 1][0], lng: pts[i - 1][1] }, b = { lat: pts[i][0], lng: pts[i][1] }, d = haversine(a, b);
      if (acc + d >= m && d > 0) { const t = (m - acc) / d; return { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t }; }
      acc += d;
    }
    const l = pts[pts.length - 1]; return { lat: l[0], lng: l[1] };
  }

  const walkingSeconds = (m) => m / WALK_SPEED;

  function formatDistance(m) {
    return m < 1000 ? Math.round(m) + ' م' : (m / 1000).toFixed(2) + ' كم';
  }

  function formatDuration(sec) {
    const min = Math.max(1, Math.round(sec / 60));
    if (min === 1) return 'دقيقة واحدة';
    if (min === 2) return 'دقيقتان';
    if (min <= 10) return min + ' دقائق';
    if (min < 60) return min + ' دقيقة';
    return Math.floor(min / 60) + ' س ' + (min % 60) + ' د';
  }

  global.Router = { WALK_SPEED, haversine, buildGraph, shortestPath, nearestNode, projectOnSegment, bearing, pointAlong, pathLength, snapToPath, routeFromPoint, walkingSeconds, formatDistance, formatDuration };
})(window);
