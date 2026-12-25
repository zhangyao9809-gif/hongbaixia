// Two places a library or save folder can live: a NAS over HTTPS WebDAV, or a folder Windows can open (local disk or \\NAS\share).
const https = require('node:https'), tls = require('node:tls'), net = require('node:net');
const fs = require('node:fs/promises'), path = require('node:path');

class StoreError extends Error { constructor(code, message, extra) { super(message); this.code = code; Object.assign(this, extra); } }
const enc = (p) => p.split('/').map(encodeURIComponent).join('/');
const decodeXml = (s) => s.replace(/&(lt|gt|amp|quot|apos|#\d+|#x[\da-f]+);/gi, (_, e) => ({ lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }[e] ?? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1)))));

// Accepts "192.168.1.10", "nas.local:5006/FC游戏" or a full https address. Plain http is refused: the password would be readable.
function normalizeUrl(text) {
  let s = String(text || '').trim();
  if (!s) return null;
  if (/^http:\/\//i.test(s)) throw new StoreError('HTTP', '这个地址没有加密。请在 NAS 的 WebDAV 里打开 HTTPS，再填 https:// 开头的地址。');
  const hadScheme = /^https:\/\//i.test(s);
  if (!hadScheme) s = 'https://' + s;
  let u; try { u = new URL(s); } catch { throw new StoreError('ADDRESS', '这个地址看不懂，像这样填：https://192.168.1.10:5006/FC游戏'); }
  if (u.username || u.password) throw new StoreError('ADDRESS', '账号和密码请填在下面两格里，不要写进地址。');
  if (!u.port && !(hadScheme && /:443(\/|$)/.test(s.slice(8)))) u.port = '5006';
  u.search = ''; u.hash = '';
  return u;
}
const isFolder = (s) => /^(\\\\|\/\/|[a-z]:[\\/])/i.test(String(s || '').trim());

class DavStore {
  constructor(url, { user, password, pins = [], timeout = 15000 }) {
    this.url = url; this.pins = pins; this.timeout = timeout; this.kind = 'dav';
    this.auth = 'Basic ' + Buffer.from(`${user}:${password}`, 'utf8').toString('base64');
    this.base = decodeURIComponent(url.pathname).replace(/\/+$/, '');
    this.agent = new https.Agent({ keepAlive: true, maxSockets: 6 });
    // The certificate is checked before the socket is handed over, so the password never reaches an unknown machine.
    this.agent.createConnection = (_o, cb) => {
      const host = url.hostname.replace(/^\[|\]$/g, '');
      const s = tls.connect({ host, port: Number(url.port) || 443, servername: net.isIP(host) ? '' : host, rejectUnauthorized: false, ALPNProtocols: ['http/1.1'] });
      const t = setTimeout(() => s.destroy(new StoreError('OFFLINE', '连不上这个地址')), this.connectTimeout || 6000);
      const fail = (e) => { clearTimeout(t); cb(e instanceof StoreError ? e : new StoreError('OFFLINE', '连不上这个地址', { cause: e })); };
      s.once('error', fail);
      s.once('secureConnect', () => {
        clearTimeout(t); s.removeListener('error', fail);
        const cert = s.getPeerCertificate(), fp = cert && cert.fingerprint256;
        if (s.authorized || (fp && this.pins.includes(fp))) { this.fingerprint = fp; return cb(null, s); }
        s.on('error', () => {}); s.destroy();
        cb(new StoreError('CERT', '还没有信任这台 NAS 的证书', { fingerprint: fp, subject: cert && cert.subject && cert.subject.CN }));
      });
    };
  }
  request(method, p, { body, headers = {}, ok = [200, 201, 204, 207] } = {}) {
    return new Promise((resolve, reject) => {
      const req = https.request({ method, agent: this.agent, host: this.url.hostname, port: this.url.port || 443, path: enc(this.base + p) || '/', headers: { authorization: this.auth, 'user-agent': 'hongbaixia', ...(body ? { 'content-length': body.length } : {}), ...headers } }, (res) => {
        const parts = []; res.on('data', (d) => parts.push(d)); res.on('error', reject);
        res.on('end', () => {
          const s = res.statusCode;
          if (ok.includes(s)) return resolve({ status: s, headers: res.headers, body: Buffer.concat(parts) });
          if (s === 401) return reject(new StoreError('AUTH', /digest/i.test(res.headers['www-authenticate'] || '') && !/basic/i.test(res.headers['www-authenticate']) ? 'NAS 要求的登录方式客户端还不支持（Digest）。' : '账号或密码不对'));
          if (s === 403) return reject(new StoreError('DENIED', '这个账号没有权限打开这里'));
          if (s === 404 || s === 409) return reject(new StoreError('MISSING', '找不到这个文件夹'));
          reject(new StoreError('HTTP' + s, `NAS 返回了错误 ${s}`));
        });
      });
      req.setTimeout(this.timeout, () => req.destroy(new StoreError('OFFLINE', 'NAS 太久没有回应')));
      req.on('error', (e) => reject(e instanceof StoreError ? e : new StoreError('OFFLINE', '和 NAS 的连接断了', { cause: e })));
      req.end(body);
    });
  }
  async list(dir = '') {
    const p = dir.replace(/\/+$/, '') + '/';
    const r = await this.request('PROPFIND', p, { headers: { depth: '1', 'content-type': 'application/xml' }, body: Buffer.from('<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/><d:getcontentlength/><d:getetag/><d:getlastmodified/></d:prop></d:propfind>') });
    const xml = r.body.toString('utf8'), out = [], self = (this.base + p).replace(/\/+$/, '');
    const pick = (b, tag) => { const m = new RegExp(`<(?:[\\w-]+:)?${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w-]+:)?${tag}>`, 'i').exec(b); return m ? decodeXml(m[1].trim()) : ''; };
    for (const [, b] of xml.matchAll(/<(?:[\w-]+:)?response(?:\s[^>]*)?>([\s\S]*?)<\/(?:[\w-]+:)?response>/gi)) {
      let href = pick(b, 'href'); try { href = decodeURIComponent(href.replace(/^https?:\/\/[^/]+/i, '')); } catch { continue; }
      href = href.replace(/\/+$/, ''); if (href === self) continue;
      const name = href.slice(href.lastIndexOf('/') + 1); if (!name) continue;
      const isDir = /<(?:[\w-]+:)?collection\s*\/?>/i.test(b), size = Number(pick(b, 'getcontentlength')) || 0;
      out.push({ name, path: p + name, dir: isDir, size, tag: [pick(b, 'getetag').replace(/^W\//, ''), pick(b, 'getlastmodified'), size].join('|') });
    }
    return out;
  }
  async get(p) { return (await this.request('GET', p)).body; }
  async put(p, buf) {
    const tmp = p + '.part';
    await this.request('PUT', tmp, { body: buf, headers: { 'content-type': 'application/octet-stream' } });
    await this.request('MOVE', tmp, { headers: { destination: `${this.url.protocol}//${this.url.host}${enc(this.base + p)}`, overwrite: 'T' } });
  }
  async remove(p) { await this.request('DELETE', p, { ok: [200, 204, 404] }); }
  async mkdir(p) { await this.request('MKCOL', p, { ok: [200, 201, 405] }); }
  sibling(name) { const up = this.base.replace(/\/[^/]*$/, ''); const u = new URL(this.url); u.pathname = enc(up + '/' + name); return this.clone(u); }
  clone(url) { const s = new DavStore(url, { user: '', password: '', pins: this.pins, timeout: this.timeout }); s.auth = this.auth; s.connectTimeout = this.connectTimeout; return s; }
  close() { this.agent.destroy(); }
}

class FolderStore {
  constructor(root) { this.root = path.win32.normalize(root.trim()).replace(/\\+$/, ''); this.kind = 'folder'; this.local = !this.root.startsWith('\\\\'); }
  at(p) { const f = path.win32.join(this.root, ...p.split('/').filter(Boolean)); if (f !== this.root && !f.startsWith(this.root + '\\')) throw new StoreError('ADDRESS', '路径越界'); return f; }
  wrap(e) { if (e instanceof StoreError) return e; if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return new StoreError('MISSING', '找不到这个文件夹'); if (e.code === 'EPERM' || e.code === 'EACCES') return new StoreError('DENIED', 'Windows 没有权限打开这里'); return new StoreError('OFFLINE', '打不开这个文件夹', { cause: e }); }
  async list(dir = '') {
    try {
      const at = this.at(dir), names = await fs.readdir(at, { withFileTypes: true });
      return await Promise.all(names.map(async (d) => { const isDir = d.isDirectory(), st = isDir ? null : await fs.stat(path.win32.join(at, d.name)); return { name: d.name, path: `${dir}/${d.name}`, dir: isDir, size: st ? st.size : 0, tag: st ? `${st.mtimeMs}|${st.size}` : '' }; }));
    } catch (e) { throw this.wrap(e); }
  }
  async get(p) { try { return await fs.readFile(this.at(p)); } catch (e) { throw this.wrap(e); } }
  async put(p, buf) { try { const f = this.at(p); await fs.writeFile(f + '.part', buf); await fs.rename(f + '.part', f); } catch (e) { throw this.wrap(e); } }
  async remove(p) { try { await fs.rm(this.at(p), { force: true }); } catch (e) { throw this.wrap(e); } }
  async mkdir(p) { try { await fs.mkdir(this.at(p)); } catch (e) { if (e.code !== 'EEXIST') throw this.wrap(e); } }
  sibling(name) { return new FolderStore(this.root.replace(/\\[^\\]*$/, '') + '\\' + name); }
  close() {}
}

// Lists every package. Extracted copies ("X" next to "X.zip") and folders starting with _ . @ # are skipped.
async function walk(store, match, dir = '', depth = 0) {
  const items = await store.list(dir), files = items.filter((i) => !i.dir && match.test(i.name));
  const zips = new Set(files.map((f) => f.name.replace(/\.[^.]+$/, '')));
  const dirs = depth >= 3 ? [] : items.filter((i) => i.dir && !/^[_.@#$]/.test(i.name) && !zips.has(i.name));
  const found = [...files];
  for (let i = 0; i < dirs.length; i += 6) for (const sub of await Promise.all(dirs.slice(i, i + 6).map((d) => walk(store, match, d.path, depth + 1)))) found.push(...sub);
  return found;
}
module.exports = { DavStore, FolderStore, StoreError, normalizeUrl, isFolder, walk };
