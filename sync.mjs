import fs from 'node:fs';
import path from 'node:path';
import { Marked } from 'file:///E:/kubernetes-handbook/node_modules/marked/lib/marked.esm.js';
import hljs from 'file:///E:/kubernetes-handbook/node_modules/highlight.js/es/index.js';

const SOURCE_ROOT = 'E:/kubernetes-handbook';
const SOURCE_HTML = path.join(SOURCE_ROOT, 'dist/index.html');
const SOURCE_PDF = path.join(SOURCE_ROOT, 'dist/Kubernetes-in-the-AI-Era-30-Day-Handbook.pdf');
const QBANK_ROOT = 'E:/cka-practice/CKA-2026-Practice-Bank';
const TARGET_DIR = path.resolve('E:/kubernetes-handbook-web');
const TARGET_HTML = path.join(TARGET_DIR, 'index.html');
const TARGET_PDF = path.join(TARGET_DIR, 'Kubernetes-in-the-AI-Era-30-Day-Handbook.pdf');
const STALE_PREVIEW_PDF = path.join(TARGET_DIR, 'Kubernetes-in-the-AI-Era-Preview.pdf');

if (!fs.existsSync(SOURCE_HTML)) {
  console.error(`[sync] Source HTML not found: ${SOURCE_HTML}`);
  process.exit(1);
}

function slugify(text) {
  return String(text)
    .toLowerCase()
    .replace(/<[^>]+>/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function renderQuestionBankSection() {
  const banks = [
    {
      id: 'qbank-vj-2025',
      title: 'Question Bank 1: VJ 2025-v2 Real Exam Questions (17 Qs)',
      file: path.join(QBANK_ROOT, 'sources-index/vj-2025-v2-catalog.md')
    },
    {
      id: 'qbank-sandeep-2026',
      title: 'Question Bank 2: Sandeep 2026 Prep Labs (18 Labs)',
      file: path.join(QBANK_ROOT, 'sources-index/sandeep-2026-catalog.md')
    },
    {
      id: 'qbank-platformlab',
      title: 'Question Bank 3: PlatformLab CKA Catalog (80 Scenarios)',
      file: path.join(QBANK_ROOT, 'sources-index/platformlab-catalog.md')
    },
    {
      id: 'qbank-node-admin',
      title: 'Question Bank 4: Node & Control Plane Admin Drills',
      file: path.join(QBANK_ROOT, 'node-admin-drills/README.md')
    }
  ];

  const used = new Set();
  const uniqueSlug = (base) => {
    let s = base || 'section';
    let i = 2;
    while (used.has(s)) s = `${base}-${i++}`;
    used.add(s);
    return s;
  };

  const parts = [];
  for (const bank of banks) {
    if (!fs.existsSync(bank.file)) {
      console.warn(`[sync] Question bank file not found, skipping: ${bank.file}`);
      continue;
    }
    const rawMd = fs.readFileSync(bank.file, 'utf8').replace(/^#\s+[^\r\n]+\r?\n/, '');
    const marked = new Marked({
      gfm: true,
      breaks: false,
      renderer: {
        heading({ tokens, depth }) {
          const htmlText = this.parser.parseInline(tokens);
          const plainText = htmlText.replace(/<[^>]+>/g, '').trim();
          const id = uniqueSlug(`${bank.id}-${slugify(plainText)}`);
          return `<h${depth} id="${id}">${htmlText}</h${depth}>\n`;
        },
        code({ text, lang }) {
          const language = (lang || '').trim().toLowerCase();
          if (!language || language === 'text' || language === 'ascii' || language === 'plaintext') {
            return `<pre><code class="language-plaintext">${escapeHtml(text)}</code></pre>\n`;
          }
          if (hljs.getLanguage(language)) {
            const highlighted = hljs.highlight(text, { language }).value;
            return `<pre><code class="hljs language-${language}">${highlighted}</code></pre>\n`;
          }
          return `<pre><code class="hljs">${escapeHtml(text)}</code></pre>\n`;
        }
      }
    });

    const rendered = marked.parse(rawMd);
    parts.push(
      `<article class="chapter-block qbank-block" id="${bank.id}">\n` +
      `<div class="back-to-toc"><a href="#toc">&uarr; Back to Table of Contents</a></div>\n` +
      `<h1 id="${bank.id}-title">${escapeHtml(bank.title)}</h1>\n` +
      `<div class="qbank-source-note">Source: <code>CKA-2026-Practice-Bank</code> &bull; Interactive auto-graded mocks live in local <strong>CK-X Simulator</strong> (<code>cka-003</code>–<code>cka-006</code>).</div>\n` +
      rendered +
      `\n</article>`
    );
  }

  return parts.length > 0
    ? `\n    <!-- PART III: CKA 2026 QUESTION BANK & DRILLS -->\n    <section id="part-qbank">\n${parts.join('\n')}\n    </section>\n`
    : '';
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

// Inject Part III: CKA 2026 Question Bank right before </main>
const qbankHtml = renderQuestionBankSection();
if (qbankHtml && !html.includes('id="part-qbank"')) {
  html = html.replace('  </main>', `${qbankHtml}  </main>`);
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
