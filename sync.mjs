import fs from 'node:fs';
import path from 'node:path';

const SOURCE_HTML = 'E:/kubernetes-handbook/dist/index.html';
const SOURCE_PDF = 'E:/kubernetes-handbook/dist/Kubernetes-in-the-AI-Era-Preview.pdf';
const TARGET_DIR = path.resolve('E:/kubernetes-handbook-web');
const TARGET_HTML = path.join(TARGET_DIR, 'index.html');
const TARGET_PDF = path.join(TARGET_DIR, 'Kubernetes-in-the-AI-Era-Preview.pdf');

if (!fs.existsSync(SOURCE_HTML)) {
  console.error(`[sync] Source HTML not found: ${SOURCE_HTML}`);
  process.exit(1);
}

let html = fs.readFileSync(SOURCE_HTML, 'utf8');

// Inject web-addons.css before </head>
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
    '<button class="print-btn" onclick="window.print()">Print / Save as PDF</button>\n    <a class="sidebar-pdf-link" href="./Kubernetes-in-the-AI-Era-Preview.pdf" target="_blank" rel="noopener">Download PDF Version</a>'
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
