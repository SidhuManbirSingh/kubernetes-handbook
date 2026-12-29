(() => {
  'use strict';

  const STORAGE_SHEETS = 'k8s_handbook_sheets_v1';
  const STORAGE_ACTIVE_SHEET = 'k8s_handbook_active_sheet_v1';
  const STORAGE_NOTES = 'k8s_handbook_notes_v1';
  const STORAGE_TRACKER = 'k8s_handbook_tracker_v1';
  const STORAGE_PAPER = 'k8s_handbook_paper_v1';
  const STORAGE_THEME = 'k8s_handbook_theme_v1';
  const PDF_URL = './Kubernetes-in-the-AI-Era-30-Day-Handbook.pdf';

  const safeGet = (k, fallback = null) => {
    try {
      const v = localStorage.getItem(k);
      return v !== null ? v : fallback;
    } catch {
      return fallback;
    }
  };
  const safeSet = (k, v) => {
    try {
      localStorage.setItem(k, v);
    } catch {
      // Ignore storage quota errors cleanly
    }
  };

  // =========================================================================
  // 0. Web-UI-Only "Day" -> "Chapter" Display Renamer (PDF remains untouched)
  // =========================================================================
  const dayToChapter = (str) =>
    String(str)
      .replace(/\b30-Day CKA Progress Tracker\b/g, '30-Chapter CKA Progress Tracker')
      .replace(/\b30-Day Progress Tracker\b/g, '30-Chapter Progress Tracker')
      .replace(/\b30-Day Tracker\b/g, '30-Chapter Tracker')
      .replace(/\b30-Day Handbook\b/g, '30-Chapter Handbook')
      .replace(/\bDay\s+(\d+)\b/g, 'Chapter $1');

  document.querySelectorAll('.chapter-block > h1, .toc-page .toc-label, .chapter-jump-bar > span, .atlas-related-links > a').forEach((el) => {
    if (el.children.length === 0) {
      el.textContent = dayToChapter(el.textContent);
    } else if (el.tagName === 'H1') {
      el.innerHTML = dayToChapter(el.innerHTML);
    }
  });
  document.querySelectorAll('#chapter-00-glossary-tracker table td a strong').forEach((el) => {
    el.textContent = dayToChapter(el.textContent);
  });
  document.querySelectorAll('#chapter-00-glossary-tracker h2').forEach((el) => {
    el.textContent = dayToChapter(el.textContent);
  });

  // =========================================================================
  // 1. Unified Toolbar, Backdrop & Drawers (Tracker + Scribble Pad)
  // =========================================================================
  const backdrop = document.createElement('div');
  backdrop.className = 'ui-backdrop';
  backdrop.setAttribute('aria-hidden', 'true');
  document.body.appendChild(backdrop);

  const toolbar = document.createElement('div');
  toolbar.className = 'study-toolbar';
  toolbar.innerHTML = `
    <button type="button" class="study-btn mobile-toc-btn" id="btn-mobile-toc" aria-label="Open Contents">
      &#9776; <span class="btn-label-full">Contents</span><span class="btn-label-short">Pages</span>
    </button>
    <div class="toolbar-right-group">
      <button type="button" class="study-btn" id="btn-toggle-tracker" title="Open Progress Tracker" aria-label="Open Progress Tracker">
        &#9745; <span class="btn-label-full">Tracker</span><span class="btn-label-short">Track</span>
      </button>
      <button type="button" class="study-btn" id="btn-toggle-theme" title="Switch Light / Dark mode" aria-label="Toggle color theme">
        <span id="theme-icon">&#127769;</span> <span class="btn-label-full" id="theme-label">Dark</span>
      </button>
      <button type="button" class="study-btn" id="btn-toggle-drawer" title="Open Scribble & Notes Pad">
        &#9998; <span class="btn-label-full">Scribble Pad</span><span class="btn-label-short">Pad</span>
      </button>
      <button type="button" class="study-btn" id="btn-toggle-annotate" title="Draw directly on screen">
        &#128397; <span class="btn-label-full">Draw on Page</span><span class="btn-label-short">Draw</span>
      </button>
      <a class="study-btn" href="${PDF_URL}" target="_blank" rel="noopener" title="Open printable 30-Day PDF">
        &#128196; PDF
      </a>
    </div>
  `;
  document.body.appendChild(toolbar);

  // =========================================================================
  // 1b. Light / Dark Theme Toggle (persisted + respects system preference)
  // =========================================================================
  const btnToggleTheme = document.getElementById('btn-toggle-theme');
  const themeIconEl = document.getElementById('theme-icon');
  const themeLabelEl = document.getElementById('theme-label');

  const getEffectiveTheme = () => {
    const saved = safeGet(STORAGE_THEME, null);
    if (saved === 'dark' || saved === 'light') return saved;
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  };

  const applyTheme = (theme, persist = false) => {
    document.documentElement.setAttribute('data-theme', theme);
    if (persist) safeSet(STORAGE_THEME, theme);
    const isDark = theme === 'dark';
    if (themeIconEl) themeIconEl.innerHTML = isDark ? '&#9728;&#65039;' : '&#127769;';
    if (themeLabelEl) themeLabelEl.textContent = isDark ? 'Light' : 'Dark';
    if (btnToggleTheme) btnToggleTheme.setAttribute('aria-pressed', String(isDark));
  };

  applyTheme(getEffectiveTheme(), false);
  if (btnToggleTheme) {
    btnToggleTheme.addEventListener('click', () => {
      const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      applyTheme(next, true);
    });
  }
  if (window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    if (mq.addEventListener) {
      mq.addEventListener('change', (e) => {
        if (!safeGet(STORAGE_THEME, null)) applyTheme(e.matches ? 'dark' : 'light', false);
      });
    }
  }

  // =========================================================================
  // 1c. Rebuild Sidebar: NO Search, NO "Download Full 30-Day PDF"
  //     Clean Part I (Chapters 0-30) + Part II (Visual Appendix Charts 1-8)
  //     Collapsed accordion by default (one chapter expanded at a time)
  // =========================================================================
  const allChapterBlocks = Array.from(document.querySelectorAll('.chapter-block'));
  const allAtlasPages = Array.from(document.querySelectorAll('.atlas-page'));
  const coverPageEl = document.getElementById('cover');
  const tocPageEl = document.getElementById('toc');
  const allViews = [coverPageEl, tocPageEl, ...allChapterBlocks, ...allAtlasPages].filter(Boolean);

  const chapterMeta = allChapterBlocks.map((block) => {
    const h1 = block.querySelector('h1');
    const rawTitle = h1 ? h1.textContent.trim() : block.id;
    const title = dayToChapter(rawTitle);
    const subItems = [];
    if (block.id.startsWith('chapter-00')) {
      block.querySelectorAll('h2').forEach((h2) => {
        if (h2.id) subItems.push({ id: h2.id, label: dayToChapter(h2.textContent.trim()) });
      });
    } else {
      block.querySelectorAll('h2, h3').forEach((h) => {
        const txt = h.textContent.trim();
        if (h.tagName === 'H2' && /^Section [A-G]\b/.test(txt) && h.id) {
          subItems.push({ id: h.id, label: txt });
        } else if (h.tagName === 'H3' && txt === 'Solution & Verification' && h.id) {
          subItems.push({ id: h.id, label: 'Solutions & Verification' });
        }
      });
    }
    return { id: block.id, title, subItems, el: block };
  });

  const atlasMeta = allAtlasPages.map((page) => {
    const h2 = page.querySelector('.atlas-title');
    return { id: page.id, title: h2 ? h2.textContent.trim() : page.id, el: page };
  });

  const sidebar = document.querySelector('.screen-sidebar');
  let accordionItems = [];

  if (sidebar) {
    sidebar.innerHTML = '';

    const mobileHeader = document.createElement('div');
    mobileHeader.className = 'mobile-sidebar-header';
    mobileHeader.innerHTML = `
      <strong>Contents</strong>
      <button type="button" class="sidebar-close-btn" id="btn-close-toc" aria-label="Close Contents">&#10005; Close</button>
    `;

    const inner = document.createElement('div');
    inner.className = 'sidebar-inner-scroll';

    const topBtnRow = document.createElement('div');
    topBtnRow.className = 'sidebar-top-actions';
    topBtnRow.innerHTML = `
      <a class="sidebar-mini-link" href="#cover">Home</a>
      <a class="sidebar-mini-link" href="#toc">Index</a>
      <button type="button" class="sidebar-mini-link" onclick="window.print()">Print</button>
    `;
    inner.appendChild(topBtnRow);

    const heading = document.createElement('h3');
    heading.textContent = 'Contents';
    inner.appendChild(heading);

    // Part I: Chapters (Ch. 0-30)
    const p1Label = document.createElement('div');
    p1Label.className = 'sidebar-part-label';
    p1Label.textContent = 'Part I: Chapters (Ch. 0–30)';
    inner.appendChild(p1Label);

    const p1List = document.createElement('ul');
    p1List.className = 'sidebar-acc-list';

    chapterMeta.forEach((ch) => {
      const li = document.createElement('li');
      li.className = 'acc-item';
      li.dataset.viewId = ch.id;

      const row = document.createElement('div');
      row.className = 'acc-row';

      const link = document.createElement('a');
      link.className = 'acc-link';
      link.href = `#${ch.id}`;
      link.textContent = ch.title;

      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'acc-chevron';
      toggle.setAttribute('aria-label', `Toggle sections for ${ch.title}`);
      toggle.setAttribute('aria-expanded', 'false');
      toggle.innerHTML = '&#9656;';

      row.appendChild(link);
      if (ch.subItems.length > 0) row.appendChild(toggle);
      li.appendChild(row);

      if (ch.subItems.length > 0) {
        const subUl = document.createElement('ul');
        subUl.className = 'acc-sublist';
        ch.subItems.forEach((s) => {
          const sli = document.createElement('li');
          const sa = document.createElement('a');
          sa.href = `#${s.id}`;
          sa.textContent = s.label;
          sli.appendChild(sa);
          subUl.appendChild(sli);
        });
        li.appendChild(subUl);

        toggle.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          const willOpen = !li.classList.contains('is-open');
          setAccordionOpen(willOpen ? ch.id : null);
        });
      }

      p1List.appendChild(li);
      accordionItems.push(li);
    });
    inner.appendChild(p1List);

    // Part II: Visual Appendix (Charts 1-8)
    const p2Label = document.createElement('div');
    p2Label.className = 'sidebar-part-label sidebar-part-two';
    p2Label.textContent = 'Part II: Visual Appendix (Charts 1–8)';
    inner.appendChild(p2Label);

    const p2List = document.createElement('ul');
    p2List.className = 'sidebar-acc-list';
    atlasMeta.forEach((chart) => {
      const li = document.createElement('li');
      li.className = 'acc-item acc-chart-item';
      li.dataset.viewId = chart.id;
      const a = document.createElement('a');
      a.className = 'acc-link';
      a.href = `#${chart.id}`;
      a.textContent = chart.title;
      li.appendChild(a);
      p2List.appendChild(li);
      accordionItems.push(li);
    });
    inner.appendChild(p2List);

    sidebar.appendChild(mobileHeader);
    sidebar.appendChild(inner);
  }

  function setAccordionOpen(viewId) {
    accordionItems.forEach((li) => {
      const isMatch = li.dataset.viewId === viewId && li.querySelector('.acc-sublist');
      li.classList.toggle('is-open', Boolean(isMatch));
      const chev = li.querySelector('.acc-chevron');
      if (chev) chev.setAttribute('aria-expanded', String(Boolean(isMatch)));
    });
  }

  // =========================================================================
  // 1d. Progress Tracker Drawer (Top Toolbar Button — Synced with Chapter 0)
  // =========================================================================
  let trackerState = {};
  try {
    trackerState = JSON.parse(safeGet(STORAGE_TRACKER, '{}')) || {};
  } catch {
    trackerState = {};
  }

  const chapterOnlyMeta = chapterMeta.filter((c) => !c.id.startsWith('chapter-00'));
  const trackerDrawer = document.createElement('aside');
  trackerDrawer.className = 'tracker-drawer';
  trackerDrawer.id = 'tracker-drawer';
  trackerDrawer.setAttribute('aria-label', 'Chapter Progress Tracker');
  trackerDrawer.innerHTML = `
    <div class="drawer-header">
      <button type="button" class="drawer-back-btn" id="btn-back-tracker" aria-label="Back to Page">&larr; Back</button>
      <strong class="tracker-drawer-title">Progress Tracker</strong>
      <button type="button" class="drawer-close" id="btn-close-tracker" aria-label="Close Tracker">&times;</button>
    </div>
    <div class="tracker-summary">
      <div class="tracker-summary-top">
        <span id="tracker-count-label">0 / 30 completed</span>
        <span id="tracker-pct-label">0%</span>
      </div>
      <div class="tracker-progress-track">
        <div class="tracker-progress-fill" id="tracker-progress-fill" style="width:0%"></div>
      </div>
    </div>
    <div class="tracker-list" id="tracker-list"></div>
    <div class="tracker-footer">
      <span class="tracker-hint">Saved automatically in your browser</span>
      <button type="button" class="mini-btn" id="btn-reset-tracker">Reset</button>
    </div>
  `;
  document.body.appendChild(trackerDrawer);

  const trackerCheckboxMap = new Map(); // key -> array of <input> elements

  const refreshTrackerSummary = () => {
    let done = 0;
    const total = chapterOnlyMeta.length || 30;
    for (let i = 1; i <= total; i++) {
      if (trackerState[`day-${i}`]) done++;
    }
    const pct = total > 0 ? Math.round((done / total) * 100) : 0;
    const countEl = document.getElementById('tracker-count-label');
    const pctEl = document.getElementById('tracker-pct-label');
    const fillEl = document.getElementById('tracker-progress-fill');
    if (countEl) countEl.textContent = `${done} / ${total} completed`;
    if (pctEl) pctEl.textContent = `${pct}%`;
    if (fillEl) fillEl.style.width = `${pct}%`;
  };

  const setTrackerChecked = (key, checked) => {
    trackerState[key] = checked;
    safeSet(STORAGE_TRACKER, JSON.stringify(trackerState));
    const inputs = trackerCheckboxMap.get(key) || [];
    inputs.forEach((inp) => {
      inp.checked = checked;
      const row = inp.closest('tr, .tracker-row');
      if (row) row.classList.toggle('tracker-done', checked);
    });
    refreshTrackerSummary();
  };

  const registerTrackerCheckbox = (key, input) => {
    if (!trackerCheckboxMap.has(key)) trackerCheckboxMap.set(key, []);
    trackerCheckboxMap.get(key).push(input);
    input.checked = Boolean(trackerState[key]);
    const row = input.closest('tr, .tracker-row');
    if (row && input.checked) row.classList.add('tracker-done');
    input.addEventListener('change', () => setTrackerChecked(key, input.checked));
  };

  const trackerListEl = document.getElementById('tracker-list');
  chapterOnlyMeta.forEach((ch, idx) => {
    const key = `day-${idx + 1}`;
    const row = document.createElement('div');
    row.className = 'tracker-row';

    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.className = 'tracker-checkbox';
    cb.id = `drawer-cb-${key}`;

    const a = document.createElement('a');
    a.href = `#${ch.id}`;
    a.className = 'tracker-row-link';
    a.textContent = ch.title;
    a.addEventListener('click', () => setTrackerOpen(false));

    row.appendChild(cb);
    row.appendChild(a);
    trackerListEl.appendChild(row);
    registerTrackerCheckbox(key, cb);
  });

  document.getElementById('btn-reset-tracker').addEventListener('click', () => {
    trackerState = {};
    safeSet(STORAGE_TRACKER, '{}');
    trackerCheckboxMap.forEach((inputs) => {
      inputs.forEach((inp) => {
        inp.checked = false;
        const row = inp.closest('tr, .tracker-row');
        if (row) row.classList.remove('tracker-done');
      });
    });
    refreshTrackerSummary();
  });
  refreshTrackerSummary();

  // Scribble & Quick Notes Drawer (z-index: 165 — always on top!)
  const drawer = document.createElement('aside');
  drawer.className = 'scribble-drawer';
  drawer.setAttribute('aria-label', 'Scribble & Study Pad');
  drawer.innerHTML = `
    <div class="drawer-header">
      <button type="button" class="drawer-back-btn" id="btn-back-drawer" aria-label="Back to Page">&larr; Back</button>
      <div class="drawer-tabs">
        <button type="button" class="drawer-tab active" data-tab="sketch">Sketch</button>
        <button type="button" class="drawer-tab" data-tab="notes">Notes</button>
      </div>
      <button type="button" class="drawer-close" id="btn-close-drawer" aria-label="Close Pad">&times;</button>
    </div>

    <div class="drawer-pane active" id="pane-sketch">
      <div class="sketch-controls">
        <div class="control-row">
          <div class="btn-group" id="sheet-tabs"></div>
          <button type="button" class="mini-btn" id="btn-add-sheet" title="Add new sheet">+ Sheet</button>
        </div>
        <div class="control-row">
          <div class="btn-group">
            <button type="button" class="mini-btn active" data-tool="pen">Pen</button>
            <button type="button" class="mini-btn" data-tool="highlighter">Highlight</button>
            <button type="button" class="mini-btn" data-tool="eraser">Eraser</button>
          </div>
          <div class="btn-group">
            <button type="button" class="ink-swatch active" data-color="#0F172A" style="background:#0F172A" title="Black Ink"></button>
            <button type="button" class="ink-swatch" data-color="#1D4ED8" style="background:#1D4ED8" title="Ocean Blue Ink"></button>
            <button type="button" class="ink-swatch" data-color="#B91C1C" style="background:#B91C1C" title="Red Ink"></button>
          </div>
          <div class="btn-group">
            <button type="button" class="mini-btn active" data-size="2">S</button>
            <button type="button" class="mini-btn" data-size="5">M</button>
            <button type="button" class="mini-btn" data-size="10">L</button>
          </div>
        </div>
        <div class="control-row">
          <div class="btn-group">
            <button type="button" class="mini-btn active" data-paper="dots">Dots</button>
            <button type="button" class="mini-btn" data-paper="lined">Lined</button>
            <button type="button" class="mini-btn" data-paper="blank">Blank</button>
          </div>
          <div class="btn-group">
            <button type="button" class="mini-btn" id="btn-undo-sketch">Undo</button>
            <button type="button" class="mini-btn" id="btn-clear-sketch">Clear</button>
            <button type="button" class="mini-btn" id="btn-save-png">PNG</button>
          </div>
        </div>
      </div>
      <div class="canvas-stage paper-dots" id="canvas-stage">
        <canvas class="scribble-canvas" id="scribble-canvas"></canvas>
      </div>
    </div>

    <div class="drawer-pane" id="pane-notes">
      <div class="notes-wrap">
        <textarea class="notes-textarea" id="quick-notes" placeholder="Jot down kubectl commands, CKA reminders, YAML traps, or questions while reading..."></textarea>
        <div class="notes-footer">
          <span id="notes-status">Saved locally</span>
          <div class="btn-group">
            <button type="button" class="mini-btn" id="btn-copy-notes">Copy</button>
            <button type="button" class="mini-btn" id="btn-export-notes">Export .md</button>
            <button type="button" class="mini-btn" id="btn-clear-notes">Clear</button>
          </div>
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(drawer);

  // =========================================================================
  // 2. Coordinated Drawer State (Never Two Drawers Fighting on Screen!)
  // =========================================================================
  const btnMobileToc = document.getElementById('btn-mobile-toc');
  const btnCloseToc = document.getElementById('btn-close-toc');
  const btnToggleTracker = document.getElementById('btn-toggle-tracker');
  const btnBackTracker = document.getElementById('btn-back-tracker');
  const btnCloseTracker = document.getElementById('btn-close-tracker');
  const btnToggleDrawer = document.getElementById('btn-toggle-drawer');
  const btnBackDrawer = document.getElementById('btn-back-drawer');
  const btnCloseDrawer = document.getElementById('btn-close-drawer');

  const syncScrollLock = () => {
    const mobile = window.innerWidth < 1180;
    const anyOpen =
      document.body.classList.contains('mobile-toc-open') ||
      document.body.classList.contains('drawer-open') ||
      document.body.classList.contains('tracker-open');
    document.body.classList.toggle('overlay-locked', mobile && anyOpen);
  };

  const setTocOpen = (open) => {
    if (open) {
      setDrawerOpen(false);
      setTrackerOpen(false);
    }
    document.body.classList.toggle('mobile-toc-open', open);
    syncScrollLock();
    if (open && sidebar) {
      const activeLink = sidebar.querySelector('.acc-link.toc-active');
      if (activeLink) activeLink.scrollIntoView({ block: 'center', behavior: 'instant' });
    }
  };

  const setTrackerOpen = (open) => {
    if (open) {
      document.body.classList.remove('mobile-toc-open');
      setDrawerOpen(false);
      setAnnotateMode(false);
    }
    document.body.classList.toggle('tracker-open', open);
    if (btnToggleTracker) btnToggleTracker.classList.toggle('active', open);
    syncScrollLock();
  };

  const setDrawerOpen = (open) => {
    if (open) {
      document.body.classList.remove('mobile-toc-open');
      setTrackerOpen(false);
      setAnnotateMode(false);
    }
    document.body.classList.toggle('drawer-open', open);
    btnToggleDrawer.classList.toggle('active', open);
    syncScrollLock();
    if (open) {
      requestAnimationFrame(() => initOrResizeCanvas());
    }
  };

  btnMobileToc.addEventListener('click', () => {
    setTocOpen(!document.body.classList.contains('mobile-toc-open'));
  });
  if (btnCloseToc) btnCloseToc.addEventListener('click', () => setTocOpen(false));
  if (btnToggleTracker) {
    btnToggleTracker.addEventListener('click', () => {
      setTrackerOpen(!document.body.classList.contains('tracker-open'));
    });
  }
  if (btnBackTracker) btnBackTracker.addEventListener('click', () => setTrackerOpen(false));
  if (btnCloseTracker) btnCloseTracker.addEventListener('click', () => setTrackerOpen(false));
  btnToggleDrawer.addEventListener('click', () => {
    setDrawerOpen(!document.body.classList.contains('drawer-open'));
  });
  btnBackDrawer.addEventListener('click', () => setDrawerOpen(false));
  btnCloseDrawer.addEventListener('click', () => setDrawerOpen(false));
  backdrop.addEventListener('click', () => {
    setTocOpen(false);
    setTrackerOpen(false);
    setDrawerOpen(false);
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      setTocOpen(false);
      setTrackerOpen(false);
      setDrawerOpen(false);
      setAnnotateMode(false);
    }
  });

  drawer.querySelectorAll('.drawer-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      drawer.querySelectorAll('.drawer-tab').forEach((t) => t.classList.remove('active'));
      drawer.querySelectorAll('.drawer-pane').forEach((p) => p.classList.remove('active'));
      tab.classList.add('active');
      document.getElementById(`pane-${tab.dataset.tab}`).classList.add('active');
      if (tab.dataset.tab === 'sketch') {
        requestAnimationFrame(() => initOrResizeCanvas());
      }
    });
  });

  // =========================================================================
  // 3. Sketch Pad Canvas (Multi-Sheet, HiDPI, Undo, LocalStorage)
  // =========================================================================
  const stage = document.getElementById('canvas-stage');
  const canvas = document.getElementById('scribble-canvas');
  const ctx = canvas.getContext('2d');

  let sheets = [''];
  try {
    const saved = JSON.parse(safeGet(STORAGE_SHEETS, 'null'));
    if (Array.isArray(saved) && saved.length > 0) sheets = saved;
  } catch {
    sheets = [''];
  }
  let activeSheet = Math.min(parseInt(safeGet(STORAGE_ACTIVE_SHEET, '0'), 10) || 0, sheets.length - 1);
  let undoStack = [];
  let tool = 'pen';
  let inkColor = '#0F172A';
  let strokeSize = 2;
  let drawing = false;
  let lastPt = null;

  const renderSheetTabs = () => {
    const container = document.getElementById('sheet-tabs');
    container.innerHTML = '';
    sheets.forEach((_, idx) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'mini-btn' + (idx === activeSheet ? ' active' : '');
      b.textContent = `S${idx + 1}`;
      b.title = `Sheet ${idx + 1}`;
      b.addEventListener('click', () => switchSheet(idx));
      container.appendChild(b);
    });
  };

  const loadSheetImage = (dataUrl) => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!dataUrl) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      return;
    }
    const img = new Image();
    img.onload = () => {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    img.src = dataUrl;
  };

  const initOrResizeCanvas = () => {
    const rect = stage.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.floor(rect.width * dpr);
    const targetH = Math.floor(rect.height * dpr);
    if (canvas.width === targetW && canvas.height === targetH) return;

    const prevData = canvas.width > 0 && canvas.height > 0 ? canvas.toDataURL() : sheets[activeSheet];
    canvas.width = targetW;
    canvas.height = targetH;
    loadSheetImage(prevData || sheets[activeSheet]);
  };

  const saveCurrentSheet = () => {
    if (canvas.width === 0 || canvas.height === 0) return;
    sheets[activeSheet] = canvas.toDataURL('image/png');
    safeSet(STORAGE_SHEETS, JSON.stringify(sheets));
  };

  const switchSheet = (idx) => {
    saveCurrentSheet();
    activeSheet = idx;
    safeSet(STORAGE_ACTIVE_SHEET, String(activeSheet));
    undoStack = [];
    renderSheetTabs();
    loadSheetImage(sheets[activeSheet]);
  };

  document.getElementById('btn-add-sheet').addEventListener('click', () => {
    if (sheets.length >= 8) return;
    saveCurrentSheet();
    sheets.push('');
    switchSheet(sheets.length - 1);
  });

  const pushUndo = () => {
    if (canvas.width === 0) return;
    undoStack.push(canvas.toDataURL('image/png'));
    if (undoStack.length > 25) undoStack.shift();
  };

  const getPt = (e, targetCanvas) => {
    const r = targetCanvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    pushUndo();
    drawing = true;
    lastPt = getPt(e, canvas);
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!drawing || !lastPt) return;
    const pt = getPt(e, canvas);
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (tool === 'eraser') {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.lineWidth = strokeSize * 4;
      ctx.strokeStyle = 'rgba(0,0,0,1)';
    } else if (tool === 'highlighter') {
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 0.28;
      ctx.lineWidth = strokeSize * 4;
      ctx.strokeStyle = inkColor;
    } else {
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.lineWidth = strokeSize;
      ctx.strokeStyle = inkColor;
    }
    ctx.beginPath();
    ctx.moveTo(lastPt.x, lastPt.y);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
    ctx.restore();
    lastPt = pt;
  });

  const endStroke = () => {
    if (!drawing) return;
    drawing = false;
    lastPt = null;
    saveCurrentSheet();
  };
  canvas.addEventListener('pointerup', endStroke);
  canvas.addEventListener('pointercancel', endStroke);

  drawer.querySelectorAll('[data-tool]').forEach((btn) => {
    btn.addEventListener('click', () => {
      drawer.querySelectorAll('[data-tool]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      tool = btn.dataset.tool;
    });
  });

  drawer.querySelectorAll('.ink-swatch').forEach((sw) => {
    sw.addEventListener('click', () => {
      drawer.querySelectorAll('.ink-swatch').forEach((s) => s.classList.remove('active'));
      sw.classList.add('active');
      inkColor = sw.dataset.color;
      if (tool === 'eraser') {
        tool = 'pen';
        drawer.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === 'pen'));
      }
    });
  });

  drawer.querySelectorAll('[data-size]').forEach((btn) => {
    btn.addEventListener('click', () => {
      drawer.querySelectorAll('[data-size]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      strokeSize = parseInt(btn.dataset.size, 10) || 2;
    });
  });

  const setPaper = (paper) => {
    stage.classList.remove('paper-dots', 'paper-lined', 'paper-blank');
    stage.classList.add(`paper-${paper}`);
    drawer.querySelectorAll('[data-paper]').forEach((b) => b.classList.toggle('active', b.dataset.paper === paper));
    safeSet(STORAGE_PAPER, paper);
  };
  drawer.querySelectorAll('[data-paper]').forEach((btn) => {
    btn.addEventListener('click', () => setPaper(btn.dataset.paper));
  });
  setPaper(safeGet(STORAGE_PAPER, 'dots'));

  document.getElementById('btn-undo-sketch').addEventListener('click', () => {
    if (undoStack.length === 0) return;
    const prev = undoStack.pop();
    sheets[activeSheet] = prev;
    safeSet(STORAGE_SHEETS, JSON.stringify(sheets));
    loadSheetImage(prev);
  });

  document.getElementById('btn-clear-sketch').addEventListener('click', () => {
    pushUndo();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    saveCurrentSheet();
  });

  document.getElementById('btn-save-png').addEventListener('click', () => {
    const out = document.createElement('canvas');
    out.width = canvas.width;
    out.height = canvas.height;
    const octx = out.getContext('2d');
    octx.fillStyle = '#FFFFFF';
    octx.fillRect(0, 0, out.width, out.height);
    octx.drawImage(canvas, 0, 0);
    const a = document.createElement('a');
    a.href = out.toDataURL('image/png');
    a.download = `k8s-notes-sheet-${activeSheet + 1}.png`;
    a.click();
  });

  renderSheetTabs();
  window.addEventListener('resize', () => {
    syncScrollLock();
    if (document.body.classList.contains('drawer-open')) initOrResizeCanvas();
    if (document.body.classList.contains('annotate-mode')) sizePageCanvas();
  });

  // =========================================================================
  // 4. Quick Notes Auto-Save
  // =========================================================================
  const notesEl = document.getElementById('quick-notes');
  const notesStatus = document.getElementById('notes-status');
  notesEl.value = safeGet(STORAGE_NOTES, '');
  const updateNotesStatus = () => {
    notesStatus.textContent = `Saved locally (${notesEl.value.length} chars)`;
  };
  updateNotesStatus();

  notesEl.addEventListener('input', () => {
    safeSet(STORAGE_NOTES, notesEl.value);
    updateNotesStatus();
  });

  document.getElementById('btn-copy-notes').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(notesEl.value);
      notesStatus.textContent = 'Copied to clipboard!';
      setTimeout(updateNotesStatus, 1400);
    } catch {
      // Ignore clipboard failure
    }
  });

  document.getElementById('btn-export-notes').addEventListener('click', () => {
    const blob = new Blob([notesEl.value], { type: 'text/markdown' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'k8s-study-notes.md';
    a.click();
    URL.revokeObjectURL(a.href);
  });

  document.getElementById('btn-clear-notes').addEventListener('click', () => {
    notesEl.value = '';
    safeSet(STORAGE_NOTES, '');
    updateNotesStatus();
  });

  // =========================================================================
  // 5. Viewport-Locked Draw-on-Page Canvas (Works Smoothly on iOS Safari!)
  // =========================================================================
  const pageCanvas = document.createElement('canvas');
  pageCanvas.className = 'page-annotate-canvas';
  document.body.appendChild(pageCanvas);
  const pctx = pageCanvas.getContext('2d');

  const minibar = document.createElement('div');
  minibar.className = 'annotate-minibar';
  minibar.innerHTML = `
    <span><strong>Draw</strong></span>
    <button type="button" class="ink-swatch active" data-pcolor="#0F172A" style="background:#0F172A" title="Black"></button>
    <button type="button" class="ink-swatch" data-pcolor="#1D4ED8" style="background:#1D4ED8" title="Blue"></button>
    <button type="button" class="ink-swatch" data-pcolor="#B91C1C" style="background:#B91C1C" title="Red"></button>
    <button type="button" class="mini-btn" id="btn-page-eraser">Erase</button>
    <button type="button" class="mini-btn" id="btn-page-clear">Clear</button>
    <button type="button" class="mini-btn active" id="btn-page-done">Done</button>
  `;
  document.body.appendChild(minibar);

  let pageColor = '#0F172A';
  let pageEraser = false;
  let pageDrawing = false;
  let pageLastPt = null;

  const sizePageCanvas = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.floor(window.innerWidth * dpr);
    const h = Math.floor(window.innerHeight * dpr);
    if (pageCanvas.width === w && pageCanvas.height === h) return;
    pageCanvas.width = w;
    pageCanvas.height = h;
    pctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  const btnToggleAnnotate = document.getElementById('btn-toggle-annotate');
  function setAnnotateMode(on) {
    if (on) {
      document.body.classList.remove('mobile-toc-open');
      document.body.classList.remove('drawer-open');
      btnToggleDrawer.classList.remove('active');
    }
    document.body.classList.toggle('annotate-mode', on);
    btnToggleAnnotate.classList.toggle('accent-active', on);
    if (on) sizePageCanvas();
    syncScrollLock();
  }

  btnToggleAnnotate.addEventListener('click', () => {
    setAnnotateMode(!document.body.classList.contains('annotate-mode'));
  });
  document.getElementById('btn-page-done').addEventListener('click', () => setAnnotateMode(false));

  minibar.querySelectorAll('[data-pcolor]').forEach((sw) => {
    sw.addEventListener('click', () => {
      minibar.querySelectorAll('[data-pcolor]').forEach((s) => s.classList.remove('active'));
      sw.classList.add('active');
      pageColor = sw.dataset.pcolor;
      pageEraser = false;
      document.getElementById('btn-page-eraser').classList.remove('active');
    });
  });

  document.getElementById('btn-page-eraser').addEventListener('click', (e) => {
    pageEraser = !pageEraser;
    e.currentTarget.classList.toggle('active', pageEraser);
  });

  document.getElementById('btn-page-clear').addEventListener('click', () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    pctx.setTransform(1, 0, 0, 1, 0, 0);
    pctx.clearRect(0, 0, pageCanvas.width, pageCanvas.height);
    pctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  });

  pageCanvas.addEventListener('pointerdown', (e) => {
    if (!document.body.classList.contains('annotate-mode')) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    pageCanvas.setPointerCapture(e.pointerId);
    pageDrawing = true;
    pageLastPt = getPt(e, pageCanvas);
  });

  pageCanvas.addEventListener('pointermove', (e) => {
    if (!pageDrawing || !pageLastPt) return;
    const pt = getPt(e, pageCanvas);
    pctx.save();
    pctx.lineCap = 'round';
    pctx.lineJoin = 'round';
    if (pageEraser) {
      pctx.globalCompositeOperation = 'destination-out';
      pctx.lineWidth = 22;
    } else {
      pctx.globalCompositeOperation = 'source-over';
      pctx.lineWidth = 3;
      pctx.strokeStyle = pageColor;
    }
    pctx.beginPath();
    pctx.moveTo(pageLastPt.x, pageLastPt.y);
    pctx.lineTo(pt.x, pt.y);
    pctx.stroke();
    pctx.restore();
    pageLastPt = pt;
  });

  const endPageStroke = () => {
    pageDrawing = false;
    pageLastPt = null;
  };
  pageCanvas.addEventListener('pointerup', endPageStroke);
  pageCanvas.addEventListener('pointercancel', endPageStroke);

  // =========================================================================
  // 6. Responsive Tables, Interactive Checkboxes & Code Copy Buttons
  // =========================================================================
  document.querySelectorAll('table').forEach((table) => {
    if (table.parentElement && table.parentElement.classList.contains('table-scroll')) return;
    const wrap = document.createElement('div');
    wrap.className = 'table-scroll';
    table.parentNode.insertBefore(wrap, table);
    wrap.appendChild(table);
  });

  let dayCounter = 0;
  document.querySelectorAll('table td').forEach((td) => {
    if (td.textContent.trim() === '\u2610') {
      const idx = ++dayCounter;
      const key = `day-${idx}`;
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.className = 'tracker-checkbox';
      td.textContent = '';
      td.style.textAlign = 'center';
      td.appendChild(cb);
      registerTrackerCheckbox(key, cb);
    }
  });

  document.querySelectorAll('pre').forEach((pre) => {
    const code = pre.querySelector('code');
    if (!code) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'copy-code-btn';
    btn.textContent = 'Copy';
    btn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(code.innerText);
        btn.textContent = 'Copied!';
        btn.classList.add('copied');
        setTimeout(() => {
          btn.textContent = 'Copy';
          btn.classList.remove('copied');
        }, 1200);
      } catch {
        // Ignore clipboard failure
      }
    });
    pre.appendChild(btn);
  });

  // =========================================================================
  // 7. Quick Prev / Contents / Next Pagers + Floating Scroll-to-Top FAB
  // =========================================================================
  const sections = Array.from(document.querySelectorAll('.atlas-page, .chapter-block'));
  sections.forEach((sec, i) => {
    if (sec.querySelector('.chapter-pager')) return;
    const pager = document.createElement('nav');
    pager.className = 'chapter-pager';
    pager.setAttribute('aria-label', 'Page navigation');

    const prev = i > 0 ? sections[i - 1] : null;
    const next = i < sections.length - 1 ? sections[i + 1] : null;

    const prevHtml = prev && prev.id
      ? `<a class="pager-btn" href="#${prev.id}">&larr; Prev</a>`
      : `<span></span>`;
    const tocHtml = `<a class="pager-btn" href="#toc">&#9776; Index</a>`;
    const nextHtml = next && next.id
      ? `<a class="pager-btn primary" href="#${next.id}">Next &rarr;</a>`
      : `<span></span>`;

    pager.innerHTML = prevHtml + tocHtml + nextHtml;
    sec.appendChild(pager);
  });

  const fab = document.createElement('button');
  fab.type = 'button';
  fab.className = 'scroll-top-fab';
  fab.setAttribute('aria-label', 'Back to top');
  fab.textContent = '↑';
  fab.addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
  document.body.appendChild(fab);

  let ticking = false;
  window.addEventListener('scroll', () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      fab.classList.toggle('visible', window.scrollY > 380);
      ticking = false;
    });
  }, { passive: true });

  // =========================================================================
  // 8. Focused Single-Chapter Reader (Scoped Scrollbar + Accordion Sync)
  // =========================================================================
  document.body.classList.add('focused-reader');

  let currentView = null;

  const findOwnerView = (el) => {
    if (!el) return null;
    if (el.matches('.chapter-block, .atlas-page, .cover-page, .toc-page')) return el;
    return el.closest('.chapter-block, .atlas-page, .cover-page, .toc-page');
  };

  const highlightSidebarView = (viewId) => {
    accordionItems.forEach((li) => {
      const a = li.querySelector('.acc-link');
      if (a) a.classList.toggle('toc-active', li.dataset.viewId === viewId);
    });
  };

  const showView = (targetEl, pushHash = true, scrollTargetEl = null) => {
    const owner = findOwnerView(targetEl) || coverPageEl || allViews[0];
    if (!owner) return;

    allViews.forEach((v) => v.classList.toggle('is-active-view', v === owner));
    currentView = owner;

    highlightSidebarView(owner.id);
    if (owner.classList.contains('chapter-block')) {
      setAccordionOpen(owner.id);
    } else {
      setAccordionOpen(null);
    }

    if (pushHash) {
      const newHash = `#${(scrollTargetEl || targetEl || owner).id}`;
      if (window.location.hash !== newHash) {
        history.pushState(null, '', newHash);
      }
    }

    if (scrollTargetEl && scrollTargetEl !== owner) {
      requestAnimationFrame(() => {
        scrollTargetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    } else {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }

    setTocOpen(false);
  };

  // Delegated click handler for all internal anchor links
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href^="#"]');
    if (!a) return;
    const rawId = a.getAttribute('href').slice(1);
    if (!rawId) return;
    const target = document.getElementById(rawId);
    if (!target) return;
    const owner = findOwnerView(target);
    if (!owner) return;

    e.preventDefault();
    if (owner === currentView && target !== owner) {
      history.pushState(null, '', `#${rawId}`);
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setTocOpen(false);
    } else {
      showView(owner, true, target);
    }
  });

  const syncFromHash = () => {
    const raw = (window.location.hash || '').slice(1);
    if (!raw) {
      showView(coverPageEl || allViews[0], false, null);
      return;
    }
    const target = document.getElementById(raw);
    if (target) {
      showView(target, false, target);
    } else {
      showView(coverPageEl || allViews[0], false, null);
    }
  };

  window.addEventListener('hashchange', syncFromHash);
  syncFromHash();
})();
