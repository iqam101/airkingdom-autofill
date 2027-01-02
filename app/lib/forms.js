// The forms window: one tab per form, each a browser view inside the app. Tabs are
// opened together and filled one at a time. Nothing in here ever submits a form.
const { app, BrowserWindow, WebContentsView, Menu, dialog, ipcMain, session, shell } = require('electron');
const { EventEmitter } = require('events');
const fs = require('fs');
const path = require('path');

const SITES = {
  earrival: { url: 'https://indianvisaonline.gov.in/earrival/', name: 'e-Arrival Card' },
  airsuvidha: { url: 'https://airsuvidha.civilaviation.gov.in/', name: 'Air Suvidha' },
};
const BAR_HEIGHT = 88; // tab strip plus the guide line under it
const MAX_OPEN = 20;
// Long enough for a slow site: the page waits up to 75 seconds for the site's lists first.
const FILL_TIMEOUT = 4 * 60 * 1000;
// A page that has not shown its form by now is stuck. It is loaded once more, then reported.
const OPEN_TIMEOUT = 150 * 1000;

// The results page of Air Suvidha lists each person's name next to their registration number,
// and its files are named after that number.
const ROWS = `[...document.querySelectorAll('.ack-copax-table tbody tr')].map((r) => ({
  name: (r.querySelector('.ack-copax-table-name') || {}).textContent || '', reg: (r.querySelector('.ack-copax-reg-no') || {}).textContent || '' }))`;

function siteOfUrl(u) {
  try {
    const x = new URL(u);
    if (x.protocol !== 'https:') return null;
    if (x.hostname === 'airsuvidha.civilaviation.gov.in') return 'airsuvidha';
    if (x.hostname === 'indianvisaonline.gov.in' && /^\/earrival(\/|$)/i.test(x.pathname)) return 'earrival';
  } catch { /* not a URL */ }
  return null;
}

class Forms extends EventEmitter {
  // opts: { pagePreload, barPreload, barHtml, icon, saveFile, showFile }
  constructor(opts) {
    super();
    this.opts = opts;
    this.win = null;
    this.tabs = [];
    this.activeId = null;
    this.nextId = 1;
    this.queue = Promise.resolve();
    this.ses = null;
    this.quitting = false;

    ipcMain.on('form:event', (e, msg) => this.onPage(e.sender, msg));
    ipcMain.handle('bar:state', (e) => (this.fromBar(e) ? this.state() : null));
    ipcMain.handle('bar:act', (e, act, id) => { if (this.fromBar(e)) this.act(act, id); return true; });
  }

  get count() { return this.tabs.length; }

  fromBar(e) { return !!this.win && !this.win.isDestroyed() && e.sender === this.win.webContents; }

  session() {
    if (this.ses) return this.ses;
    const ses = session.fromPartition('persist:forms');
    // A plain Chrome user agent, so the sites treat the tabs like ordinary Chrome tabs.
    ses.setUserAgent(`Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${process.versions.chrome} Safari/537.36`);
    ses.setPermissionRequestHandler((_wc, perm, cb) => cb(perm === 'clipboard-sanitized-write' || perm === 'fullscreen'));
    ses.setPermissionCheckHandler((_wc, perm) => perm === 'clipboard-sanitized-write');
    ses.on('will-download', (_e, item, wc) => this.onDownload(item, wc));
    this.ses = ses;
    return ses;
  }

  // The card or acknowledgment a site hands out after the operator has submitted. It lands in
  // a private folder first; saveFile then names it and moves it to the folder from Settings.
  onDownload(item, wc) {
    const t = this.tabs.find((x) => x.view.webContents === wc);
    const original = item.getFilename() || 'file.pdf';
    const dir = path.join(app.getPath('userData'), 'incoming');
    fs.mkdirSync(dir, { recursive: true });
    const tmp = path.join(dir, `${Date.now()}-${this.nextFile = (this.nextFile || 0) + 1}.part`);
    item.setSavePath(tmp);
    const site = (t && t.job && t.job.site) || siteOfUrl(wc && !wc.isDestroyed() ? wc.getURL() : '');
    const people = t && t.job ? [t.job.passenger, ...(t.job.passenger.members || [])] : [];
    // Read now: the page may be closed by the time the file is complete.
    const rows = site === 'airsuvidha' && wc ? wc.executeJavaScript(ROWS).catch(() => []) : Promise.resolve([]);
    const slow = new Promise((resolve) => { setTimeout(resolve, 3000, []); });
    const entry = { name: original, state: 'saving' };
    if (t) (t.files = t.files || []).push(entry);
    this.push();
    item.once('done', async (_ev, state) => {
      try {
        if (state !== 'completed') throw new Error(`${original} was not downloaded. Press the site's own download button again.`);
        const r = await this.opts.saveFile({ tmp, original, site, people, rows: await Promise.race([rows, slow]) });
        if (r.error) throw new Error(r.error);
        Object.assign(entry, { state: 'saved', file: r.file, name: path.basename(r.file), folder: path.dirname(r.file), sure: r.sure, moved: r.moved });
        this.emit('saved', { site, file: r.file, owners: r.owners });
      } catch (e) {
        Object.assign(entry, { state: 'failed', error: e.message });
      }
      this.push();
    });
  }

  // ---------- window ----------
  ensureWindow() {
    if (this.win && !this.win.isDestroyed()) return this.win;
    const win = new BrowserWindow({
      width: 1280, height: 880, minWidth: 900, minHeight: 600,
      title: 'Airkingdom Autofill - Forms', backgroundColor: '#f3f5f8', show: false, icon: this.opts.icon,
      webPreferences: { preload: this.opts.barPreload, contextIsolation: true, sandbox: true, nodeIntegration: false },
    });
    win.loadFile(this.opts.barHtml);
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (e) => e.preventDefault());
    win.webContents.on('before-input-event', (e, input) => this.shortcut(e, input));
    win.webContents.on('did-finish-load', () => this.push());
    win.once('ready-to-show', () => win.show());
    for (const ev of ['resize', 'maximize', 'unmaximize', 'restore', 'enter-full-screen', 'leave-full-screen']) win.on(ev, () => this.layout());
    win.on('close', (e) => {
      if (this.quitting || !this.tabs.length) return;
      if (!this.confirmClose(win)) e.preventDefault();
    });
    win.on('closed', () => {
      for (const t of [...this.tabs]) this.destroyTab(t);
      this.win = null;
      this.emit('change');
    });
    this.win = win;
    return win;
  }

  // Asks before open forms are thrown away. Returns true when it is fine to close.
  confirmClose(parent) {
    if (!this.tabs.length) return true;
    const n = this.tabs.length;
    const r = dialog.showMessageBoxSync(parent, {
      type: 'question', buttons: ['Close the forms', 'Cancel'], defaultId: 1, cancelId: 1, noLink: true,
      title: 'Airkingdom Autofill',
      message: `Close ${n === 1 ? 'the open form' : `all ${n} open forms`}?`,
      detail: 'Anything typed into a form that has not been submitted is lost.',
    });
    return r === 0;
  }

  show() {
    if (!this.win || this.win.isDestroyed()) return false;
    if (this.win.isMinimized()) this.win.restore();
    this.win.show();
    this.win.focus();
    return true;
  }

  closeAll() {
    this.quitting = true;
    if (this.win && !this.win.isDestroyed()) this.win.close();
  }

  layout() {
    if (!this.win || this.win.isDestroyed()) return;
    const [width, height] = this.win.getContentSize();
    for (const t of this.tabs) t.view.setBounds({ x: 0, y: BAR_HEIGHT, width, height: Math.max(0, height - BAR_HEIGHT) });
  }

  // ---------- tabs ----------
  open(jobs) {
    const fresh = jobs.filter((j) => !this.tabs.some((t) => t.job && t.job.jobId === j.jobId));
    if (this.tabs.length + fresh.length > MAX_OPEN) {
      return { error: `That would make ${this.tabs.length + fresh.length} open forms. Close some tabs in the forms window first, so no more than ${MAX_OPEN} are open at once.` };
    }
    this.ensureWindow();
    let first = null;
    for (const job of jobs) {
      let t = this.tabs.find((x) => x.job && x.job.jobId === job.jobId);
      if (t) {
        // The same passenger and form is already open: start it again on a fresh page.
        t.job = job;
        t.reviewed = false;
        t.state = 'opening';
        t.error = '';
        t.summary = null;
        t.files = [];
        t.retried = false;
        t.reloaded = false;
        t.view.webContents.loadURL(SITES[job.site].url).catch(() => {});
      } else {
        t = this.addTab(SITES[job.site].url, job);
      }
      this.watchOpening(t);
      first = first || t;
      this.emit('job', { jobId: job.jobId, status: 'opened' });
    }
    if (first) this.select(first.id);
    this.show();
    this.push();
    return { opened: jobs.length };
  }

  addTab(url, job) {
    const view = new WebContentsView({
      webPreferences: {
        session: this.session(), preload: this.opts.pagePreload,
        contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false, spellcheck: false,
      },
    });
    const t = { id: this.nextId++, view, job: job || null, state: job ? 'opening' : 'free', error: '', summary: null, retried: false };
    const wc = view.webContents;
    wc.setWindowOpenHandler(({ url: target }) => {
      if (siteOfUrl(target)) this.select(this.addTab(target, null).id);
      else if (/^https?:\/\//i.test(target)) shell.openExternal(target);
      return { action: 'deny' };
    });
    for (const ev of ['page-title-updated', 'did-start-loading', 'did-stop-loading']) wc.on(ev, () => this.push());
    wc.on('did-navigate', () => {
      // A reload or a new page drops what was filled.
      if (t.waiter) t.waiter.resolve({ ok: false, error: 'The page reloaded while it was being filled. Use Fill again.' });
      else if (t.state === 'filled' || t.state === 'error') t.state = 'reloaded';
      this.push();
    });
    wc.on('did-fail-load', (_e, code, desc, failedUrl, isMain) => {
      if (!isMain || code === -3) return; // -3: replaced by another navigation
      if (t.state === 'opening' && !t.retried) {
        t.retried = true;
        setTimeout(() => { if (this.tabs.includes(t)) wc.loadURL(failedUrl).catch(() => {}); }, 2000);
        return;
      }
      t.error = `The page did not load (${desc}). Press Reload.`;
      if (t.job && t.state === 'opening') { t.state = 'error'; this.emit('job', { jobId: t.job.jobId, status: 'error', error: t.error }); }
      this.push();
    });
    wc.on('render-process-gone', () => {
      if (t.waiter) t.waiter.resolve({ ok: false, error: 'The page stopped working. Press Reload, then Fill again.' });
      t.state = t.job ? 'error' : t.state;
      t.error = 'The page stopped working. Press Reload, then Fill again.';
      this.push();
    });
    wc.on('before-input-event', (e, input) => this.shortcut(e, input));
    wc.on('context-menu', (_e, params) => this.contextMenu(t, params));
    view.setVisible(false);
    this.win.contentView.addChildView(view);
    this.tabs.push(t);
    this.layout();
    wc.loadURL(url).catch(() => {});
    return t;
  }

  select(id) {
    const t = this.tabs.find((x) => x.id === id);
    if (!t) return;
    this.activeId = id;
    for (const x of this.tabs) x.view.setVisible(x === t);
    t.view.webContents.focus();
    this.push();
  }

  destroyTab(t) {
    const i = this.tabs.indexOf(t);
    if (i < 0) return;
    this.tabs.splice(i, 1);
    clearTimeout(t.openTimer);
    if (t.waiter) t.waiter.resolve({ ok: false, closed: true });
    if (t.job) this.emit('job', { jobId: t.job.jobId, status: 'closed' });
    try { if (this.win && !this.win.isDestroyed()) this.win.contentView.removeChildView(t.view); } catch { /* window gone */ }
    try { t.view.webContents.close(); } catch { /* already closed */ }
    if (this.activeId === t.id) {
      this.activeId = null;
      const next = this.tabs[Math.min(i, this.tabs.length - 1)];
      if (next) this.select(next.id);
    }
  }

  closeTab(id) {
    const t = this.tabs.find((x) => x.id === id);
    if (!t) return;
    this.destroyTab(t);
    if (!this.tabs.length && this.win && !this.win.isDestroyed()) { this.win.close(); return; }
    this.push();
  }

  // ---------- filling ----------
  onPage(sender, msg) {
    const t = this.tabs.find((x) => x.view.webContents === sender);
    if (!t || !msg) return;
    if (msg.type === 'pageReady') {
      if (!t.job || t.state !== 'opening' || msg.site !== t.job.site) return;
      if (msg.lists === false && !t.reloaded) this.loadAgain(t);
      else this.enqueue(t);
    } else if (msg.type === 'report') {
      if (!t.job || msg.jobId !== t.job.jobId) return;
      t.summary = msg.summary;
      this.emit('job', { jobId: t.job.jobId, status: 'filled', summary: msg.summary });
      this.push();
    } else if (msg.type === 'fillDone') {
      if (t.waiter && t.waiter.jobId === msg.jobId) t.waiter.resolve(msg);
    }
  }

  // The site got stuck or never sent its country and purpose lists. Loads the page once more.
  loadAgain(t) {
    t.reloaded = true;
    t.state = 'opening';
    this.watchOpening(t);
    t.view.webContents.loadURL(SITES[t.job.site].url).catch(() => {});
    this.push();
  }

  watchOpening(t) {
    clearTimeout(t.openTimer);
    t.openTimer = setTimeout(() => {
      if (!this.tabs.includes(t) || !t.job || t.state !== 'opening') return;
      if (!t.reloaded) { this.loadAgain(t); return; }
      t.state = 'error';
      t.error = 'The website is not answering. Press Fill again when it is working.';
      this.emit('job', { jobId: t.job.jobId, status: 'error', error: t.error });
      this.push();
    }, OPEN_TIMEOUT);
  }

  enqueue(t) {
    t.state = 'queued';
    this.push();
    this.queue = this.queue.then(() => this.fill(t)).catch(() => {});
  }

  // One tab at a time, in the background. The tab on screen is never switched, so the
  // operator can type a captcha on one customer while the next ones are being filled.
  async fill(t) {
    if (!this.tabs.includes(t) || !t.job) return;
    t.state = 'filling';
    t.error = '';
    this.push();
    this.emit('job', { jobId: t.job.jobId, status: 'filling' });
    const res = await new Promise((resolve) => {
      const timer = setTimeout(() => resolve({ ok: false, error: 'The page did not answer in time. Use Fill again.' }), FILL_TIMEOUT);
      t.waiter = { jobId: t.job.jobId, resolve: (m) => { clearTimeout(timer); t.waiter = null; resolve(m); } };
      t.view.webContents.send('form:fill', { ...t.job, lastTry: !!t.reloaded });
    });
    if (!this.tabs.includes(t) || res.closed) return;
    if (res.retry && !t.reloaded) {
      this.loadAgain(t);
      return;
    }
    if (res.ok) {
      t.state = 'filled';
    } else {
      t.state = 'error';
      t.error = res.error || 'Could not fill this form.';
      this.emit('job', { jobId: t.job.jobId, status: 'error', error: t.error });
    }
    this.push();
  }

  refill(t) {
    if (!t.job || t.state === 'queued' || t.state === 'filling') return;
    t.error = '';
    t.summary = null;
    t.reloaded = false;
    if (siteOfUrl(t.view.webContents.getURL()) === t.job.site && !t.view.webContents.isLoading()) {
      this.enqueue(t);
    } else {
      t.state = 'opening';
      t.retried = false;
      this.watchOpening(t);
      t.view.webContents.loadURL(SITES[t.job.site].url).catch(() => {});
      this.push();
    }
  }

  // ---------- operator actions ----------
  act(action, id) {
    const t = this.tabs.find((x) => x.id === (id || this.activeId));
    if (action === 'select') this.select(id);
    else if (!t) return;
    else if (action === 'close') this.closeTab(t.id);
    else if (action === 'reload') t.view.webContents.reload();
    else if (action === 'back') { if (t.view.webContents.navigationHistory.canGoBack()) t.view.webContents.navigationHistory.goBack(); }
    else if (action === 'refill') this.refill(t);
    else if (action === 'next') this.next(t);
    else if (action === 'folder') { const f = (t.files || []).filter((x) => x.file).pop(); if (f) this.opts.showFile(f.file); }
  }

  // The operator has finished this form (captcha or OTP typed, submitted). Marks it done
  // and opens the next form that is not done yet, in tab order.
  next(t) {
    t.reviewed = true;
    const i = this.tabs.indexOf(t);
    const rest = [...this.tabs.slice(i + 1), ...this.tabs.slice(0, i)];
    const n = rest.find((x) => !x.reviewed);
    if (n) this.select(n.id); else this.push();
  }

  shortcut(e, input) {
    if (input.type !== 'keyDown') return;
    const ctrl = input.control || input.meta;
    const key = input.key.toLowerCase();
    let handled = true;
    if (ctrl && key === 'w') this.act('close');
    else if ((ctrl && key === 'r') || key === 'f5') this.act('reload');
    else if (input.alt && key === 'arrowleft') this.act('back');
    else if (ctrl && key === 'tab' && this.tabs.length) {
      const i = this.tabs.findIndex((x) => x.id === this.activeId);
      const n = this.tabs.length;
      this.select(this.tabs[(i + (input.shift ? n - 1 : 1)) % n].id);
    } else handled = false;
    if (handled) e.preventDefault();
  }

  contextMenu(t, params) {
    const items = [];
    if (params.isEditable) {
      items.push({ role: 'cut', enabled: params.editFlags.canCut }, { role: 'copy', enabled: params.editFlags.canCopy },
        { role: 'paste', enabled: params.editFlags.canPaste }, { type: 'separator' }, { role: 'selectAll' });
    } else if (params.selectionText) {
      items.push({ role: 'copy' });
    }
    if (items.length) items.push({ type: 'separator' });
    items.push({ label: 'Back', enabled: t.view.webContents.navigationHistory.canGoBack(), click: () => this.act('back', t.id) },
      { label: 'Reload', click: () => this.act('reload', t.id) });
    Menu.buildFromTemplate(items).popup({ window: this.win });
  }

  // ---------- state for the tab strip ----------
  state() {
    return {
      activeId: this.activeId,
      tabs: this.tabs.map((t) => {
        const wc = t.view.webContents;
        const s = t.summary;
        return {
          id: t.id,
          siteKey: t.job ? t.job.site : '',
          reviewed: !!t.reviewed,
          site: t.job ? SITES[t.job.site].name : '',
          passenger: t.job ? (t.job.passenger.fullName || t.job.passenger.passportNo || 'Passenger')
            + ((t.job.passenger.members || []).length ? ` +${t.job.passenger.members.length}` : '') : '',
          title: wc.getTitle() || wc.getURL(),
          state: t.state,
          error: t.error,
          files: (t.files || []).map(({ name, folder, state, error, sure, moved }) => ({ name, folder, state, error, sure, moved })),
          loading: wc.isLoading(),
          canBack: wc.navigationHistory.canGoBack(),
          canRefill: !!t.job && t.state !== 'queued' && t.state !== 'filling',
          summary: s ? { ok: s.ok, problems: s.problems, manual: s.manual } : null,
        };
      }),
    };
  }

  push() {
    if (this.win && !this.win.isDestroyed()) this.win.webContents.send('bar:state', this.state());
    this.emit('change');
  }
}

module.exports = { Forms, SITES, MAX_OPEN };
