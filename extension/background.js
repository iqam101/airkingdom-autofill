// Service worker: keeps a local connection to the Airkingdom desktop app, opens the
// form tabs it asks for and fills them one at a time. It never submits anything.

const APP_URL = 'ws://127.0.0.1:38917';
const SITES = {
  earrival: { url: 'https://indianvisaonline.gov.in/earrival/', name: 'e-Arrival Card' },
  airsuvidha: { url: 'https://airsuvidha.civilaviation.gov.in/', name: 'Air Suvidha' },
};
const VERSION = chrome.runtime.getManifest().version;

let ws = null;
let connected = false;
let queue = Promise.resolve();

// ---- state kept in session storage so it survives the worker being suspended ----
const store = {
  async get(key, fallback) { const r = await chrome.storage.session.get(key); return r[key] ?? fallback; },
  set(key, value) { return chrome.storage.session.set({ [key]: value }); },
};
const getJobs = () => store.get('jobs', {});       // tabId -> { job, state }
const setJobs = (j) => store.set('jobs', j);

// Messages for the app are kept while the connection is down (for example just after
// Chrome restarts this worker) and sent as soon as it is back, so no result is lost.
const pending = [];
function toApp(msg) {
  if (ws && ws.readyState === WebSocket.OPEN) { ws.send(JSON.stringify(msg)); return; }
  if (msg.type === 'ping') return;
  pending.push(msg);
  if (pending.length > 200) pending.shift();
  connect();
}

function setBadge() {
  chrome.action.setBadgeText({ text: connected ? '' : '!' });
  chrome.action.setBadgeBackgroundColor({ color: '#a4281f' });
  chrome.action.setTitle({ title: connected ? 'Airkingdom Autofill: connected to the desktop app' : 'Airkingdom Autofill: desktop app not running' });
}

function connect() {
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
  try { ws = new WebSocket(APP_URL); } catch { ws = null; return; }
  const sock = ws;
  sock.onopen = () => {
    connected = true;
    setBadge();
    sock.send(JSON.stringify({ type: 'hello', version: VERSION }));
    while (pending.length) sock.send(JSON.stringify(pending.shift()));
  };
  sock.onmessage = (ev) => {
    let msg;
    try { msg = JSON.parse(ev.data); } catch { return; }
    handleApp(msg);
  };
  sock.onclose = () => {
    if (ws === sock) { ws = null; connected = false; setBadge(); }
  };
  sock.onerror = () => { try { sock.close(); } catch { /* already closed */ } };
}

// An open socket with regular traffic keeps the worker alive; the alarm brings it back
// when the app was not running.
chrome.alarms.create('ak-reconnect', { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'ak-reconnect') connect(); });
setInterval(() => { if (connected) toApp({ type: 'ping' }); else connect(); }, 20000);
chrome.runtime.onStartup.addListener(connect);
chrome.runtime.onInstalled.addListener(connect);
connect();
setBadge();

async function handleApp(msg) {
  if (msg.type === 'welcome') {
    await store.set('app', { version: msg.appVersion });
  } else if (msg.type === 'passengers') {
    await store.set('passengers', msg.passengers || []);
  } else if (msg.type === 'reload') {
    // The desktop app has written a newer copy of the extension files to disk.
    chrome.runtime.reload();
  } else if (msg.type === 'run') {
    runJobs(msg.jobs || []);
  }
}

async function runJobs(list) {
  let firstTab = true;
  for (const job of list) {
    const site = SITES[job.site];
    if (!site) continue;
    const tab = await chrome.tabs.create({ url: site.url, active: firstTab });
    firstTab = false;
    const jobs = await getJobs();
    jobs[tab.id] = { job, state: 'opening' };
    await setJobs(jobs);
    toApp({ type: 'jobUpdate', jobId: job.jobId, status: 'opened' });
  }
}

function fillTab(tabId, job) {
  // One tab at a time, brought to the front so the page runs at full speed.
  queue = queue.then(async () => {
    try {
      const tab = await chrome.tabs.get(tabId);
      await chrome.tabs.update(tabId, { active: true });
      if (tab.windowId !== undefined) await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
      toApp({ type: 'jobUpdate', jobId: job.jobId, status: 'filling' });
      const res = await chrome.tabs.sendMessage(tabId, { type: 'fill', job });
      if (!res || !res.ok) toApp({ type: 'jobUpdate', jobId: job.jobId, status: 'error', error: (res && res.error) || 'The page did not answer' });
    } catch (e) {
      toApp({ type: 'jobUpdate', jobId: job.jobId, status: 'error', error: String(e && e.message ? e.message : e) });
    }
  });
  return queue;
}

chrome.runtime.onMessage.addListener((msg, sender, respond) => {
  (async () => {
    if (msg.type === 'pageReady' && sender.tab) {
      const jobs = await getJobs();
      const entry = jobs[sender.tab.id];
      if (entry && entry.state === 'opening' && entry.job.site === msg.site) {
        entry.state = 'filled';
        await setJobs(jobs);
        fillTab(sender.tab.id, entry.job);
      }
      respond({ ok: true });
    } else if (msg.type === 'wait') {
      setTimeout(() => respond({ waited: true }), Math.max(0, Math.min(Number(msg.ms) || 0, 30000)));
    } else if (msg.type === 'report') {
      toApp({ type: 'jobUpdate', jobId: msg.jobId, status: 'filled', summary: msg.summary });
      respond({ ok: true });
    } else if (msg.type === 'popupState') {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      const jobs = await getJobs();
      const site = tab && tab.url
        ? (tab.url.startsWith(SITES.earrival.url) ? 'earrival' : tab.url.startsWith(SITES.airsuvidha.url) ? 'airsuvidha' : null)
        : null;
      respond({
        connected,
        version: VERSION,
        app: await store.get('app', null),
        passengers: (await store.get('passengers', [])).map((p) => ({ id: p.id, fullName: p.fullName, passportNo: p.passportNo })),
        tab: tab ? { id: tab.id, site, assigned: jobs[tab.id] ? jobs[tab.id].job.passenger.id : null } : null,
      });
    } else if (msg.type === 'popupFill') {
      const passengers = await store.get('passengers', []);
      const passenger = passengers.find((p) => p.id === msg.passengerId);
      if (!passenger) { respond({ ok: false, error: 'Passenger not found. Open the desktop app so the list can sync.' }); return; }
      const job = { jobId: `${msg.site}:${passenger.id}`, site: msg.site, passenger };
      const jobs = await getJobs();
      jobs[msg.tabId] = { job, state: 'filled' };
      await setJobs(jobs);
      await fillTab(msg.tabId, job);
      respond({ ok: true });
    } else {
      respond({ ok: false });
    }
  })();
  return true;
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const jobs = await getJobs();
  if (jobs[tabId]) {
    toApp({ type: 'jobUpdate', jobId: jobs[tabId].job.jobId, status: 'closed' });
    delete jobs[tabId];
    await setJobs(jobs);
  }
});
