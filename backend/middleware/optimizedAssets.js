const fs = require('node:fs');
const path = require('node:path');

function optimizedAssets(frontendDirectory) {
  const root = path.resolve(frontendDirectory);
  return function serveOptimizedAssets(req, res, next) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    let relativePath;
    try { relativePath = decodeURIComponent(req.path).replace(/^\/+/, ''); }
    catch { return next(); }
    const originalPath = path.resolve(root, relativePath);
    if (!originalPath.startsWith(`${root}${path.sep}`)) return next();

    const accept = req.get('accept') || '';
    if (/\bimage\/webp\b/i.test(accept) && /\.(?:jpe?g|png)$/i.test(originalPath)) {
      const webpPath = originalPath.replace(/\.(?:jpe?g|png)$/i, '.webp');
      if (fs.existsSync(webpPath)) {
        res.vary('Accept');
        res.set('Cache-Control', relativePath.startsWith('uploads/products/')
          ? 'public, max-age=31536000, immutable' : 'public, max-age=86400');
        return res.sendFile(webpPath);
      }
    }

    if (/\bbr\b/i.test(req.get('accept-encoding') || '') && /\.(?:js|css)$/i.test(originalPath)) {
      const brotliPath = `${originalPath}.br`;
      if (fs.existsSync(brotliPath)) {
        res.vary('Accept-Encoding');
        res.set('Content-Encoding', 'br');
        res.type(path.extname(originalPath));
        res.set('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
        return res.sendFile(brotliPath);
      }
    }
    return next();
  };
}

module.exports = optimizedAssets;
