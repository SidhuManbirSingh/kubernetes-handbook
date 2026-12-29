import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { Marked } from 'marked';
import hljs from 'highlight.js';

const ROOT = path.resolve('E:/kubernetes-handbook');
const SRC = path.join(ROOT, 'src');
const DIST = path.join(ROOT, 'dist');
const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PDF_OUT = path.join(DIST, 'Kubernetes-in-the-AI-Era-30-Day-Handbook.pdf');
const HTML_OUT = path.join(DIST, 'index.html');

const htmlOnly = process.argv.includes('--html-only');

function slugify(text) {
  return text
    .toLowerCase()
    .replace(/<[^>]+>/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function decodeHtmlEntities(str) {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function escapeHtml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Parse Chrome-generated PDF /Catalog -> /Pages /Kids -> /Dests
 * to return a Map<anchorId, 1BasedPageNumber>.
 */
function extractPdfPageMap(pdfPath) {
  const buf = fs.readFileSync(pdfPath);
  const str = buf.toString('latin1');
  const objs = new Map();
  const objRe = /(\d+)\s+0\s+obj\b([\s\S]*?)endobj/g;
  let m;
  while ((m = objRe.exec(str)) !== null) {
    objs.set(Number(m[1]), m[2]);
  }

  const pagesOrder = [];
  function collectPages(objNum) {
    const body = objs.get(objNum) || '';
    if (/\/Type\s*\/Pages\b/.test(body)) {
      const km = body.match(/\/Kids\s*\[([\s\S]*?)\]/);
      if (km) {
        for (const r of km[1].matchAll(/(\d+)\s+0\s+R/g)) {
          collectPages(Number(r[1]));
        }
      }
    } else if (/\/Type\s*\/Page\b/.test(body)) {
      pagesOrder.push(objNum);
    }
  }

  let destsObjNum = null;
  for (const [, body] of objs) {
    if (/\/Type\s*\/Catalog\b/.test(body)) {
      const pm = body.match(/\/Pages\s+(\d+)\s+0\s+R/);
      if (pm) collectPages(Number(pm[1]));
      const dm = body.match(/\/Dests\s+(\d+)\s+0\s+R/);
      if (dm) destsObjNum = Number(dm[1]);
      break;
    }
  }

  const pageByObj = new Map(pagesOrder.map((o, idx) => [o, idx + 1]));
  const destMap = new Map();
  if (destsObjNum && objs.has(destsObjNum)) {
    const dbody = objs.get(destsObjNum);
    for (const nm of dbody.matchAll(/\/([^\s/\[\]]+)\s*\[\s*(\d+)\s+0\s+R/g)) {
      const pageNum = pageByObj.get(Number(nm[2]));
      if (pageNum) destMap.set(nm[1], pageNum);
    }
  }
  return { totalPages: pagesOrder.length, destMap };
}

// 1. Load template, CSS, and Atlas HTML with inlined SVGs
const template = fs.readFileSync(path.join(SRC, 'template.html'), 'utf8');
const css = fs.readFileSync(path.join(SRC, 'styles', 'book.css'), 'utf8');
let atlasHtml = fs.readFileSync(path.join(SRC, 'atlas', 'atlas.html'), 'utf8');

const chartsDir = path.join(SRC, 'atlas', 'charts');
atlasHtml = atlasHtml.replace(/\{\{SVG:([^}]+)\}\}/g, (_, filename) => {
  const svgPath = path.join(chartsDir, filename.trim());
  return fs.readFileSync(svgPath, 'utf8');
});

// Extract Atlas chart titles for Appendix TOC (placed AFTER chapters)
const atlasTocEntries = [
  {
    level: 1,
    id: 'atlas-chart-01',
    title: 'Appendix: Master Visual Learning Atlas (8 Full-Page Charts)',
    tag: 'Appendix'
  }
];
const atlasChartTitles = new Map();
const atlasTitleRegex = /<div class="atlas-page" id="([^"]+)">[\s\S]*?<h2 class="atlas-title"[^>]*>([\s\S]*?)<\/h2>/g;
let match;
let chartIndex = 1;
while ((match = atlasTitleRegex.exec(atlasHtml)) !== null) {
  const cleanTitle = decodeHtmlEntities(match[2]).trim();
  atlasChartTitles.set(match[1], cleanTitle);
  atlasTocEntries.push({
    level: 2,
    id: match[1],
    title: cleanTitle,
    tag: `Chart ${chartIndex++}`
  });
}

const CHAPTER_CHART_MAP = {
  'chapter-00': ['atlas-chart-01', 'atlas-chart-03', 'atlas-chart-04'],
  'day-01': ['atlas-chart-02', 'atlas-chart-03'],
  'day-02': ['atlas-chart-04', 'atlas-chart-03'],
  'day-03': ['atlas-chart-05', 'atlas-chart-04'],
  'day-04': ['atlas-chart-05', 'atlas-chart-08'],
  'day-05': ['atlas-chart-05', 'atlas-chart-07'],
  'day-06': ['atlas-chart-07', 'atlas-chart-04'],
  'day-07': ['atlas-chart-03', 'atlas-chart-04', 'atlas-chart-08'],
  'day-08': ['atlas-chart-07', 'atlas-chart-04'],
  'day-09': ['atlas-chart-05', 'atlas-chart-03'],
  'day-10': ['atlas-chart-05', 'atlas-chart-02'],
  'day-11': ['atlas-chart-06', 'atlas-chart-04'],
  'day-12': ['atlas-chart-06', 'atlas-chart-04'],
  'day-13': ['atlas-chart-06', 'atlas-chart-03'],
  'day-14': ['atlas-chart-08', 'atlas-chart-06', 'atlas-chart-07'],
  'day-15': ['atlas-chart-04', 'atlas-chart-07'],
  'day-16': ['atlas-chart-07', 'atlas-chart-04'],
  'day-17': ['atlas-chart-07', 'atlas-chart-04'],
  'day-18': ['atlas-chart-02', 'atlas-chart-03'],
  'day-19': ['atlas-chart-07', 'atlas-chart-02'],
  'day-20': ['atlas-chart-02', 'atlas-chart-07', 'atlas-chart-08'],
  'day-21': ['atlas-chart-07', 'atlas-chart-04', 'atlas-chart-08'],
  'day-22': ['atlas-chart-08', 'atlas-chart-05', 'atlas-chart-04'],
  'day-23': ['atlas-chart-08', 'atlas-chart-06', 'atlas-chart-03'],
  'day-24': ['atlas-chart-08', 'atlas-chart-02', 'atlas-chart-07'],
  'day-25': ['atlas-chart-08', 'atlas-chart-05', 'atlas-chart-02'],
  'day-26': ['atlas-chart-08', 'atlas-chart-01', 'atlas-chart-04'],
  'day-27': ['atlas-chart-01', 'atlas-chart-03', 'atlas-chart-04'],
  'day-28': ['atlas-chart-04', 'atlas-chart-03', 'atlas-chart-06'],
  'day-29': ['atlas-chart-08', 'atlas-chart-06', 'atlas-chart-07'],
  'day-30': ['atlas-chart-01', 'atlas-chart-03', 'atlas-chart-08']
};

// 2. Render Markdown chapters (Part I)
const chaptersDir = path.join(SRC, 'chapters');
const chapterFiles = fs
  .readdirSync(chaptersDir)
  .filter((f) => f.endsWith('.md'))
  .sort();

const firstChapterId = chapterFiles.length
  ? path.basename(chapterFiles[0], '.md')
  : 'part-chapters';

const tocEntries = [
  {
    level: 1,
    id: firstChapterId,
    title: 'Part I: Foundations & 30-Day Handbook',
    tag: 'Part I'
  }
];

const dayLinkMap = new Map();
for (const file of chapterFiles) {
  const m = file.match(/^day-(\d{2})-/);
  if (m) {
    dayLinkMap.set(String(Number(m[1])), path.basename(file, '.md'));
  }
}

const usedSlugs = new Set();
function uniqueSlug(base) {
  let s = base || 'section';
  let i = 2;
  while (usedSlugs.has(s)) {
    s = `${base}-${i++}`;
  }
  usedSlugs.add(s);
  return s;
}

const chaptersHtmlParts = [];

for (const file of chapterFiles) {
  const rawMd = fs.readFileSync(path.join(chaptersDir, file), 'utf8');
  const chapterPrefix = path.basename(file, '.md');
  const isChapter0 = chapterPrefix.startsWith('chapter-00');
  const shortTag = isChapter0
    ? 'Ch. 0'
    : (chapterPrefix.match(/^day-(\d{2})/) ? `Day ${Number(RegExp.$1)}` : 'Guide');

  const sectionLinks = [];

  const marked = new Marked({
    gfm: true,
    breaks: false,
    renderer: {
      heading({ tokens, depth }) {
        const htmlText = this.parser.parseInline(tokens);
        const plainText = decodeHtmlEntities(htmlText.replace(/<[^>]+>/g, '').trim());
        const id = uniqueSlug(`${chapterPrefix}-${slugify(plainText)}`);

        if (depth === 1) {
          tocEntries.push({ level: 1, id, title: plainText, tag: shortTag });
        } else if (isChapter0 && depth === 2) {
          tocEntries.push({ level: 2, id, title: plainText, tag: shortTag });
        } else if (!isChapter0) {
          const secMatch = plainText.match(/^Section ([A-G])\b/);
          if (secMatch) {
            sectionLinks.push({ id, label: `Sec ${secMatch[1]}` });
          } else if (depth === 3 && plainText === 'Solution & Verification') {
            sectionLinks.push({ id, label: 'Solutions' });
          }
        }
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

  let rendered = marked.parse(rawMd);

  if (isChapter0) {
    rendered = rendered.replace(/<td><strong>Day (\d+)<\/strong><\/td>/g, (full, dayNum) => {
      const targetId = dayLinkMap.get(dayNum);
      if (!targetId) return full;
      return `<td><a href="#${targetId}"><strong>Day ${dayNum}</strong></a> {{PG:${targetId}}}</td>`;
    });
  }

  let jumpBarHtml = '';
  if (sectionLinks.length > 0) {
    const links = sectionLinks.map((s) => `<a href="#${s.id}">${s.label}</a>`).join('');
    jumpBarHtml = `<div class="chapter-jump-bar"><span>Jump in ${shortTag}:</span>${links}</div>\n`;
  }

  const mapKey = isChapter0 ? 'chapter-00' : (chapterPrefix.match(/^(day-\d{2})/) ? RegExp.$1 : '');
  const chartIds = CHAPTER_CHART_MAP[mapKey] || [];
  let atlasRefsHtml = '';
  if (chartIds.length > 0) {
    const chartLinks = chartIds
      .map((cid) => {
        const fullTitle = atlasChartTitles.get(cid) || cid;
        const shortLabel = fullTitle.replace(/^Chart \d+:\s*/, '');
        const num = cid.replace('atlas-chart-0', 'Chart ');
        return `<a href="#${cid}">${escapeHtml(num)}: ${escapeHtml(shortLabel)} &nearr;</a>`;
      })
      .join('');
    atlasRefsHtml = `<div class="chapter-atlas-refs"><span>Visual Appendix:</span>${chartLinks}</div>\n`;
  }

  // Insert jump bar + Visual Appendix refs right after the first </h1>
  if (jumpBarHtml || atlasRefsHtml) {
    rendered = rendered.replace(/(<\/h1>\n)/, `$1${jumpBarHtml}${atlasRefsHtml}`);
  }

  chaptersHtmlParts.push(
    `<article class="chapter-block" id="${chapterPrefix}">\n<div class="back-to-toc"><a href="#toc">&uarr; Back to Table of Contents</a></div>\n${rendered}\n</article>`
  );
}

// Append Appendix Atlas entries to TOC AFTER all chapters
tocEntries.push(...atlasTocEntries);

function buildHtmlWithPageMap(pageMap) {
  const mainTocHtml = [
    '<ul class="toc-list">',
    ...tocEntries.map((e) => {
      const pNum = pageMap ? pageMap.get(e.id) : null;
      const pageLabel = pNum ? `p. ${pNum}` : e.tag;
      return `<li class="toc-item level-${e.level}"><a class="toc-link" href="#${e.id}"><span class="toc-label">${escapeHtml(e.title)}</span><span class="toc-dots"></span><span class="toc-page-num">${escapeHtml(pageLabel)}</span></a></li>`;
    }),
    '</ul>'
  ].join('\n');

  const sidebarTocHtml = [
    '<ul>',
    ...tocEntries.map((e) => {
      const cls = e.level === 2 ? ' class="toc-sub"' : '';
      return `<li${cls}><a href="#${e.id}">${escapeHtml(e.title)}</a></li>`;
    }),
    '</ul>'
  ].join('\n');

  let chaptersBody = chaptersHtmlParts.join('\n').replace(/\{\{PG:([^}]+)\}\}/g, (_, id) => {
    const pNum = pageMap ? pageMap.get(id) : null;
    return pNum ? `<span style="color:#475569;font-size:8pt;">(p. ${pNum})</span>` : '';
  });

  return template
    .replace('{{CSS}}', css)
    .replace('{{SIDEBAR_TOC}}', sidebarTocHtml)
    .replace('{{TOC}}', mainTocHtml)
    .replace('{{ATLAS}}', atlasHtml)
    .replace('{{CHAPTERS}}', chaptersBody);
}

function renderChromePdf() {
  const fileUrl = 'file:///' + HTML_OUT.replace(/\\/g, '/');
  execFileSync(
    CHROME_PATH,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-pdf-header-footer',
      `--print-to-pdf=${PDF_OUT}`,
      fileUrl
    ],
    { stdio: 'inherit' }
  );
}

fs.mkdirSync(DIST, { recursive: true });

if (htmlOnly) {
  fs.writeFileSync(HTML_OUT, buildHtmlWithPageMap(null), 'utf8');
  console.log(`[build] Wrote HTML: ${HTML_OUT}`);
} else {
  if (!fs.existsSync(CHROME_PATH)) {
    console.error(`[build] Chrome not found at ${CHROME_PATH}`);
    process.exit(1);
  }

  // Pass 1: initial HTML -> PDF to measure exact page numbers
  fs.writeFileSync(HTML_OUT, buildHtmlWithPageMap(null), 'utf8');
  console.log('[build] Pass 1: Rendering PDF to extract exact page numbers...');
  renderChromePdf();
  let { totalPages, destMap } = extractPdfPageMap(PDF_OUT);
  console.log(`[build] Pass 1 complete: ${totalPages} pages, ${destMap.size} destinations.`);

  // Pass 2: inject exact page numbers into TOC and Chapter 0 tracker
  fs.writeFileSync(HTML_OUT, buildHtmlWithPageMap(destMap), 'utf8');
  console.log('[build] Pass 2: Re-rendering PDF with exact TOC page numbers...');
  renderChromePdf();
  const pass2 = extractPdfPageMap(PDF_OUT);

  // Pass 3 if page count shifted due to TOC line wrapping
  if (pass2.totalPages !== totalPages) {
    console.log(`[build] Page count shifted (${totalPages} -> ${pass2.totalPages}); running Pass 3 to lock numbers...`);
    fs.writeFileSync(HTML_OUT, buildHtmlWithPageMap(pass2.destMap), 'utf8');
    renderChromePdf();
  }

  const finalCheck = extractPdfPageMap(PDF_OUT);
  const htmlKb = (fs.statSync(HTML_OUT).size / 1024).toFixed(1);
  const pdfKb = (fs.statSync(PDF_OUT).size / 1024).toFixed(1);
  console.log(`[build] Final HTML: ${HTML_OUT} (${htmlKb} KB)`);
  console.log(`[build] Final PDF:  ${PDF_OUT} (${pdfKb} KB, ${finalCheck.totalPages} pages)`);
}
