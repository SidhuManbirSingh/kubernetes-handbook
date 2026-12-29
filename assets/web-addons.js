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
  // 1. Unified Toolbar, Backdrop, Sidebar Header & Scribble Drawer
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

  // Enhance sidebar with sticky mobile header, close button & live filter input
  const sidebar = document.querySelector('.screen-sidebar');
  if (sidebar) {
    const inner = document.createElement('div');
    inner.className = 'sidebar-inner-scroll';
    while (sidebar.firstChild) {
      inner.appendChild(sidebar.firstChild);
    }

    const mobileHeader = document.createElement('div');
    mobileHeader.className = 'mobile-sidebar-header';
    mobileHeader.innerHTML = `
      <strong>Handbook Contents</strong>
      <button type="button" class="sidebar-close-btn" id="btn-close-toc" aria-label="Close Contents">&#10005; Close</button>
    `;

    const filterWrap = document.createElement('div');
    filterWrap.className = 'toc-filter-wrap';
    filterWrap.innerHTML = `<input type="search" class="toc-filter-input" id="toc-filter-input" placeholder="Search days, charts, topics..." aria-label="Filter table of contents" />`;

    inner.insertBefore(filterWrap, inner.firstChild);
    sidebar.appendChild(mobileHeader);
    sidebar.appendChild(inner);

    const filterInput = document.getElementById('toc-filter-input');
    const sidebarItems = Array.from(inner.querySelectorAll('li'));
    filterInput.addEventListener('input', () => {
      const q = filterInput.value.trim().toLowerCase();
      sidebarItems.forEach((li) => {
        const match = !q || li.textContent.toLowerCase().includes(q);
        li.style.display = match ? '' : 'none';
      });
    });
  }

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
  const btnToggleDrawer = document.getElementById('btn-toggle-drawer');
  const btnBackDrawer = document.getElementById('btn-back-drawer');
  const btnCloseDrawer = document.getElementById('btn-close-drawer');

  const syncScrollLock = () => {
    const mobile = window.innerWidth < 1180;
    const anyOpen =
      document.body.classList.contains('mobile-toc-open') ||
      document.body.classList.contains('drawer-open');
    document.body.classList.toggle('overlay-locked', mobile && anyOpen);
  };

  const setTocOpen = (open) => {
    if (open) setDrawerOpen(false);
    document.body.classList.toggle('mobile-toc-open', open);
    syncScrollLock();
    if (open && sidebar) {
      const activeLink = sidebar.querySelector('a.toc-active');
      if (activeLink) {
        activeLink.scrollIntoView({ block: 'center', behavior: 'instant' });
      }
    }
  };

  const setDrawerOpen = (open) => {
    if (open) {
      document.body.classList.remove('mobile-toc-open');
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
  btnToggleDrawer.addEventListener('click', () => {
    setDrawerOpen(!document.body.classList.contains('drawer-open'));
  });
  btnBackDrawer.addEventListener('click', () => setDrawerOpen(false));
  btnCloseDrawer.addEventListener('click', () => setDrawerOpen(false));
  backdrop.addEventListener('click', () => {
    setTocOpen(false);
    setDrawerOpen(false);
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      setTocOpen(false);
      setDrawerOpen(false);
      setAnnotateMode(false);
    }
  });

  if (sidebar) {
    sidebar.querySelectorAll('a').forEach((a) => {
      a.addEventListener('click', () => setTocOpen(false));
    });
  }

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

  let trackerState = {};
  try {
    trackerState = JSON.parse(safeGet(STORAGE_TRACKER, '{}')) || {};
  } catch {
    trackerState = {};
  }

  let dayCounter = 0;
  document.querySelectorAll('table td').forEach((td) => {
    if (td.textContent.trim() === '\u2610') {
      const idx = ++dayCounter;
      const key = `day-${idx}`;
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.className = 'tracker-checkbox';
      cb.checked = Boolean(trackerState[key]);
      const tr = td.closest('tr');
      if (tr && cb.checked) tr.classList.add('tracker-done');
      cb.addEventListener('change', () => {
        trackerState[key] = cb.checked;
        safeSet(STORAGE_TRACKER, JSON.stringify(trackerState));
        if (tr) tr.classList.toggle('tracker-done', cb.checked);
      });
      td.textContent = '';
      td.style.textAlign = 'center';
      td.appendChild(cb);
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
  // 8. Active Sidebar TOC Highlighting on Scroll
  // =========================================================================
  if (sidebar) {
    const links = Array.from(sidebar.querySelectorAll('a[href^="#"]'));
    const targets = links
      .map((a) => ({ a, el: document.getElementById(a.getAttribute('href').slice(1)) }))
      .filter((item) => item.el);

    if ('IntersectionObserver' in window && targets.length > 0) {
      const obs = new IntersectionObserver(
        (entries) => {
          const visible = entries.find((e) => e.isIntersecting);
          if (!visible) return;
          links.forEach((l) => l.classList.remove('toc-active'));
          const match = targets.find((t) => t.el === visible.target);
          if (match) match.a.classList.add('toc-active');
        },
        { rootMargin: '-12% 0px -72% 0px', threshold: 0 }
      );
      targets.forEach((t) => obs.observe(t.el));
    }
  }
})();
