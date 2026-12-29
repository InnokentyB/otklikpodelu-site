import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';

const root = new URL('./', import.meta.url);
const SLUG_RE = /^[a-z0-9-]+$/;

const STATIC_ROUTES = new Map([
  ['/', ['public/landing.html', 'text/html; charset=utf-8', 'public, max-age=300']],
  ['/favicon.svg', ['public/favicon.svg', 'image/svg+xml', 'public, max-age=3600']],
  ['/checklist.txt', ['public/checklist.txt', 'text/plain; charset=utf-8', 'public, max-age=300']],
  ['/checklist.js', ['public/checklist.js', 'text/javascript; charset=utf-8', 'public, max-age=300']],
  ['/site.css', ['public/site.css', 'text/css; charset=utf-8', 'public, max-age=3600']],
  ['/guides.css', ['public/guides.css', 'text/css; charset=utf-8', 'public, max-age=3600']],
  ['/robots.txt', ['public/robots.txt', 'text/plain; charset=utf-8', 'public, max-age=3600']],
  ['/sitemap.xml', ['public/sitemap.xml', 'application/xml; charset=utf-8', 'public, max-age=3600']],
  ['/privacy', ['docs/privacy.txt', 'text/html; charset=utf-8', 'public, max-age=300']],
  ['/terms', ['docs/terms.txt', 'text/html; charset=utf-8', 'public, max-age=300']],
  ['/ai-consent', ['docs/ai-consent.txt', 'text/html; charset=utf-8', 'public, max-age=300']],
  ['/cookies', ['docs/cookies.txt', 'text/html; charset=utf-8', 'public, max-age=300']],
  ['/blog/', ['public/blog/index.html', 'text/html; charset=utf-8', 'public, max-age=300']],
]);

const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escape = text => text.replace(/[&<>"']/g, character => entities[character]);

function legalPage(source, pathname) {
  const descriptions = {
    '/terms': 'Как пользоваться карьерными гайдами и чек-листом при подготовке отклика.',
    '/cookies': 'Использование кеша браузера и файлов cookie на сайте «Отклик по делу».',
    '/privacy': 'Как обрабатываются данные посетителей и куда направлять обращения оператору.',
    '/ai-consent': 'Чек-лист работает в браузере. Сайт не передаёт текст требований или примеры опыта моделям ИИ.',
  };
  const [title, ...paragraphs] = source.trim().split(/\n\s*\n/);
  const content = paragraphs.map(paragraph => '<p>' + escape(paragraph)
    .replaceAll('info@otklikpodelu.ru', '<a href="mailto:info@otklikpodelu.ru">info@otklikpodelu.ru</a>')
    .replaceAll('\n', '<br>') + '</p>').join('\n');
  return `<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)}</title>
<meta name="description" content="${descriptions[pathname]}">
<link rel="canonical" href="https://otklikpodelu.ru${pathname}"><link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="stylesheet" href="/site.css"></head>
<body><a class="skip-link" href="#main">К основному содержимому</a>
<header><a href="/" class="site-brand"><span class="site-mark" aria-hidden="true"></span>Отклик по делу</a></header>
<main id="main" class="legal" tabindex="-1"><h1>${escape(title)}</h1>${content}<a href="/#documents">Все документы</a></main>
</body></html>`;
}

export function createSiteServer() {
  return createServer(async (req, res) => {
    const pathname = (req.url || '/').split('?')[0];

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; script-src 'self'; connect-src 'none'; style-src 'self'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    );

    if (!['GET', 'HEAD'].includes(req.method || '')) {
      res.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }

    if (pathname === '/early-access' || pathname === '/early-access/') {
      res.writeHead(302, { Location: '/#access', 'Cache-Control': 'no-store' }).end();
      return;
    }

    if (pathname === '/health') {
      res.setHeader('X-Robots-Tag', 'noindex');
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
        const file = await readFile(new URL(relPath, root));
        const body = relPath.startsWith('docs/') ? legalPage(file.toString('utf8'), pathname) : file;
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
