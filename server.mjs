import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';

const root = new URL('./', import.meta.url);
const SLUG_RE = /^[a-z0-9-]+$/;

const STATIC_ROUTES = new Map([
  ['/', ['public/landing.html', 'text/html; charset=utf-8', 'public, max-age=300']],
  ['/site.css', ['public/site.css', 'text/css; charset=utf-8', 'public, max-age=3600']],
  ['/guides.css', ['public/guides.css', 'text/css; charset=utf-8', 'public, max-age=3600']],
  ['/robots.txt', ['public/robots.txt', 'text/plain; charset=utf-8', 'public, max-age=3600']],
  ['/sitemap.xml', ['public/sitemap.xml', 'application/xml; charset=utf-8', 'public, max-age=3600']],
  ['/privacy', ['docs/privacy.txt', 'text/plain; charset=utf-8', 'public, max-age=300']],
  ['/terms', ['docs/terms.txt', 'text/plain; charset=utf-8', 'public, max-age=300']],
  ['/ai-consent', ['docs/ai-consent.txt', 'text/plain; charset=utf-8', 'public, max-age=300']],
  ['/cookies', ['docs/cookies.txt', 'text/plain; charset=utf-8', 'public, max-age=300']],
  ['/blog/', ['public/blog/index.html', 'text/html; charset=utf-8', 'public, max-age=300']],
]);

export function createSiteServer() {
  return createServer(async (req, res) => {
    const pathname = (req.url || '/').split('?')[0];

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; style-src 'self'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    );

    if (!['GET', 'HEAD'].includes(req.method || '')) {
      res.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }

    if (pathname === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(req.method === 'HEAD' ? undefined : JSON.stringify({ status: 'ok' }));
      return;
    }

    if (pathname === '/blog') {
      res.writeHead(301, { Location: '/blog/' }).end();
      return;
    }

    const staticHit = STATIC_ROUTES.get(pathname);
    if (staticHit) {
      const [relPath, contentType, cacheControl] = staticHit;
      try {
        const body = await readFile(new URL(relPath, root));
        res.writeHead(200, { 'Content-Type': contentType, 'Cache-Control': cacheControl });
        res.end(req.method === 'HEAD' ? undefined : body);
      } catch {
        res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Service Unavailable');
      }
      return;
    }

    const blogMatch = /^\/blog\/([a-z0-9-]+)(\/?)$/.exec(pathname);
    if (blogMatch && SLUG_RE.test(blogMatch[1])) {
      if (!blogMatch[2]) {
        res.writeHead(301, { Location: `/blog/${blogMatch[1]}/` }).end();
        return;
      }
      try {
        const body = await readFile(new URL(`public/blog/${blogMatch[1]}/index.html`, root));
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=300' });
        res.end(req.method === 'HEAD' ? undefined : body);
      } catch {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Страница не найдена.');
      }
      return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Страница не найдена.');
  });
}

const isDirectExecution = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isDirectExecution) {
  const port = Number.parseInt(process.env.PORT || '8080', 10);
  const server = createSiteServer();
  server.listen(port, '0.0.0.0', () => {
    console.log(`otklikpodelu-site listening on 0.0.0.0:${port}`);
  });
  for (const signal of ['SIGTERM', 'SIGINT']) {
    process.on(signal, () => {
      server.close(() => process.exit(0));
    });
  }
}
