import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT || 4173);

const MIME = {
  '.svg': 'image/svg+xml; charset=utf-8',
  '.png': 'image/png',
  '.html': 'text/html; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};

function renderCards() {
  const card = (name, alt, width = '100%') =>
    `<img src="/profile/cards/${name}-dark.svg" alt="${alt}" style="width:${width};height:auto;display:block;" />`;

  return `
    <div class="stack">
      ${card('header', 'Header')}
      ${card('about', 'About')}
      ${card('stack', 'Stack')}
      <div class="pair">
        ${card('stats', 'Stats', '100%')}
        ${card('languages', 'Languages', '100%')}
      </div>
      ${card('streak', 'Streak')}
      ${card('projects-heading', 'Projects heading')}
      <div class="pair">
        ${card('project-1', 'Project 1', '100%')}
        ${card('project-2', 'Project 2', '100%')}
      </div>
      <div class="pair">
        ${card('project-3', 'Project 3', '100%')}
        ${card('project-4', 'Project 4', '100%')}
      </div>
      <div class="links">
        ${card('link-1', 'Link 1', '100%')}
        ${card('link-2', 'Link 2', '100%')}
        ${card('link-3', 'Link 3', '100%')}
        ${card('link-4', 'Link 4', '100%')}
      </div>
      ${card('footer', 'Footer')}
    </div>
  `;
}

const HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Dekshith14 — Profile Cards Preview (Dark)</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: ui-sans-serif, system-ui, -apple-system, sans-serif; background: #090b0f; color: #f3f3f3; }
    .toolbar {
      position: sticky; top: 0; z-index: 10;
      display: flex; align-items: center; justify-content: space-between;
      padding: 12px 20px; background: rgba(13,17,23,0.92); backdrop-filter: blur(8px);
      border-bottom: 1px solid #262c36;
    }
    .toolbar strong { font-size: 14px; }
    .badge { font-size: 12px; color: #a98f8b; }
    .canvas { padding: 28px 16px 56px; display: flex; justify-content: center; }
    .sheet {
      width: 100%; max-width: 896px;
      border-radius: 12px; padding: 24px;
      border: 1px solid #30363d; background: #0d1117;
    }
    .stack { display: flex; flex-direction: column; gap: 12px; }
    .pair { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
    .links { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; }
    @media (max-width: 720px) {
      .pair { grid-template-columns: 1fr; }
      .links { grid-template-columns: repeat(2, 1fr); }
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <strong>Dekshith14 · GitHub Profile README Preview</strong>
    <span class="badge">Dark Mode · 896px README width</span>
  </div>
  <div class="canvas">
    <section class="sheet">
      ${renderCards()}
    </section>
  </div>
</body>
</html>`;

const server = http.createServer(async (req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  if (urlPath === '/' || urlPath === '/index.html') {
    res.writeHead(200, { 'Content-Type': MIME['.html'] });
    res.end(HTML);
    return;
  }

  const safePath = path.normalize(urlPath).replace(/^(\.\.[/\\])+/, '');
  const fullPath = path.join(ROOT_DIR, safePath);
  if (!fullPath.startsWith(ROOT_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  try {
    const data = await fs.readFile(fullPath);
    const ext = path.extname(fullPath);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(data);
  } catch {
    res.writeHead(404);
    res.end('Not found');
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[preview] Running at http://127.0.0.1:${PORT}/`);
});
