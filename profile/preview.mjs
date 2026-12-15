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

function renderCards(mode) {
  const card = (name, alt, width = '100%') =>
    `<img src="/profile/cards/${name}-${mode}.svg" alt="${alt}" style="width:${width};height:auto;display:block;" />`;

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
  <title>Dekshith14 — Profile Cards Preview</title>
  <style>
    :root { --bg: #0d1117; --panel: #161b22; --border: #30363d; --fg: #e6edf3; --muted: #8b949e; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: ui-sans-serif, system-ui, -apple-system, sans-serif; background: #1e1e1e; color: #f3f3f3; }
    .toolbar {
      position: sticky; top: 0; z-index: 10;
      display: flex; align-items: center; justify-content: space-between;
      padding: 12px 20px; background: rgba(24,24,24,0.92); backdrop-filter: blur(8px);
      border-bottom: 1px solid #333;
    }
    .toolbar strong { font-size: 14px; }
    .tabs { display: flex; gap: 8px; }
    button {
      border: 1px solid #444; background: #2a2a2a; color: #eee;
      padding: 6px 12px; border-radius: 6px; font-size: 13px; cursor: pointer;
    }
    button.active { background: #e1141a; border-color: #e1141a; color: #fff; font-weight: 600; }
    .canvas { padding: 28px 16px 56px; display: flex; justify-content: center; gap: 24px; flex-wrap: wrap; }
    .sheet {
      width: 100%; max-width: 896px; /* GitHub README content width */
      border-radius: 12px; padding: 24px;
      border: 1px solid #d0d7de; background: #ffffff;
    }
    .sheet.dark { background: #0d1117; border-color: #30363d; }
    .sheet-label {
      font-size: 12px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.08em;
      margin: 0 0 14px; color: #57606a;
    }
    .sheet.dark .sheet-label { color: #8b949e; }
    .stack { display: flex; flex-direction: column; gap: 12px; }
    .pair { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
    .links { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; }
    .hidden { display: none; }
    @media (max-width: 720px) {
      .pair { grid-template-columns: 1fr; }
      .links { grid-template-columns: repeat(2, 1fr); }
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <strong>Dekshith14 · GitHub Profile README Preview (896px README width)</strong>
    <div class="tabs">
      <button data-mode="light" class="active">Light</button>
      <button data-mode="dark">Dark</button>
      <button data-mode="both">Both</button>
    </div>
  </div>
  <div class="canvas">
    <section id="light" class="sheet">
      <p class="sheet-label">GitHub Light Mode</p>
      ${renderCards('light')}
    </section>
    <section id="dark" class="sheet dark hidden">
      <p class="sheet-label">GitHub Dark Mode</p>
      ${renderCards('dark')}
    </section>
  </div>
  <script>
    const buttons = document.querySelectorAll('button[data-mode]');
    const light = document.getElementById('light');
    const dark = document.getElementById('dark');
    buttons.forEach(btn => {
      btn.addEventListener('click', () => {
        buttons.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        const m = btn.dataset.mode;
        light.classList.toggle('hidden', m === 'dark');
        dark.classList.toggle('hidden', m === 'light');
      });
    });
  </script>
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
