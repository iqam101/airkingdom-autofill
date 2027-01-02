const { app, BrowserWindow, ipcMain, dialog, shell, safeStorage, Menu, clipboard } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const fields = require('./lib/fields');
const { clean, tidy, validate, ageOn, parseMrz } = require('./lib/validate');
const { districtLists } = require('./lib/places');
const { COUNTRIES } = require('./lib/countries');
const { BOARDING_AIRPORTS, DEFAULT_BOARDING, boardingFits } = require('./lib/airports');
const { readWorkbook, writeTemplate } = require('./lib/excel');
const { Forms, MAX_OPEN } = require('./lib/forms');
const { saveFile, canWrite, NAME_BY } = require('./lib/saver');
const { groupPeople } = require('./renderer/groups');

// Lets a test run keep its data away from the real customer file.
if (process.env.AK_USER_DATA) app.setPath('userData', process.env.AK_USER_DATA);

// Day-first dates everywhere, to match the passports and the two forms.
app.commandLine.appendSwitch('lang', 'en-GB');

const SITE_NAMES = { earrival: 'e-Arrival Card', airsuvidha: 'Air Suvidha' };

let win = null;
// A preset is a named set of trip, stay and contact answers that can be applied to many passengers.
// Dates written as +N mean N days from today, so the test preset never goes out of date.
const testPreset = () => ({
  id: 'test',
  name: 'Test preset',
  values: {
    purpose: 'PILGRIMAGE', arrivalDate: '+2', arrivalTime: '04:30', departureDate: '+2',
    boardingCountry: 'Sri Lanka', boardingAirport: DEFAULT_BOARDING, arrivalAirport: 'MAA', airline: 'IndiGo', flightNo: '6E1172',
    addrLine1: 'Test Hotel', addrLine2: '2nd Street, Kolathur', addrState: 'Tamil Nadu', addrDistrict: 'Chennai', addrPin: '600110', stayType: 'Hotel',
    email: 'test@example.com', mobileCode: '94', mobile: '0770000000', emergencyCode: '91', emergency: '7700000000',
    homeAddress: '12 Test Road, Colombo, Sri Lanka',
    countriesVisited: 'No', ebolaCountries: 'No', exposure: 'No', symptoms: 'No',
  },
});
// Each imported sheet is a list (shown as a card). Every passenger belongs to one list.
const DEFAULT_EMAIL = 'airkingdom.lanka@gmail.com';
// Puts the built-in defaults in once. After that the Settings window decides, even when it is emptied.
function builtInDefaults(d) {
  const had = d.builtIn || 0;
  const out = { ...d };
  if (had < 1) { out.email = d.email || DEFAULT_EMAIL; out.boardingAirport = d.boardingAirport || DEFAULT_BOARDING; }
  if (had < 2) out.purpose = d.purpose || 'PILGRIMAGE';
  out.builtIn = Math.max(had, 2);
  return out;
}
let data = { passengers: [], batches: [], addresses: [], defaults: builtInDefaults({}), presets: [testPreset()], notices: {} };
let update = { status: app.isPackaged ? 'idle' : 'dev', version: '', percent: 0, message: '' };
let forms = null;

// ---------- storage (encrypted with the Windows account where available) ----------
const dataFile = () => path.join(app.getPath('userData'), 'customers.dat');

function load() {
  try {
    const buf = fs.readFileSync(dataFile());
    const text = buf.subarray(0, 4).toString() === 'ENC1' ? safeStorage.decryptString(buf.subarray(4)) : buf.toString('utf8');
    const parsed = JSON.parse(text);
    data = { passengers: parsed.passengers || [], batches: parsed.batches || [], addresses: parsed.addresses || [], defaults: builtInDefaults(parsed.defaults || {}), presets: parsed.presets || [testPreset()], notices: parsed.notices || {} };
  } catch { /* first run or unreadable file: start empty */ }
  // Phone numbers saved by earlier versions may still lack their country code.
  data.passengers.forEach(tidy);
  // Passengers saved by versions before lists existed go into one list of their own.
  const loose = data.passengers.filter((p) => !data.batches.some((b) => b.id === p.batchId));
  if (loose.length) {
    const b = { id: crypto.randomBytes(6).toString('hex'), name: 'Earlier passengers', file: '', createdAt: Date.now() };
    data.batches.push(b);
    for (const p of loose) p.batchId = b.id;
    save();
  }
}

let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const text = JSON.stringify(data);
    const out = safeStorage.isEncryptionAvailable() ? Buffer.concat([Buffer.from('ENC1'), safeStorage.encryptString(text)]) : Buffer.from(text, 'utf8');
    fs.mkdirSync(path.dirname(dataFile()), { recursive: true });
    fs.writeFileSync(dataFile() + '.tmp', out);
    fs.renameSync(dataFile() + '.tmp', dataFile());
  }, 150);
}

// ---------- old Chrome extension ----------
// Versions up to 1.0.4 copied a Chrome extension to this folder. The forms now open inside
// the app, so the folder is removed and the operator is told once that Chrome no longer needs it.
function removeOldExtension() {
  const root = path.join(app.getPath('home'), 'Airkingdom Autofill');
  const dir = path.join(root, 'extension');
  if (!fs.existsSync(path.join(dir, 'manifest.json'))) return;
  try {
    fs.rmSync(dir, { recursive: true, force: true });
    if (!fs.readdirSync(root).length) fs.rmdirSync(root);
  } catch { /* in use or locked: try again next start */ }
  data.notices.extensionGone = true;
  save();
}

// ---------- passengers ----------
function applyDefaults(p) {
  const used = [];
  const addr = data.addresses.find((a) => a.id === data.defaults.addressId);
  if (addr && fields.ADDRESS_KEYS.every((k) => k === 'stayType' || !p[k])) {
    for (const k of fields.ADDRESS_KEYS) if (!p[k] && addr[k]) p[k] = addr[k];
    used.push(`stay address "${addr.name}"`);
  }
  const d = data.defaults;
  let contact = false;
  if (!p.email && d.email) { p.email = d.email; contact = true; }
  if (!p.mobile && !(p._bad && p._bad.mobile) && d.mobile) { p.mobile = d.mobile; p.mobileCode = d.mobileCode || ''; contact = true; }
  if (!p.emergency && !(p._bad && p._bad.emergency) && d.emergency) { p.emergency = d.emergency; p.emergencyCode = d.emergencyCode || ''; contact = true; }
  if (contact) used.push('default contact details');
  if (!p.boardingAirport && d.boardingAirport && boardingFits(d.boardingAirport, p.boardingCountry)) { p.boardingAirport = d.boardingAirport; used.push('default boarding airport'); }
  if (!p.purpose && d.purpose && !(p._bad && p._bad.purpose)) { p.purpose = d.purpose; used.push('default purpose'); }
  p.defaultsUsed = used;
  return p;
}

function forForm(p) {
  const out = { id: p.id };
  for (const f of fields.FIELDS) out[f.key] = p[f.key] || '';
  tidy(out);
  out.age = ageOn(p.dob, p.arrivalDate);
  out.stayFrom = p.stayFrom || p.arrivalDate || '';
  out.arrivalAirport = p.arrivalAirport ? `(${p.arrivalAirport})` : '';
  return out;
}

// Unless strict checking is switched on in the settings, problems in the data are shown
// for review but never stop a form from being opened and filled.
function issuesFor(p) {
  const issues = validate(p, data.passengers.filter((x) => x.batchId === p.batchId));
  return data.defaults.strict ? issues : issues.map((i) => ({ ...i, level: 'warning' }));
}

function presetsView() {
  const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  return data.presets.map((pr) => {
    const values = {};
    for (const [k, v] of Object.entries(pr.values)) values[k] = /^\+\d+$/.test(v) ? day(+v) : v;
    return { id: pr.id, name: pr.name, values };
  });
}

function batchesView(passengers) {
  return [...data.batches].sort((a, b) => b.createdAt - a.createdAt).map((b) => {
    const list = passengers.filter((p) => p.batchId === b.id);
    const filled = (site) => list.filter((p) => p.status && p.status[site] && p.status[site].state === 'filled').length;
    return {
      ...b,
      count: list.length,
      done: list.filter((p) => p.done).length,
      errors: list.filter((p) => p.issues.some((i) => i.level === 'error')).length,
      review: list.filter((p) => p.issues.length).length,
      earrival: filled('earrival'),
      airsuvidha: filled('airsuvidha'),
    };
  });
}

function view() {
  const passengers = data.passengers.map((p) => ({ ...p, issues: issuesFor(p) }));
  return {
    passengers,
    batches: batchesView(passengers),
    addresses: data.addresses,
    presets: presetsView(),
    defaults: data.defaults,
    defaultFolder: defaultFolder(),
    forms: { open: forms ? forms.count : 0 },
    notices: data.notices,
    update,
    appVersion: app.getVersion(),
  };
}

function push() {
  if (win && !win.isDestroyed()) win.webContents.send('state', view());
}

function changed() {
  save();
  push();
}

const newId = () => crypto.randomBytes(6).toString('hex');

// ---------- form tabs ----------
// People on one form, the main passenger included. Air Suvidha takes no more than 5 (a main
// passenger and 4 members, checked December 2026). The e-Arrival Card would take 6, but the
// office works in fives.
const GROUP_MAX = { earrival: 5, airsuvidha: 5 };
// Forms are filled up in list order, whether or not people are one family (renderer/groups.js).
// Only what the form asks once for everybody keeps people apart: the arrival date on the
// e-Arrival Card, and the arrival date and flight on Air Suvidha.
const GROUP_KEYS = { earrival: ['arrivalDate'], airsuvidha: ['arrivalDate', 'flightNo'] };
const CONTACT_PAIRS = [['email'], ['mobile', 'mobileCode'], ['emergency', 'emergencyCode'],
  ['arrivalDate'], ['flightNo', 'airline'], ['airline'], ['arrivalAirport'], ['arrivalTime'], ['departureDate']];
// One form carries one set of contact and flight details. When the main passenger has none,
// the first person on the same form who has them lends theirs.
function withGroupContact(main, rest) {
  for (const [key, ...more] of CONTACT_PAIRS) {
    if (main[key]) continue;
    const from = rest.find((m) => m[key]);
    if (from) for (const k of [key, ...more]) main[k] = from[k];
  }
  return main;
}
const groupsOf = (people, site) => groupPeople(people, GROUP_KEYS[site], GROUP_MAX[site]);
const jobIds = (jobId) => String(jobId || '').split(':')[1].split('+');

function onFormJob(msg) {
  const site = String(msg.jobId || '').split(':')[0];
  if (!SITE_NAMES[site]) return;
  for (const id of jobIds(msg.jobId)) {
    const p = data.passengers.find((x) => x.id === id);
    if (p) setJobStatus(p, site, msg);
  }
  save();
  push();
}

function setJobStatus(p, site, msg) {
  p.status = p.status || {};
  const prev = p.status[site] || {};
  if (msg.status === 'closed') {
    if (prev.state === 'opened' || prev.state === 'filling') p.status[site] = { state: 'closed', at: Date.now() };
    else p.status[site] = { ...prev, tabClosed: true };
  } else {
    p.status[site] = { state: msg.status, summary: msg.summary || prev.summary || null, error: msg.error || '', at: Date.now() };
  }
}

// ---------- saved files ----------
const defaultFolder = () => path.join(app.getPath('downloads'), 'Airkingdom Forms');
const saveFolder = () => data.defaults.saveFolder || defaultFolder();

// Remembers on each passenger where their file is, so the list can show it.
function onSaved({ site, file, owners }) {
  if (!SITE_NAMES[site]) return;
  for (const p of data.passengers) if (owners.includes(p.id)) p.saved = { ...p.saved, [site]: file };
  changed();
}
ipcMain.handle('showSaved', async (_e, id, site) => {
  const p = data.passengers.find((x) => x.id === id);
  const file = p && p.saved && p.saved[site];
  if (!file) return { error: 'No saved file is known for this passenger.' };
  if (fs.existsSync(file)) { shell.showItemInFolder(file); return {}; }
  const folder = path.dirname(file);
  if (!fs.existsSync(folder)) return { error: `The folder ${folder} cannot be reached.` };
  await shell.openPath(folder);
  return { error: `${path.basename(file)} is no longer there. It was moved, renamed or deleted.` };
});

// ---------- updates ----------
function setUpdate(patch) { update = { ...update, ...patch }; push(); }

function setupUpdater() {
  if (!app.isPackaged) return null;
  const { autoUpdater } = require('electron-updater');
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('checking-for-update', () => setUpdate({ status: 'checking', message: '' }));
  autoUpdater.on('update-available', (info) => setUpdate({ status: 'downloading', version: info.version, percent: 0 }));
  autoUpdater.on('update-not-available', () => setUpdate({ status: 'current', checkedAt: Date.now() }));
  autoUpdater.on('download-progress', (pr) => setUpdate({ status: 'downloading', percent: Math.round(pr.percent) }));
  autoUpdater.on('update-downloaded', (info) => setUpdate({ status: 'ready', version: info.version }));
  autoUpdater.on('error', (e) => setUpdate({ status: 'error', message: /GITHUB_OWNER|404|ENOTFOUND|net::/i.test(String(e)) ? 'Could not reach the update server.' : String(e.message || e).split('\n')[0] }));
  const check = () => autoUpdater.checkForUpdates().catch(() => {});
  check();
  setInterval(check, 4 * 60 * 60 * 1000);
  return { check, install: () => autoUpdater.quitAndInstall(true, true) };
}
let updater = null;

// ---------- IPC ----------
// Adds the rows to one list. Inside that list a passport number appears once: a repeated
// passport replaces the earlier row. Other lists are not touched.
const hasPassport = (no) => /^(?=.*\d)[A-Z0-9]{4,15}$/.test(no || '');
function importRows(result, batchId) {
  const added = [];
  let replaced = 0;
  const skipped = [];
  const TITLES = { MR: 'Male', MSTR: 'Male', MASTER: 'Male', MRS: 'Female', MS: 'Female', MISS: 'Female' };
  for (const { rowNumber, rec } of result.rows) {
    const surname = rec._ppSurname || rec._surname;
    const given = rec._ppOtherName || [rec._otherName, rec._middleName].filter(Boolean).join(' ');
    if (!rec.fullName && (surname || given)) {
      const parts = data.defaults.nameOrder === 'givenFirst' ? [given, surname] : [surname, given];
      rec.fullName = parts.filter(Boolean).join(' ');
    }
    if (!rec.gender && rec._title) rec.gender = TITLES[String(rec._title).toUpperCase().replace(/[^A-Z]/g, '')] || '';
    const p = applyDefaults(clean(rec));
    // Only customers with a passport are added. This also leaves out totals, notes and
    // headings below the list. What was left out is shown, in case it was a customer.
    if (!hasPassport(p.passportNo)) {
      const text = p.fullName || p.passportNo || Object.values(rec).map((v) => (v instanceof Date ? '' : String(v).trim())).find(Boolean) || '';
      if (/[a-z]/i.test(text)) skipped.push({ row: rowNumber, text: text.slice(0, 60) });
      continue;
    }
    p.sourceRow = rowNumber;
    p.batchId = batchId;
    const old = p.passportNo ? data.passengers.findIndex((x) => x.batchId === batchId && x.passportNo === p.passportNo) : -1;
    if (old >= 0) { p.id = data.passengers[old].id; data.passengers[old] = p; replaced += 1; }
    else { p.id = newId(); data.passengers.push(p); }
    added.push(p.id);
  }
  return { count: added.length, replaced, ids: added, skipped };
}

ipcMain.handle('meta', () => ({
  fields: fields.FIELDS, airports: fields.AIRPORTS, addressKeys: fields.ADDRESS_KEYS, contactKeys: fields.CONTACT_DEFAULT_KEYS, siteNames: SITE_NAMES, maxTabs: MAX_OPEN,
  districts: districtLists(fields.STATES), groupMax: GROUP_MAX, groupKeys: GROUP_KEYS, countries: COUNTRIES, boardingAirports: BOARDING_AIRPORTS,
}));
ipcMain.handle('state', () => view());

ipcMain.handle('import', async (_e, filePath) => {
  let file = filePath;
  if (!file) {
    const r = await dialog.showOpenDialog(win, { title: 'Choose the customer sheet', filters: [{ name: 'Excel or CSV', extensions: ['xlsx', 'xlsm', 'csv'] }], properties: ['openFile'] });
    if (r.canceled) return null;
    [file] = r.filePaths;
  }
  if (!/\.(xlsx|xlsm|csv)$/i.test(file)) return { error: 'Drop an Excel file (.xlsx) or a CSV file. Old .xls files need to be saved as .xlsx first.' };
  try {
    const result = await readWorkbook(file);
    const batch = { id: newId(), name: path.basename(file).replace(/\.(xlsx|xlsm|csv)$/i, ''), file: path.basename(file), createdAt: Date.now() };
    data.batches.push(batch);
    const res = importRows(result, batch.id);
    if (!res.count) {
      data.batches = data.batches.filter((b) => b !== batch);
      return { error: result.missing.includes('Passport Number')
        ? 'Nothing was imported. The sheet has no Passport Number column, and only customers with a passport number are added.'
        : 'Nothing was imported. No row in the sheet has a passport number.' };
    }
    changed();
    return { ...res, batchId: batch.id, file: path.basename(file), sheet: result.sheet, unknown: result.unknown, missing: result.missing };
  } catch (e) {
    return { error: /zip|central directory|corrupt/i.test(String(e.message)) ? 'This file could not be read as an Excel workbook. If it is open in Excel, save and close it first.' : e.message };
  }
});

ipcMain.handle('template', async () => {
  const r = await dialog.showSaveDialog(win, { title: 'Save the customer sheet template', defaultPath: path.join(app.getPath('documents'), 'Airkingdom customer sheet.xlsx'), filters: [{ name: 'Excel', extensions: ['xlsx'] }] });
  if (r.canceled) return null;
  try { await writeTemplate(r.filePath); } catch (e) { return { error: e.code === 'EBUSY' ? 'That file is open in Excel. Close it and try again.' : e.message }; }
  shell.showItemInFolder(r.filePath);
  return { file: r.filePath };
});

ipcMain.handle('savePassenger', (_e, raw) => {
  const p = clean(raw);
  const i = data.passengers.findIndex((x) => x.id === raw.id);
  if (i >= 0) {
    const old = data.passengers[i];
    const same = fields.FIELDS.every((f) => old[f.key] === p[f.key]);
    data.passengers[i] = { ...p, id: old.id, batchId: old.batchId, sourceRow: old.sourceRow, done: old.done, status: same ? old.status : {}, saved: old.saved, defaultsUsed: [] };
  } else {
    if (!data.batches.some((b) => b.id === raw.batchId)) return { error: 'Open a list first, then add the passenger to it.' };
    data.passengers.push({ ...applyDefaults(p), id: newId(), batchId: raw.batchId });
  }
  changed();
  return true;
});

// ---------- lists ----------
ipcMain.handle('newBatch', (_e, name) => {
  const d = new Date();
  const b = { id: newId(), name: String(name || '').trim().slice(0, 80) || `List of ${d.toLocaleDateString('en-GB')}`, file: '', createdAt: Date.now() };
  data.batches.push(b);
  changed();
  return b.id;
});
ipcMain.handle('renameBatch', (_e, id, name) => {
  const b = data.batches.find((x) => x.id === id);
  const n = String(name || '').trim().slice(0, 80);
  if (!b || !n) return false;
  b.name = n;
  changed();
  return true;
});
// Removes the list and every passenger in it. The Excel file itself is not touched.
ipcMain.handle('deleteBatch', (_e, id) => {
  data.batches = data.batches.filter((b) => b.id !== id);
  data.passengers = data.passengers.filter((p) => p.batchId !== id);
  changed();
  return true;
});
// Clears every list and passenger. Settings, saved addresses and presets are kept.
ipcMain.handle('clearAll', () => {
  data.batches = [];
  data.passengers = [];
  changed();
  return true;
});

ipcMain.handle('remove', (_e, ids) => { data.passengers = data.passengers.filter((p) => !ids.includes(p.id)); changed(); return true; });
ipcMain.handle('setDone', (_e, ids, done) => { for (const p of data.passengers) if (ids.includes(p.id)) p.done = !!done; changed(); return true; });

// Sets the same trip, stay and contact details on many passengers at once.
// Only the fields that were filled in are applied; passport details are never touched.
ipcMain.handle('applyFields', (_e, ids, values) => {
  const c = clean(values);
  const keys = fields.FIELDS.filter((f) => f.group !== 'Passport' && (c[f.key] || c._bad[f.key])).map((f) => f.key);
  if (!keys.length) return 0;
  let n = 0;
  for (const p of data.passengers) {
    if (!ids.includes(p.id)) continue;
    p._bad = p._bad || {};
    for (const k of keys) {
      p[k] = c[k];
      if (c._bad[k]) p._bad[k] = c._bad[k]; else delete p._bad[k];
    }
    tidy(p);
    p.status = {};
    p.defaultsUsed = [];
    n += 1;
  }
  changed();
  return n;
});

// Passport details that differ for every passenger, so they are never applied to all.
const PERSONAL = ['fullName', 'passportNo', 'gender', 'dob'];
// Fills in only what is empty. A value that came from the sheet is never replaced.
// `each` holds the passport details typed for one passenger at a time: { id: { dob, ... } }.
ipcMain.handle('fillMissing', (_e, ids, values, each = {}) => {
  const c = clean(values);
  const own = {};
  for (const [id, v] of Object.entries(each)) own[id] = clean(v);
  const keys = fields.FIELDS.filter((f) => (f.group !== 'Passport' || f.key === 'nationality') && c[f.key] && !c._bad[f.key]).map((f) => f.key);
  let passengers = 0;
  let filled = 0;
  for (const p of data.passengers) {
    if (!ids.includes(p.id)) continue;
    let n = 0;
    // A country code typed with a number belongs to that number, not to one already there.
    const taken = [['mobile', 'mobileCode'], ['emergency', 'emergencyCode']].filter(([num]) => p[num] && c[num]).map(([, code]) => code);
    for (const k of keys) {
      if (String(p[k] || '').trim() || taken.includes(k)) continue;
      p[k] = c[k];
      if (p._bad) delete p._bad[k];
      n += 1;
    }
    for (const k of own[p.id] ? PERSONAL : []) {
      if (String(p[k] || '').trim() || !own[p.id][k]) continue;
      p[k] = own[p.id][k];
      if (p._bad) delete p._bad[k];
      n += 1;
    }
    if (n) { passengers += 1; filled += n; p.status = {}; tidy(p); }
  }
  const bad = fields.FIELDS.filter((f) => c._bad[f.key]).map((f) => f.label);
  if (filled) changed();
  return { passengers, fields: filled, bad, state: view() };
});

ipcMain.handle('saveSettings', (_e, s) => {
  const cleanAddr = (a) => {
    const c = clean(a);
    const out = { id: a.id || newId(), name: String(a.name || '').trim() || c.addrLine1 || 'Address' };
    for (const k of fields.ADDRESS_KEYS) out[k] = c[k];
    return out;
  };
  data.addresses = (s.addresses || []).map(cleanAddr);
  const c = clean(s.defaults || {});
  data.defaults = { addressId: data.addresses.some((a) => a.id === s.defaults.addressId) ? s.defaults.addressId : '' };
  for (const k of [...fields.CONTACT_DEFAULT_KEYS, 'boardingAirport', 'purpose']) data.defaults[k] = c[k];
  data.defaults.builtIn = 2;
  data.defaults.nameOrder = s.defaults.nameOrder === 'givenFirst' ? 'givenFirst' : 'surnameFirst';
  data.defaults.strict = !!s.defaults.strict;
  data.defaults.saveFolder = path.isAbsolute(String(s.defaults.saveFolder || '')) ? path.normalize(s.defaults.saveFolder) : '';
  data.defaults.nameFilesBy = NAME_BY.includes(s.defaults.nameFilesBy) ? s.defaults.nameFilesBy : 'both';
  changed();
  return true;
});

ipcMain.handle('chooseFolder', async (_e, from) => {
  const r = await dialog.showOpenDialog(win, { title: 'Choose where the finished forms are saved', defaultPath: from || saveFolder(), properties: ['openDirectory', 'createDirectory'] });
  if (r.canceled || !r.filePaths.length) return {};
  if (!canWrite(r.filePaths[0])) return { error: 'Windows does not let the app save in that folder. Choose another one.' };
  return { folder: r.filePaths[0] };
});
ipcMain.handle('openFolder', async (_e, shown) => {
  const wanted = path.isAbsolute(String(shown || '')) ? shown : saveFolder();
  const folder = [wanted, defaultFolder()].find(canWrite);
  if (!folder || await shell.openPath(folder)) return { error: 'The folder could not be opened.' };
  return folder === wanted ? {} : { error: `${wanted} cannot be reached, so ${folder} was opened. Choose another folder in Settings.` };
});

ipcMain.handle('savePreset', (_e, name, values) => {
  const c = clean(values);
  const kept = {};
  for (const f of fields.FIELDS) if (f.group !== 'Passport' && c[f.key]) kept[f.key] = c[f.key];
  const title = String(name || '').trim().slice(0, 60);
  if (!title) return { error: 'Give the preset a name.' };
  if (!Object.keys(kept).length) return { error: 'Fill in at least one detail before saving a preset.' };
  const old = data.presets.find((p) => p.name.toLowerCase() === title.toLowerCase());
  if (old) old.values = kept; else data.presets.push({ id: newId(), name: title, values: kept });
  save();
  push();
  return { replaced: !!old, name: title };
});
ipcMain.handle('deletePreset', (_e, id) => { data.presets = data.presets.filter((p) => p.id !== id); save(); push(); return true; });

ipcMain.handle('run', (_e, { ids, sites, together }) => {
  const jobs = [];
  const blocked = [];
  // In the order of the list, not the order they were ticked.
  const people = data.passengers.filter((p) => ids.includes(p.id));
  for (const site of sites) {
    if (!SITE_NAMES[site]) continue;
    const ready = people.filter((p) => {
      const stop = issuesFor(p).some((i) => i.level === 'error' && (i.site === 'both' || i.site === site));
      if (stop) blocked.push(`${p.fullName || p.passportNo || 'Unnamed'} (${SITE_NAMES[site]})`);
      return !stop;
    });
    for (const g of together ? groupsOf(ready, site) : ready.map((p) => [p])) {
      const [main, ...rest] = g.map(forForm);
      jobs.push({ jobId: `${site}:${g.map((p) => p.id).join('+')}`, site, passenger: { ...withGroupContact(main, rest), members: rest } });
    }
  }
  if (!jobs.length) return { error: blocked.length ? 'Every selected passenger has errors to fix first. Open a row to see them.' : 'Nothing selected.' };
  if (jobs.length > MAX_OPEN) return { error: `That would open ${jobs.length} forms. Select fewer passengers so it stays at ${MAX_OPEN} forms or less at a time.` };
  const each = (fn) => { for (const j of jobs) for (const id of jobIds(j.jobId)) { const p = data.passengers.find((x) => x.id === id); if (p) fn(p, j.site); } };
  each((p, site) => { p.status = p.status || {}; p.status[site] = { state: 'queued', at: Date.now() }; });
  const r = forms.open(jobs);
  if (r.error) {
    each((p, site) => { if (p.status[site] && p.status[site].state === 'queued') delete p.status[site]; });
    push();
    return { error: r.error };
  }
  save();
  push();
  return { opened: jobs.length, people: new Set(jobs.flatMap((j) => jobIds(j.jobId))).size, blocked };
});
ipcMain.handle('showForms', () => forms.show());
ipcMain.handle('dismissNotice', (_e, key) => { data.notices[key] = false; save(); push(); return true; });

ipcMain.handle('mrz', (_e, text) => parseMrz(text));
ipcMain.handle('copy', (_e, text) => { clipboard.writeText(String(text)); return true; });
ipcMain.handle('checkUpdate', () => {
  if (!updater) { setUpdate({ status: 'dev', message: 'Updates work in the installed app, not in the development copy.' }); return false; }
  updater.check();
  return true;
});
ipcMain.handle('installUpdate', () => { if (updater && update.status === 'ready') updater.install(); return true; });

// ---------- window ----------
function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 800, minWidth: 980, minHeight: 620,
    backgroundColor: '#f3f5f8', show: false, title: 'Airkingdom Autofill',
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false },
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  // Closing the main window closes the app, so open forms are confirmed first.
  win.on('close', (e) => {
    if (forms.count && !forms.confirmClose(win)) { e.preventDefault(); return; }
    forms.closeAll();
  });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    load();
    removeOldExtension();
    forms = new Forms({
      pagePreload: path.join(__dirname, 'forms.bundle.js'),
      barPreload: path.join(__dirname, 'forms', 'bar-preload.js'),
      barHtml: path.join(__dirname, 'forms', 'bar.html'),
      icon: path.join(__dirname, 'build', 'icon.png'),
      saveFile: (f) => saveFile({ ...f, others: data.passengers, by: data.defaults.nameFilesBy, folders: [saveFolder(), defaultFolder()] }),
      showFile: (file) => shell.showItemInFolder(file),
    });
    forms.on('job', onFormJob);
    forms.on('saved', onSaved);
    forms.on('change', push);
    createWindow();
    updater = setupUpdater();
  });
  app.on('window-all-closed', () => app.quit());
}
