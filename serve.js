// خادم ملفات ثابتة صغير للتطوير المحلي (بدون أي اعتماديات). التشغيل: node serve.js [port]
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const PORT = Number(process.argv[2]) || 8080;
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml', '.webp': 'image/webp', '.ico': 'image/x-icon'
};

/** حفظ الرسم من tools/graph-editor.html: POST /__graph/<tenant-id> (محلي فقط، يغيّر graph_nodes/graph_edges فقط) */
function saveGraph(req, res, id) {
  const host = String(req.headers.host || '');
  if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host) || req.headers['x-unimap-editor'] !== '1' || !/^[a-z0-9-]+$/.test(id)) { res.writeHead(403); return res.end('Forbidden'); }
  let body = '';
  req.on('data', (c) => { body += c; if (body.length > 5e6) req.destroy(); });
  req.on('end', () => {
    try {
      const file = path.join(ROOT, 'data', 'tenants', id + '.json');
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      const g = JSON.parse(body);
      if (!Array.isArray(g.graph_nodes) || !Array.isArray(g.graph_edges)) throw new Error('bad payload');
      data.graph_nodes = g.graph_nodes; data.graph_edges = g.graph_edges;
      fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
      res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"ok":true}');
    } catch (e) { res.writeHead(400); res.end('Bad request'); }
  });
}

http.createServer((req, res) => {
  const m = req.method === 'POST' && /^\/__graph\/([^/?]+)/.exec(req.url);
  if (m) return saveGraph(req, res, m[1]);
  let rel;
  try { rel = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400); return res.end('Bad request'); }
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.normalize(path.join(ROOT, rel));
  // منع الخروج من مجلد المشروع، ومنع الوصول لمجلد .git
  if (!file.startsWith(ROOT + path.sep) || file.split(path.sep).includes('.git')) { res.writeHead(403); return res.end('Forbidden'); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}).listen(PORT, '127.0.0.1', () => console.log(`UniMap يعمل على: http://localhost:${PORT}/`));
