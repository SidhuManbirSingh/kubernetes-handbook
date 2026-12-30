(() => {
  'use strict';

  const STORAGE_TRACKER = 'k8s_handbook_tracker_v1';
  const STORAGE_THEME = 'k8s_handbook_theme_v1';
  const STORAGE_SIDEBAR = 'k8s_handbook_sidebar_v1';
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
      .replace(/\b30-Day Handbook\b/g, '30-Chapter Handbook')
      .replace(/\bDay\s+(\d+)\b/g, 'Chapter $1');

  document.querySelectorAll('.chapter-block:not(.qbank-block) > h1, .toc-page .toc-label, .chapter-jump-bar > span, .atlas-related-links > a').forEach((el) => {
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
  // 1. Unified Toolbar & Backdrop (No Scribble Pad!)
  // =========================================================================
  const backdrop = document.createElement('div');
  backdrop.className = 'ui-backdrop';
  backdrop.setAttribute('aria-hidden', 'true');
  document.body.appendChild(backdrop);

  const toolbar = document.createElement('div');
  toolbar.className = 'study-toolbar';
  toolbar.innerHTML = `
    <button type="button" class="study-btn sidebar-toggle-btn" id="btn-toggle-sidebar" aria-label="Toggle Contents">
      &#9776; <span class="btn-label-full">Contents</span><span class="btn-label-short">Pages</span>
    </button>
    <div class="toolbar-right-group">
      <button type="button" class="study-btn" id="btn-toggle-tracker" title="Open Progress Tracker" aria-label="Open Progress Tracker">
        &#9745; <span class="btn-label-full">Tracker</span><span class="btn-label-short">Track</span>
      </button>
      <button type="button" class="study-btn" id="btn-toggle-theme" title="Switch Light / Dark mode" aria-label="Toggle color theme">
        <span id="theme-icon">&#127769;</span> <span class="btn-label-full" id="theme-label">Dark</span>
      </button>
      <button type="button" class="study-btn" id="btn-toggle-annotate" title="Draw directly on screen">
        &#128397; <span class="btn-label-full">Draw</span><span class="btn-label-short">Draw</span>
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
  // 1c. Rebuild Sidebar:
  //     Part I (Chapters 0-30) + Part II (Visual Appendix Charts 1-8)
  //     + Part III (CKA 2026 Question Bank: 115+ Drills)
  //     Collapsible on BOTH Desktop and Mobile/iPad!
  // =========================================================================
  const allChapterBlocks = Array.from(document.querySelectorAll('.chapter-block:not(.qbank-block)'));
  const allAtlasPages = Array.from(document.querySelectorAll('.atlas-page'));
  const allQbankBlocks = Array.from(document.querySelectorAll('.qbank-block'));
  const coverPageEl = document.getElementById('cover');
  const tocPageEl = document.getElementById('toc');
  const allViews = [coverPageEl, tocPageEl, ...allChapterBlocks, ...allAtlasPages, ...allQbankBlocks].filter(Boolean);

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

  const qbankMeta = allQbankBlocks.map((block) => {
    const h1 = block.querySelector('h1');
    const title = h1 ? h1.textContent.trim() : block.id;
    const subItems = [];
    block.querySelectorAll('h2').forEach((h2) => {
      if (h2.id) subItems.push({ id: h2.id, label: h2.textContent.trim() });
    });
    return { id: block.id, title, subItems, el: block };
  });

  const sidebar = document.querySelector('.screen-sidebar');
  const accordionItems = [];

  function buildAccordionGroup(items, parentUl) {
    items.forEach((item) => {
      const li = document.createElement('li');
      li.className = 'acc-item';
      li.dataset.viewId = item.id;

      const row = document.createElement('div');
      row.className = 'acc-row';

      const link = document.createElement('a');
      link.className = 'acc-link';
      link.href = `#${item.id}`;
      link.textContent = item.title;

      row.appendChild(link);
      if (item.subItems && item.subItems.length > 0) {
        const toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'acc-chevron';
        toggle.setAttribute('aria-label', `Toggle sections for ${item.title}`);
        toggle.setAttribute('aria-expanded', 'false');
        toggle.innerHTML = '&#9656;';
        row.appendChild(toggle);
        li.appendChild(row);

        const subUl = document.createElement('ul');
        subUl.className = 'acc-sublist';
        item.subItems.forEach((s) => {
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
          setAccordionOpen(willOpen ? item.id : null);
        });
      } else {
        li.appendChild(row);
      }

      parentUl.appendChild(li);
      accordionItems.push(li);
    });
  }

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
      <button type="button" class="sidebar-mini-link sidebar-hide-btn" id="btn-hide-sidebar" title="Hide Contents sidebar">&#9664; Hide</button>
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
    buildAccordionGroup(chapterMeta, p1List);
    inner.appendChild(p1List);

    // Part II: Visual Appendix (Charts 1-8)
    const p2Label = document.createElement('div');
    p2Label.className = 'sidebar-part-label sidebar-part-two';
    p2Label.textContent = 'Part II: Visual Appendix (Charts 1–8)';
    inner.appendChild(p2Label);

    const p2List = document.createElement('ul');
    p2List.className = 'sidebar-acc-list';
    buildAccordionGroup(atlasMeta, p2List);
    inner.appendChild(p2List);

    // Part III: CKA 2026 Question Bank (115+ Drills)
    if (qbankMeta.length > 0) {
      const p3Label = document.createElement('div');
      p3Label.className = 'sidebar-part-label sidebar-part-three';
      p3Label.textContent = 'Part III: CKA 2026 Question Bank';
      inner.appendChild(p3Label);

      const p3List = document.createElement('ul');
      p3List.className = 'sidebar-acc-list';
      buildAccordionGroup(qbankMeta, p3List);
      inner.appendChild(p3List);
    }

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

  const trackerCheckboxMap = new Map();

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

  // =========================================================================
  // 2. Coordinated Sidebar & Drawer State (Desktop Collapse + Mobile Overlay)
  // =========================================================================
  const btnToggleSidebar = document.getElementById('btn-toggle-sidebar');
  const btnCloseToc = document.getElementById('btn-close-toc');
  const btnHideSidebar = document.getElementById('btn-hide-sidebar');
  const btnToggleTracker = document.getElementById('btn-toggle-tracker');
  const btnBackTracker = document.getElementById('btn-back-tracker');
  const btnCloseTracker = document.getElementById('btn-close-tracker');

  const isDesktop = () => window.innerWidth >= 1180;

  // Restore saved desktop collapse preference (default: open)
  if (safeGet(STORAGE_SIDEBAR, 'open') === 'collapsed') {
    document.body.classList.add('sidebar-collapsed');
  }

  const syncScrollLock = () => {
    const mobile = !isDesktop();
    const anyOpen =
      document.body.classList.contains('mobile-toc-open') ||
      document.body.classList.contains('tracker-open');
    document.body.classList.toggle('overlay-locked', mobile && anyOpen);
  };

  const setDesktopSidebarCollapsed = (collapsed) => {
    document.body.classList.toggle('sidebar-collapsed', collapsed);
    safeSet(STORAGE_SIDEBAR, collapsed ? 'collapsed' : 'open');
  };

  const setTocOpen = (open) => {
    if (isDesktop()) {
      setDesktopSidebarCollapsed(!open);
      return;
    }
    if (open) setTrackerOpen(false);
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
      setAnnotateMode(false);
    }
    document.body.classList.toggle('tracker-open', open);
    if (btnToggleTracker) btnToggleTracker.classList.toggle('active', open);
    syncScrollLock();
  };

  btnToggleSidebar.addEventListener('click', () => {
    if (isDesktop()) {
      setDesktopSidebarCollapsed(!document.body.classList.contains('sidebar-collapsed'));
    } else {
      setTocOpen(!document.body.classList.contains('mobile-toc-open'));
    }
  });
  if (btnCloseToc) btnCloseToc.addEventListener('click', () => setTocOpen(false));
  if (btnHideSidebar) {
    btnHideSidebar.addEventListener('click', () => setDesktopSidebarCollapsed(true));
  }
  if (btnToggleTracker) {
    btnToggleTracker.addEventListener('click', () => {
      setTrackerOpen(!document.body.classList.contains('tracker-open'));
    });
  }
  if (btnBackTracker) btnBackTracker.addEventListener('click', () => setTrackerOpen(false));
  if (btnCloseTracker) btnCloseTracker.addEventListener('click', () => setTrackerOpen(false));
  backdrop.addEventListener('click', () => {
    setTocOpen(false);
    setTrackerOpen(false);
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!isDesktop()) setTocOpen(false);
      setTrackerOpen(false);
      setAnnotateMode(false);
    }
  });

  window.addEventListener('resize', () => {
    syncScrollLock();
    if (document.body.classList.contains('annotate-mode')) sizePageCanvas();
  });

  // =========================================================================
  // 3. Draw-on-Page Overlay with Apple Pencil Only Mode (Finger Scrolls!)
  // =========================================================================
  const pageCanvas = document.createElement('canvas');
  pageCanvas.className = 'page-annotate-canvas pencil-only';
  document.body.appendChild(pageCanvas);
  const pctx = pageCanvas.getContext('2d');

  const minibar = document.createElement('div');
  minibar.className = 'annotate-minibar';
  minibar.innerHTML = `
    <button type="button" class="mini-btn active" id="btn-pencil-only" title="When ON, Apple Pencil & mouse draw while fingers scroll">Pencil Only</button>
    <button type="button" class="ink-swatch active" data-pcolor="#FACC15" style="background:#FACC15" title="Yellow Highlighter"></button>
    <button type="button" class="ink-swatch" data-pcolor="#1D4ED8" style="background:#1D4ED8" title="Blue"></button>
    <button type="button" class="ink-swatch" data-pcolor="#EF4444" style="background:#EF4444" title="Red"></button>
    <button type="button" class="mini-btn" id="btn-page-eraser">Erase</button>
    <button type="button" class="mini-btn" id="btn-page-clear">Clear</button>
    <button type="button" class="mini-btn active" id="btn-page-done">Done</button>
  `;
  document.body.appendChild(minibar);

  let pencilOnly = true;
  let pageColor = '#FACC15';
  let pageEraser = false;
  let pageDrawing = false;
  let pageLastPt = null;

  const getPt = (e, targetCanvas) => {
    const r = targetCanvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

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
      document.body.classList.remove('tracker-open');
      if (btnToggleTracker) btnToggleTracker.classList.remove('active');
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

  const btnPencilOnly = document.getElementById('btn-pencil-only');
  btnPencilOnly.addEventListener('click', () => {
    pencilOnly = !pencilOnly;
    btnPencilOnly.classList.toggle('active', pencilOnly);
    btnPencilOnly.textContent = pencilOnly ? 'Pencil Only' : 'Finger + Pen';
    pageCanvas.classList.toggle('pencil-only', pencilOnly);
  });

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

  // iPadOS Safari: only prevent scrolling when drawing with Apple Pencil (or Finger+Pen mode)
  const preventIfDrawingTouch = (e) => {
    if (!document.body.classList.contains('annotate-mode')) return;
    if (!pencilOnly) {
      e.preventDefault();
      return;
    }
    const hasStylus = Array.from(e.touches || []).some((t) => t.touchType === 'stylus');
    if (hasStylus) e.preventDefault();
  };
  pageCanvas.addEventListener('touchstart', preventIfDrawingTouch, { passive: false });
  pageCanvas.addEventListener('touchmove', preventIfDrawingTouch, { passive: false });

  pageCanvas.addEventListener('pointerdown', (e) => {
    if (!document.body.classList.contains('annotate-mode')) return;
    if (pencilOnly && e.pointerType === 'touch') return; // let finger scroll/zoom naturally
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    pageCanvas.setPointerCapture(e.pointerId);
    pageDrawing = true;
    pageLastPt = getPt(e, pageCanvas);
  });

  pageCanvas.addEventListener('pointermove', (e) => {
    if (!pageDrawing || !pageLastPt) return;
    if (pencilOnly && e.pointerType === 'touch') return;
    const pt = getPt(e, pageCanvas);
    pctx.save();
    pctx.lineCap = 'round';
    pctx.lineJoin = 'round';
    if (pageEraser) {
      pctx.globalCompositeOperation = 'destination-out';
      pctx.lineWidth = 22;
    } else {
      pctx.globalCompositeOperation = 'source-over';
      pctx.lineWidth = pageColor === '#FACC15' ? 6 : 3;
      pctx.globalAlpha = pageColor === '#FACC15' ? 0.55 : 1;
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
  // 4. Responsive Tables, Synced Chapter 0 Checkboxes & Code Copy Buttons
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
  // 5. Quick Prev / Contents / Next Pagers + Floating Scroll-to-Top FAB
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
  // 6. Focused Single-View Reader (Scoped Scrollbar + Accordion Sync)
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

    if (!isDesktop()) setTocOpen(false);
  };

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
      if (!isDesktop()) setTocOpen(false);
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
    showView(target || coverPageEl || allViews[0], false, target || null);
  };

  window.addEventListener('hashchange', syncFromHash);
  syncFromHash();
})();
