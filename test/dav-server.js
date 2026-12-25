// A small HTTPS WebDAV server over a folder, standing in for the NAS.
const https = require('node:https'), fs = require('node:fs'), path = require('node:path'), { execFileSync } = require('node:child_process');
function makeCert(dir) { const k = path.join(dir, 'k.pem'), c = path.join(dir, 'c.pem'); execFileSync('C:/Program Files/Git/usr/bin/openssl.exe', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', k, '-out', c, '-days', '30', '-subj', '/CN=UGREEN-TEST'], { stdio: 'ignore' }); return { key: fs.readFileSync(k), cert: fs.readFileSync(c) }; }
function serve(root, { key, cert, user = 'player', password = '测试 pw', readonly = [], mounts = {}, port: want, host = '127.0.0.1' }) {
  const log = [], good = 'Basic ' + Buffer.from(`${user}:${password}`).toString('base64');
  const srv = https.createServer({ key, cert }, (q, r) => {
    const p = decodeURIComponent(q.url).replace(/\/+$/, ''), hit = Object.keys(mounts).find((m) => p === m || p.startsWith(m + '/')), f = hit ? path.join(mounts[hit], p.slice(hit.length)) : path.join(root, p), end = (s, b = '', h = {}) => { r.writeHead(s, h); r.end(b); };
    log.push({ m: q.method, p, auth: q.headers.authorization === good });
    const parts = []; q.on('data', (d) => parts.push(d)); q.on('end', () => {
      if (q.headers.authorization !== good) return end(401, '', { 'www-authenticate': 'Basic realm="nas"' });
      const ro = !!hit || readonly.some((x) => p.startsWith(x)); if (ro && !['PROPFIND', 'GET'].includes(q.method)) return end(403);
      try {
        if (q.method === 'PROPFIND') {
          if (!fs.existsSync(f)) return end(404);
          const one = (full, href) => { const s = fs.statSync(full), d = s.isDirectory(); return `<D:response><D:href>${href.split('/').map(encodeURIComponent).join('/')}${d ? '/' : ''}</D:href><D:propstat><D:prop><D:resourcetype>${d ? '<D:collection/>' : ''}</D:resourcetype>${d ? '' : `<D:getcontentlength>${s.size}</D:getcontentlength><D:getetag>"${s.mtimeMs.toString(36)}-${s.size}"</D:getetag>`}</D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>`; };
          const s = fs.statSync(f); return end(207, `<?xml version="1.0"?><D:multistatus xmlns:D="DAV:">${one(f, p)}${s.isDirectory() ? fs.readdirSync(f).map((n) => one(path.join(f, n), p + '/' + n)).join('') + (p ? '' : Object.keys(mounts).map((m) => one(mounts[m], m)).join('')) : ''}</D:multistatus>`, { 'content-type': 'application/xml' });
        }
        if (q.method === 'GET') return fs.existsSync(f) ? end(200, fs.readFileSync(f)) : end(404);
        if (q.method === 'PUT') { if (!fs.existsSync(path.dirname(f))) return end(409); fs.writeFileSync(f, Buffer.concat(parts)); return end(201); }
        if (q.method === 'MKCOL') { if (fs.existsSync(f)) return end(405); fs.mkdirSync(f); return end(201); }
        if (q.method === 'DELETE') { if (!fs.existsSync(f)) return end(404); fs.rmSync(f, { recursive: true }); return end(204); }
        if (q.method === 'MOVE') { fs.renameSync(f, path.join(root, decodeURIComponent(new URL(q.headers.destination).pathname))); return end(201); }
      } catch (e) { return end(500, String(e)); }
      end(405);
    });
  });
  return new Promise((res) => srv.listen(want || 0, host, () => res({ port: srv.address().port, log, stop: () => { srv.closeAllConnections(); return new Promise((d) => srv.close(d)); } })));
}
module.exports = { serve, makeCert };
