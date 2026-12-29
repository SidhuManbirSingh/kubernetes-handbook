import fs from 'node:fs';
import path from 'node:path';

const SOURCE_ROOT = 'E:/kubernetes-handbook';
const SOURCE_HTML = path.join(SOURCE_ROOT, 'dist/index.html');
const SOURCE_PDF = path.join(SOURCE_ROOT, 'dist/Kubernetes-in-the-AI-Era-30-Day-Handbook.pdf');
const TARGET_DIR = path.resolve('E:/kubernetes-handbook-web');
const TARGET_HTML = path.join(TARGET_DIR, 'index.html');
const TARGET_PDF = path.join(TARGET_DIR, 'Kubernetes-in-the-AI-Era-30-Day-Handbook.pdf');
const STALE_PREVIEW_PDF = path.join(TARGET_DIR, 'Kubernetes-in-the-AI-Era-Preview.pdf');

if (!fs.existsSync(SOURCE_HTML)) {
  console.error(`[sync] Source HTML not found: ${SOURCE_HTML}`);
  process.exit(1);
}

let html = fs.readFileSync(SOURCE_HTML, 'utf8');

// Ensure safe-area viewport-fit=cover for iPhone notch/home indicator
html = html.replace(
  '<meta name="viewport" content="width=device-width, initial-scale=1.0" />',
  '<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />'
);

// Inject zero-flash theme script + web-addons.css before </head>
const themeInitScript = `<script>(function(){try{var t=localStorage.getItem('k8s_handbook_theme_v1');if(!t)t=window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';document.documentElement.setAttribute('data-theme',t);}catch(e){}})();</script>`;
if (!html.includes('k8s_handbook_theme_v1')) {
  html = html.replace('</head>', `  ${themeInitScript}\n</head>`);
}
if (!html.includes('./assets/web-addons.css')) {
  html = html.replace(
    '</head>',
    '  <link rel="stylesheet" href="./assets/web-addons.css" />\n</head>'
  );
}

// Inject sidebar Download PDF link right under the Print button
if (!html.includes('sidebar-pdf-link')) {
  html = html.replace(
    '<button class="print-btn" onclick="window.print()">Print / Save as PDF</button>',
    '<button class="print-btn" onclick="window.print()">Print / Save as PDF</button>\n    <a class="sidebar-pdf-link" href="./Kubernetes-in-the-AI-Era-30-Day-Handbook.pdf" target="_blank" rel="noopener">Download Full 30-Day PDF</a>'
  );
}

// Inject web-addons.js before </body>
if (!html.includes('./assets/web-addons.js')) {
  html = html.replace(
    '</body>',
    '  <script src="./assets/web-addons.js" defer></script>\n</body>'
  );
}

fs.writeFileSync(TARGET_HTML, html, 'utf8');
console.log(`[sync] Wrote ${TARGET_HTML} (${(fs.statSync(TARGET_HTML).size / 1024).toFixed(1)} KB)`);

if (fs.existsSync(SOURCE_PDF)) {
  fs.copyFileSync(SOURCE_PDF, TARGET_PDF);
  console.log(`[sync] Copied ${TARGET_PDF} (${(fs.statSync(TARGET_PDF).size / 1024).toFixed(1)} KB)`);
}

if (fs.existsSync(STALE_PREVIEW_PDF)) {
  fs.unlinkSync(STALE_PREVIEW_PDF);
  console.log(`[sync] Removed stale preview PDF: ${STALE_PREVIEW_PDF}`);
}

// Sync full source, labs, scripts, and package.json
for (const dir of ['src', 'labs', 'scripts']) {
  const srcPath = path.join(SOURCE_ROOT, dir);
  const dstPath = path.join(TARGET_DIR, dir);
  fs.rmSync(dstPath, { recursive: true, force: true });
  fs.cpSync(srcPath, dstPath, { recursive: true, force: true });
  console.log(`[sync] Synced ${dir}/`);
}

fs.copyFileSync(path.join(SOURCE_ROOT, 'package.json'), path.join(TARGET_DIR, 'package.json'));
console.log('[sync] Copied package.json');
