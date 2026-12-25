// Serves the app's own files to the window as app://ui/... so nothing is loaded from the internet.
const { protocol, net } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ROOT = path.join(__dirname, '..', '..');
const MOUNTS = {
  core: path.join(ROOT, 'vendor', 'core'),
  serif: path.join(ROOT, 'node_modules', '@fontsource-variable', 'noto-serif-sc'),
  sans: path.join(ROOT, 'node_modules', '@fontsource-variable', 'noto-sans-sc'),
};
const UI = path.join(ROOT, 'src', 'renderer');
const CSP = "default-src 'none'; script-src 'self' blob: 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self'; connect-src 'self' blob: data:; media-src blob:; worker-src blob:; frame-src 'self'; base-uri 'none'; form-action 'none'";

function register() {
  protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);
}
function handle(ses, extra = {}) {
  ses.protocol.handle('app', async (req) => {
    const url = new URL(req.url);
    const parts = decodeURIComponent(url.pathname).split('/').filter(Boolean);
    if (extra[parts[0]]) return extra[parts[0]](parts.slice(1), url);
    const base = MOUNTS[parts[0]] ? MOUNTS[parts.shift()] : UI;
    const file = path.normalize(path.join(base, ...parts));
    if (file !== base && !file.startsWith(base + path.sep)) return new Response('', { status: 403 });
    try {
      const res = await net.fetch(pathToFileURL(file).href);
      const headers = new Headers(res.headers);
      if (file.endsWith('.html')) headers.set('content-security-policy', CSP);
      if (file.endsWith('.wasm')) headers.set('content-type', 'application/wasm');
      return new Response(res.body, { status: res.status, headers });
    } catch { return new Response('', { status: 404 }); }
  });
}
module.exports = { register, handle, UI };
