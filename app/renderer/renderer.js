const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const showDate = (iso) => (iso ? iso.split('-').reverse().join('/') : '');
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

let meta = null;
let S = null;
const selected = new Set();
let editing = null;      // passenger being edited (copy), or null
let askedUpdate = false;
let lastUpdateStatus = '';

// ---------- small helpers ----------
let toastTimer = null;
function toast(text, bad) {
  const t = $('toast');
  t.textContent = text;
  t.className = bad ? 'toast bad' : 'toast';
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, bad ? 7000 : 3500);
}

function openDialog(title, bodyHtml, footHtml) {
  $('dialogTitle').textContent = title;
  $('dialogBody').innerHTML = bodyHtml;
  $('dialogFoot').innerHTML = footHtml || '';
  if (!$('dialog').open) $('dialog').showModal();
}
$('dialogClose').addEventListener('click', () => $('dialog').close());

let current = null;      // id of the list on screen, or null for the cards home
const inCurrent = () => S.passengers.filter((p) => p.batchId === current);
const visible = () => {
  const q = $('search').value.trim().toUpperCase();
  const hide = $('hideDone').checked;
  return inCurrent().filter((p) => (!hide || !p.done) && (!q || `${p.fullName} ${p.passportNo}`.toUpperCase().includes(q)));
};
const when = (t) => { const d = new Date(t); return `${d.toLocaleDateString('en-GB')} ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`; };

// ---------- table ----------
function dataCheck(p) {
  const errors = p.issues.filter((i) => i.level === 'error').length;
  const warnings = p.issues.length - errors;
  const tag = errors ? `<span class="tag bad">${plural(errors, 'error')}</span>`
    : warnings ? `<span class="tag warn">${warnings} to review</span>` : '<span class="tag ok">Ready</span>';
  const sub = (p.defaultsUsed || []).length ? `<span class="sub">Used ${esc(p.defaultsUsed.join(' and '))}</span>` : '';
  return tag + sub;
}

function siteStatus(p, site) {
  const blocked = p.issues.some((i) => i.level === 'error' && (i.site === 'both' || i.site === site));
  const st = (p.status || {})[site];
  if (!st) return blocked ? '<span class="tag">Fix errors first</span>' : '<span class="tag">Not opened</span>';
  if (st.state === 'queued' || st.state === 'opened') return '<span class="tag busy">Opening tab</span>';
  if (st.state === 'filling') return '<span class="tag busy">Filling</span>';
  if (st.state === 'closed') return '<span class="tag">Tab closed before filling</span>';
  if (st.state === 'error') return `<span class="tag bad">Could not fill</span><span class="sub">${esc(st.error)}</span>`;
  const s = st.summary;
  if (!s) return '<span class="tag">Opened</span>';
  let html = s.problems ? `<span class="tag bad">${s.problems} need attention</span>` : `<span class="tag ok">${s.ok} fields checked</span>`;
  html += `<span class="sub">${s.problems ? `${s.ok} checked, ` : ''}${s.manual} by hand${st.tabClosed ? ', tab closed' : ''} <button class="link" data-details="${site}">Details</button></span>`;
  return html;
}

// Where the finished PDF was saved. Clicking it opens that folder with the file selected.
function savedFile(p, site) {
  const file = (p.saved || {})[site];
  if (!file) return '';
  const folder = file.replace(/[\\/][^\\/]*$/, '');
  return `<span class="sub saved"><button class="link" data-saved="${site}" title="${esc(`${file}\nClick to open the folder`)}">PDF saved in ${esc(folder.split(/[\\/]/).filter(Boolean).pop() || folder)}</button></span>`;
}

// ---------- cards home ----------
function renderCards() {
  const q = $('search').value.trim().toUpperCase();
  const match = (b) => !q || `${b.name} ${b.file}`.toUpperCase().includes(q)
    || S.passengers.some((p) => p.batchId === b.id && `${p.fullName} ${p.passportNo}`.toUpperCase().includes(q));
  const list = S.batches.filter(match);
  const stat = (n, of, label) => `<span class="tag ${of && n === of ? 'ok' : ''}">${label} ${n}/${of}</span>`;
  $('cards').innerHTML = list.length ? list.map((b) => `
    <div class="card" role="button" tabindex="0" data-batch="${esc(b.id)}" title="Open this list">
      <div class="card-top">
        <span class="card-icon">${b.file ? 'XLS' : 'LIST'}</span>
        <div class="card-name"><b title="${esc(b.name)}">${esc(b.name)}</b><span>${b.file ? esc(b.file) : 'Added by hand'}</span></div>
      </div>
      <div class="card-stats">
        <span class="tag busy">${plural(b.count, 'passenger')}</span>
        ${b.errors ? `<span class="tag bad">${b.errors} with errors</span>` : b.review ? `<span class="tag warn">${b.review} to review</span>` : b.count ? '<span class="tag ok">Data ready</span>' : ''}
        ${b.count ? stat(b.earrival, b.count, 'e-Arrival') + stat(b.airsuvidha, b.count, 'Air Suvidha') + stat(b.done, b.count, 'Done') : ''}
      </div>
      <div class="card-foot"><span>Added ${esc(when(b.createdAt))}</span><div class="card-menu"><button data-rename="${esc(b.id)}">Rename</button><button class="danger" data-delete="${esc(b.id)}">Delete</button></div></div>
    </div>`).join('') : `<p class="muted">No list matches "${esc($('search').value.trim())}".</p>`;
}

function openList(id) {
  current = id;
  selected.clear();
  $('search').value = '';
  closeNeeds();
  render();
}
function goHome() {
  current = null;
  selected.clear();
  $('search').value = '';
  closeNeeds();
  render();
}

function renderTable() {
  if (current && !S.batches.some((b) => b.id === current)) current = null;
  const any = S.batches.length > 0;
  $('empty').hidden = any;
  $('dropstrip').hidden = !any;
  $('cardsWrap').hidden = !any || !!current;
  $('listHead').hidden = !current;
  $('tableWrap').hidden = !current;
  $('footBar').hidden = !current;
  $('addBtn').hidden = !current;
  $('newListBtn').hidden = !!current;
  $('search').placeholder = current ? 'Search name or passport' : 'Search lists, names or passports';
  if (!current) { renderCards(); return; }
  const b = S.batches.find((x) => x.id === current);
  $('listName').textContent = b.name;
  $('listMeta').textContent = `${b.file ? `From ${b.file}` : 'Added by hand'}, added ${when(b.createdAt)}, ${plural(b.count, 'passenger')}`;
  const list = visible();
  $('rows').innerHTML = !b.count
    ? '<tr class="none"><td colspan="10" class="muted">No passengers in this list yet. Use Add passenger, or drop a sheet to start a new list.</td></tr>'
    : list.map((p) => `
    <tr data-id="${p.id}" class="${selected.has(p.id) ? 'sel' : ''} ${p.done ? 'done' : ''}">
      <td class="c-check"><input type="checkbox" data-select ${selected.has(p.id) ? 'checked' : ''} aria-label="Select"></td>
      <td class="name">${esc(p.fullName) || '<span class="muted">No name</span>'}<span class="sub">${esc([p.nationality, p.group ? `Group ${p.group}` : ''].filter(Boolean).join(', '))}</span></td>
      <td>${esc(p.passportNo)}</td>
      <td>${esc(showDate(p.arrivalDate))}<span class="sub">${esc(p.arrivalTime)}${p.arrivalAirport ? ` at ${esc(p.arrivalAirport)}` : ''}</span></td>
      <td>${esc(p.flightNo)}<span class="sub">${esc(p.airline)}</span></td>
      <td>${esc(p.addrLine1)}<span class="sub">${esc([p.addrDistrict, p.addrState].filter(Boolean).join(', '))}</span></td>
      <td>${dataCheck(p)}</td>
      <td>${siteStatus(p, 'earrival')}${savedFile(p, 'earrival')}</td>
      <td>${siteStatus(p, 'airsuvidha')}${savedFile(p, 'airsuvidha')}</td>
      <td class="c-done"><input type="checkbox" data-done ${p.done ? 'checked' : ''} aria-label="Done" title="Mark as submitted"></td>
    </tr>`).join('');
  const ids = list.map((p) => p.id);
  $('selectAll').checked = ids.length > 0 && ids.every((id) => selected.has(id));
  renderBar();
}

// Counts the forms with the same grouping the app uses when it opens them (groups.js).
function formsFor(ids, site) {
  const people = S.passengers.filter((p) => ids.includes(p.id));
  if (!$('together').checked) return people.length;
  return groupPeople(people, meta.groupKeys[site], meta.groupMax[site]).length;
}

function renderBar() {
  for (const id of [...selected]) if (!S.passengers.some((p) => p.id === id)) selected.delete(id);
  const n = selected.size;
  const sites = ['earrival', 'airsuvidha'].filter((s) => $(s === 'earrival' ? 'siteEarrival' : 'siteAirsuvidha').checked);
  const counts = sites.map((s) => (n ? formsFor([...selected], s) : 0));
  const tabs = counts.reduce((a, b) => a + b, 0);
  const grouped = counts.some((c) => c < n)
    ? `, ${sites.map((s, i) => `${plural(counts[i], 'form')} on ${meta.siteNames[s]}`).join(', ')}` : '';
  const alone = n > 1 && !$('together').checked ? '. Grouping is off, so each person gets a separate form' : '';
  $('selCount').textContent = n ? `${plural(n, 'passenger')} selected${grouped}${alone}` : 'No passengers selected';
  $('deleteBtn').disabled = !n;
  $('runBtn').disabled = !n || !sites.length;
  $('runBtn').textContent = tabs ? `Open and fill ${plural(tabs, 'tab')}` : 'Open and fill';
  $('tripBtn').disabled = !n;
  $('needsBtn').disabled = !n;
}

function renderTop() {
  const open = S.forms.open;
  $('formsBtn').hidden = !open;
  $('formsBtn').textContent = `Show forms (${open} open)`;
  $('version').textContent = `v${S.appVersion}`;

  const u = S.update;
  const b = $('updateBtn');
  b.disabled = u.status === 'checking' || u.status === 'downloading';
  b.textContent = u.status === 'checking' ? 'Checking for updates'
    : u.status === 'downloading' ? `Downloading update ${u.percent || 0}%`
    : u.status === 'ready' ? `Restart to install v${u.version}` : 'Check for updates';
  if (u.status !== lastUpdateStatus) {
    if (askedUpdate && u.status === 'current') { toast('You have the latest version.'); askedUpdate = false; }
    if (askedUpdate && (u.status === 'error' || u.status === 'dev')) { toast(u.message || 'Could not check for updates.', true); askedUpdate = false; }
    lastUpdateStatus = u.status;
  }

  const n = $('notice');
  let html = '';
  let info = false;
  if (u.status === 'ready') { html = `Version ${esc(u.version)} has been downloaded. <button data-act="install">Restart and install</button>`; info = true; }
  else if (S.notices.extensionGone) {
    html = 'Forms now open inside this app, so the Chrome extension is no longer needed. You can remove Airkingdom Autofill from Chrome (chrome://extensions). <button data-act="dismissExt">OK</button>';
    info = true;
  }
  n.hidden = !html;
  n.className = info ? 'notice info' : 'notice';
  n.innerHTML = html;
}

// The folder the finished forms are saved in, always in reach on the toolbar.
function renderFolder() {
  const folder = S.defaults.saveFolder || S.defaultFolder;
  $('folderName').textContent = folder.split(/[\\/]/).filter(Boolean).pop() || folder;
  $('folderBtn').title = `Finished forms are saved in ${folder}\nClick to open it. Change it in Settings.`;
}
async function openSaved(folder) {
  const r = await window.api.openFolder(folder);
  if (r.error) toast(r.error, true);
}

function render() { renderTop(); renderFolder(); renderTable(); }

// ---------- table events ----------
$('rows').addEventListener('click', async (ev) => {
  const tr = ev.target.closest('tr[data-id]');
  if (!tr) return;
  const id = tr.dataset.id;
  const p = S.passengers.find((x) => x.id === id);
  if (ev.target.matches('[data-select]')) {
    if (ev.target.checked) selected.add(id); else selected.delete(id);
    tr.classList.toggle('sel', ev.target.checked);
    $('selectAll').checked = visible().every((x) => selected.has(x.id));
    renderBar();
  } else if (ev.target.matches('[data-done]')) {
    await window.api.setDone([id], ev.target.checked);
  } else if (ev.target.matches('[data-details]')) {
    showDetails(p, ev.target.dataset.details);
  } else if (ev.target.matches('[data-saved]')) {
    const r = await window.api.showSaved(id, ev.target.dataset.saved);
    if (r.error) toast(r.error, true);
  } else if (!ev.target.closest('td.c-check, td.c-done')) {
    openDrawer(p);
  }
});
$('selectAll').addEventListener('change', (ev) => {
  for (const p of visible()) { if (ev.target.checked) selected.add(p.id); else selected.delete(p.id); }
  renderTable();
});
$('search').addEventListener('input', renderTable);
$('cards').addEventListener('click', (ev) => {
  const r = ev.target.closest('[data-rename]');
  if (r) { renameList(r.dataset.rename); return; }
  const d = ev.target.closest('[data-delete]');
  if (d) { deleteList(d.dataset.delete); return; }
  const card = ev.target.closest('[data-batch]');
  if (card) openList(card.dataset.batch);
});
$('cards').addEventListener('keydown', (ev) => {
  const card = ev.target.closest('[data-batch]');
  if (card && ev.target === card && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); openList(card.dataset.batch); }
});
$('backBtn').addEventListener('click', goHome);
$('renameBtn').addEventListener('click', () => renameList(current));
$('deleteListBtn').addEventListener('click', () => deleteList(current));
$('newListBtn').addEventListener('click', async () => {
  const id = await window.api.newBatch('');
  S = await window.api.state();
  openList(id);
  renameList(id, true);
});

function renameList(id, isNew) {
  const b = S.batches.find((x) => x.id === id);
  if (!b) return;
  openDialog(isNew ? 'Name the new list' : 'Rename list',
    `<div class="field"><label for="listNameInput">List name</label><input type="text" id="listNameInput" maxlength="80" value="${esc(b.name)}" spellcheck="false">
     ${b.file ? `<span class="hint">Imported from ${esc(b.file)} on ${esc(when(b.createdAt))}. The Excel file keeps its own name.</span>` : ''}</div>`,
    '<span class="spacer"></span><button id="nameCancel">Cancel</button><button class="primary" id="nameSave">Save</button>');
  const input = $('listNameInput');
  input.focus();
  input.select();
  const saveName = async () => {
    if (!input.value.trim()) { toast('Give the list a name.', true); return; }
    await window.api.renameBatch(id, input.value);
    $('dialog').close();
  };
  input.onkeydown = (e) => { if (e.key === 'Enter') saveName(); };
  $('nameCancel').onclick = () => $('dialog').close();
  $('nameSave').onclick = saveName;
}

function deleteList(id) {
  const b = S.batches.find((x) => x.id === id);
  if (!b) return;
  openDialog(`Delete "${b.name}"?`,
    `<p>The list and its ${plural(b.count, 'passenger')} are removed from this app. This cannot be undone.</p><p class="muted">The Excel file on your computer is not changed, so it can be imported again.</p>`,
    '<span class="spacer"></span><button id="delNo">Cancel</button><button class="primary danger-fill" id="delYes">Delete list</button>');
  $('delNo').onclick = () => $('dialog').close();
  $('delYes').onclick = async () => {
    await window.api.deleteBatch(id);
    $('dialog').close();
    if (current === id) goHome();
    toast(`Deleted "${b.name}".`);
  };
}
$('hideDone').addEventListener('change', renderTable);
$('siteEarrival').addEventListener('change', renderBar);
$('together').checked = localStorage.getItem('together') !== 'no';
$('together').addEventListener('change', () => { localStorage.setItem('together', $('together').checked ? 'yes' : 'no'); renderBar(); });
$('siteAirsuvidha').addEventListener('change', renderBar);

function showDetails(p, site) {
  const s = p.status[site].summary;
  const label = { ok: ['ok', 'Checked'], mismatch: ['bad', 'Check this'], missing: ['bad', 'Not found'], manual: ['warn', 'By hand'] };
  const order = { mismatch: 0, missing: 0, manual: 1, ok: 2 };
  const rows = [...s.items].sort((a, b) => order[a.status] - order[b.status]).map((i) => `
    <tr><td>${esc(i.label)}</td><td><span class="tag ${label[i.status][0]}">${label[i.status][1]}</span></td>
    <td>${esc(i.status === 'ok' ? i.actual : i.expected)}${i.note ? `<span class="sub">${esc(i.note)}</span>` : ''}</td></tr>`).join('');
  openDialog(`${meta.siteNames[site]}: ${p.fullName}`,
    `<p>After filling, every field was read back from the page and compared with the sheet. Nothing was submitted.</p>
     <table class="items"><tr><th>Field</th><th>Result</th><th>Value</th></tr>${rows}</table>`);
}

// ---------- toolbar and bar ----------
async function importFile(path) {
  const r = await window.api.importFile(path || null);
  if (!r) return;
  if (r.error) { toast(r.error, true); return; }
  // The new list must be known before drawing, or the view would fall back to the cards.
  S = await window.api.state();
  if (r.batchId) {
    current = r.batchId;
    $('search').value = '';
    closeNeeds();
  }
  selected.clear();
  r.ids.forEach((id) => selected.add(id));
  renderTable();
  await askDefaults(r.ids);
  const notes = [];
  if (r.skipped.length) {
    notes.push(`<b>${plural(r.skipped.length, 'row')} without a passport number left out:</b>`
      + `<ul class="skipped">${r.skipped.slice(0, 12).map((x) => `<li>Row ${x.row}${x.text ? `: ${esc(x.text)}` : ''}</li>`).join('')}${r.skipped.length > 12 ? `<li>and ${r.skipped.length - 12} more</li>` : ''}</ul>`
      + 'If one of these is a customer, add the passport number in Excel and import the sheet again.');
  }
  if (r.replaced) notes.push(`${plural(r.replaced, 'existing passenger')} updated by passport number.`);
  if (r.unknown.length) notes.push(`<b>Columns ignored:</b> ${esc(r.unknown.join(', '))}.`);
  // Whatever the sheet carried is used as it is. If the forms still need more, the side
  // panel lists it so it can be filled in once for everyone from this sheet.
  S = await window.api.state();
  render();
  const gaps = r.count ? openNeeds(r.ids, `${plural(r.count, 'passenger')} from ${r.file}`) : 0;
  if (notes.length || gaps) {
    openDialog(`Imported ${plural(r.count, 'passenger')} from ${r.file}`, (gaps ? missingHtml(r.ids) : '') + notes.map((n) => `<div class="note">${n}</div>`).join(''),
      gaps ? '<span class="spacer"></span><button id="gapsLater">Later</button><button class="primary" id="gapsNow">Fill in the details</button>' : undefined);
    if (gaps) {
      $('gapsLater').onclick = () => $('dialog').close();
      $('gapsNow').onclick = () => { $('dialog').close(); focusNeeds(); };
    }
  }
  else toast(`Imported ${plural(r.count, 'passenger')} from ${r.file}. The sheet has every detail the forms need.`);
}

// After an import, asks once for the office's own email and phone numbers, so that every later
// sheet is filled in with them. It is asked again on the next import until both numbers are
// saved or the operator says not to ask. The same values can be changed in Settings.
async function askDefaults(ids) {
  const d = S.defaults;
  if ((d.mobile && d.emergency) || S.notices.askDefaults === false) return;
  const phones = [
    { key: 'mobile', code: d.emergencyCode === '94' ? '91' : '94', use: 'mobile number' },
    { key: 'emergency', code: d.mobileCode === '91' ? '94' : '91', use: 'emergency number' },
  ].filter((x) => !d[x.key]).sort((a, b) => b.code - a.code);
  const country = { 94: 'Sri Lankan', 91: 'Indian' };
  openDialog('Save your default contact details?',
    `<p>Do you want to save a default email and phone numbers? They are then filled in on every sheet you import, for passengers who have none of their own.</p>
     <div class="grid"><div class="field wide"><label for="q_email">Default email</label><input type="text" id="q_email" value="${esc(d.email || '')}" spellcheck="false"></div>
     ${phones.map((x) => `<div class="field wide"><label for="q_${x.key}">Default ${country[x.code]} number (+${x.code})</label><input type="text" inputmode="tel" id="q_${x.key}" placeholder="${x.code === '94' ? '077 123 4567' : '98765 43210'}" spellcheck="false"><span class="hint">Goes in the ${x.use} box on the forms</span></div>`).join('')}</div>
     <p class="error-text" id="q_error" hidden></p><p class="muted">You can change these at any time in Settings.</p>`,
    '<button id="qNever">Do not ask again</button><span class="spacer"></span><button id="qLater">Not now</button><button class="primary" id="qSave">Save as default</button>');
  const closed = new Promise((done) => { $('dialog').addEventListener('close', done, { once: true }); });
  $('qLater').onclick = () => $('dialog').close();
  $('qNever').onclick = async () => { await window.api.dismissNotice('askDefaults'); $('dialog').close(); };
  $('qSave').onclick = async () => {
    const fail = (text, id) => { $('q_error').textContent = text; $('q_error').hidden = false; $(id).focus(); };
    const email = $('q_email').value.trim();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return fail('Check the email address.', 'q_email');
    const typed = {};
    for (const x of phones) {
      const digits = x.code === '94' ? 9 : 10;
      let n = $(`q_${x.key}`).value.replace(/\D/g, '').replace(/^0+/, '');
      if (!n) continue;
      if (n.length > digits && n.startsWith(x.code)) n = n.slice(x.code.length).replace(/^0/, '');
      if (n.length !== digits) return fail(`${country[x.code]} numbers have ${digits} digits after +${x.code}. Check this number.`, `q_${x.key}`);
      typed[x.key] = n;
      typed[`${x.key}Code`] = x.code;
    }
    await window.api.saveSettings({ addresses: S.addresses, defaults: { ...S.defaults, ...typed, email } });
    // The sheet that was just imported gets them too.
    await window.api.fillMissing(ids, { ...typed, email });
    $('dialog').close();
    return undefined;
  };
  await closed;
  S = await window.api.state();
  render();
  if (!$('needs').hidden && needs) renderNeeds(needsValues(), eachValues());
}

// What the forms still need, for the questions asked after an import and before filling.
function missingHtml(ids) {
  const sites = chosenSites();
  const count = (x) => (x.missing === ids.length ? '' : ` (${x.missing} of ${ids.length})`);
  const all = [...needFields(ids), ...personalGaps(ids)].filter((x) => x.f.required);
  return `<p><b>${all.length === 1 ? 'One detail is' : `${all.length} details are`} missing</b> that ${sites.map((s) => meta.siteNames[s]).join(' and ')} need${sites.length === 1 ? 's' : ''}:</p>`
    + `<p>${all.map((x) => `${esc(x.f.label)}${count(x)}`).join(', ')}.</p><p class="muted">Type each one once and it is applied to every passenger who does not have it.</p>`;
}
$('importBtn').addEventListener('click', () => importFile());
for (const id of ['empty', 'dropstrip']) {
  $(id).addEventListener('click', () => importFile());
  $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); importFile(); } });
}
$('templateBtn').addEventListener('click', async () => { const r = await window.api.template(); if (r && r.error) toast(r.error, true); });
$('addBtn').addEventListener('click', () => openDrawer({ id: '', issues: [], batchId: current, purpose: S.defaults.purpose, email: S.defaults.email, boardingAirport: S.defaults.boardingAirport }));
$('settingsBtn').addEventListener('click', openSettings);
$('folderBtn').addEventListener('click', () => openSaved());
$('formsBtn').addEventListener('click', () => window.api.showForms());
$('updateBtn').addEventListener('click', () => {
  if (S.update.status === 'ready') window.api.installUpdate();
  else { askedUpdate = true; lastUpdateStatus = ''; window.api.checkUpdate(); }
});
$('notice').addEventListener('click', (ev) => {
  if (ev.target.dataset.act === 'dismissExt') window.api.dismissNotice('extensionGone');
  if (ev.target.dataset.act === 'install') window.api.installUpdate();
});

$('deleteBtn').addEventListener('click', () => {
  const n = selected.size;
  openDialog(`Remove ${plural(n, 'passenger')}?`, '<p>They are removed from this app only. The Excel sheet is not changed.</p>',
    '<span class="spacer"></span><button id="noRemove">Cancel</button><button class="primary" id="yesRemove">Remove</button>');
  $('noRemove').onclick = () => $('dialog').close();
  $('yesRemove').onclick = async () => { await window.api.remove([...selected]); selected.clear(); $('dialog').close(); };
});
$('tripBtn').addEventListener('click', () => openTrip());

// One set of flight, stay and contact details for every selected passenger.
function openTrip(intro) {
  const ids = [...selected];
  const people = S.passengers.filter((p) => ids.includes(p.id));
  const start = startValues(people);
  const groups = [...new Set(meta.fields.map((f) => f.group))].filter((g) => g !== 'Passport');
  let html = `<p>${intro ? `${esc(intro)} ` : ''}Fill in what is the same for the ${plural(ids.length, 'selected passenger')} and press Apply. Fields you leave empty here are not changed. Anything that differs for one person can be edited on that row afterwards.</p>
    <div class="box"><b>Presets</b>
    <span class="hint muted">A preset is a saved set of the answers below. Choose one to fill them in, or fill them in and save them under a name to use again.</span>
    <div class="row"><select id="presetPick"></select><button id="presetDel" class="danger">Delete preset</button></div>
    <div class="row"><input type="text" id="presetName" maxlength="60" placeholder="Name for a new preset" spellcheck="false"><button id="presetSave">Save as preset</button></div></div>`;
  for (const g of groups) {
    html += `<div class="group"><h3>${esc(g)}</h3>`;
    if (g === 'Stay in India' && S.addresses.length) {
      html += `<div class="field wide" style="margin-bottom:10px"><select id="tripAddr"><option value="">Use a saved address</option>${S.addresses.map((a) => `<option value="${a.id}">${esc(a.name)}</option>`).join('')}</select></div>`;
    }
    if (g === 'Declarations') html += '<p class="muted">These are each passenger\'s own answers. Only fill them here if you have confirmed the same answer for everyone selected.</p>';
    html += '<div class="grid">';
    for (const f of meta.fields.filter((x) => x.group === g && x.type !== 'code')) {
      const wide = f.codeKey || ['addrLine1', 'addrLine2', 'homeAddress', 'email'].includes(f.key);
      const d = start[f.key] || '';
      html += `<div class="field ${wide ? 'wide' : ''}"><label for="t_${f.key}">${esc(f.label)}</label>${inputFor(f, d, 't_', start)}${f.hint ? `<span class="hint">${esc(f.hint)}</span>` : ''}</div>`;
    }
    html += '</div></div>';
  }
  openDialog('Trip details for the selected passengers', html,
    '<span class="spacer"></span><button id="tripCancel">Cancel</button><button class="primary" id="tripApply">Apply</button>');
  const def = S.addresses.find((a) => a.id === S.defaults.addressId);
  const setAddr = (a) => { for (const k of meta.addressKeys) $(`t_${k}`).value = a[k] || ''; };
  if (def && people.every((p) => !p.addrLine1)) { setAddr(def); $('tripAddr').value = def.id; }
  if ($('tripAddr')) $('tripAddr').onchange = () => { const a = S.addresses.find((x) => x.id === $('tripAddr').value); if (a) setAddr(a); };
  const tripValues = () => { const v = {}; for (const f of meta.fields) if (f.group !== 'Passport') v[f.key] = $(`t_${f.key}`).value; return v; };
  const listPresets = (keep) => {
    $('presetPick').innerHTML = `<option value="">${S.presets.length ? 'Choose a preset' : 'No presets saved yet'}</option>${S.presets.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}`;
    $('presetPick').value = S.presets.some((p) => p.id === keep) ? keep : '';
    $('presetDel').disabled = !$('presetPick').value;
  };
  listPresets('');
  $('presetPick').onchange = () => {
    const pr = S.presets.find((x) => x.id === $('presetPick').value);
    $('presetDel').disabled = !pr;
    if (!pr) return;
    for (const f of meta.fields) if (f.group !== 'Passport') setInput(`t_${f.key}`, pr.values[f.key]);
    if ($('tripAddr')) $('tripAddr').value = '';
    $('presetName').value = pr.name;
  };
  $('presetSave').onclick = async () => {
    const r = await window.api.savePreset($('presetName').value, tripValues());
    if (r.error) { toast(r.error, true); return; }
    const saved = S.presets.find((x) => x.name === r.name);
    listPresets(saved ? saved.id : '');
    toast(r.replaced ? `Preset "${r.name}" updated.` : `Preset "${r.name}" saved.`);
  };
  $('presetDel').onclick = async () => {
    const pr = S.presets.find((x) => x.id === $('presetPick').value);
    if (!pr) return;
    await window.api.deletePreset(pr.id);
    listPresets('');
    $('presetName').value = '';
    toast(`Preset "${pr.name}" deleted.`);
  };
  $('tripCancel').onclick = () => $('dialog').close();
  $('tripApply').onclick = async () => {
    const n = await window.api.applyFields(ids, tripValues());
    $('dialog').close();
    toast(n ? `Applied to ${plural(n, 'passenger')}. Check the Data check column.` : 'Nothing was filled in, so nothing changed.');
  };
}
const chosenSites = () => ['earrival', 'airsuvidha'].filter((s) => $(s === 'earrival' ? 'siteEarrival' : 'siteAirsuvidha').checked);

// ---------- details needed side panel ----------
// Lists only the details the forms need that are still empty for some of the passengers,
// and fills them in for those passengers alone. Values that came from the sheet are kept.
let needs = null; // { ids, intro }

function needFields(ids) {
  const sites = chosenSites();
  const people = S.passengers.filter((p) => ids.includes(p.id));
  return meta.fields
    .filter((f) => (f.group !== 'Passport' || f.key === 'nationality') && (f.required || f.declaration) && (f.site === 'both' || sites.includes(f.site)))
    .map((f) => ({ f, missing: people.filter((p) => !String(p[f.key] || '').trim()).length }))
    .filter((x) => x.missing > 0);
}

// Passport details that are different for every passenger and are typed one by one.
function personalGaps(ids) {
  const sites = chosenSites();
  const people = S.passengers.filter((p) => ids.includes(p.id));
  return meta.fields
    .filter((f) => f.group === 'Passport' && f.required && f.key !== 'nationality' && (f.site === 'both' || sites.includes(f.site)))
    .map((f) => { const who = people.filter((p) => !String(p[f.key] || '').trim()); return { f, who, missing: who.length }; })
    .filter((x) => x.missing > 0);
}
function focusNeeds() {
  const el = [...$('needsBody').querySelectorAll('.group input, .group select')].find((x) => !x.value && x.type !== 'hidden' && x.offsetParent && x.id !== 'n_addr');
  if (el) { el.scrollIntoView({ block: 'center' }); el.focus(); }
}

// Opens the panel for these passengers. Returns how many required details are missing.
function openNeeds(ids, intro) {
  needs = { ids: [...ids], intro };
  const without = S.passengers.filter((p) => ids.includes(p.id) && !p.boardingAirport);
  renderNeeds({ purpose: S.defaults.purpose, email: S.defaults.email, boardingAirport: defaultBoarding(without) });
  const list = needFields(needs.ids);
  const required = list.filter((x) => x.f.required).length + personalGaps(needs.ids).length;
  $('needs').hidden = false;
  return required;
}

function needsValues() {
  const v = {};
  for (const el of $('needsBody').querySelectorAll('[id^="n_"]')) if (el.id !== 'n_preset' && el.id !== 'n_addr') v[el.id.slice(2)] = el.value;
  return v;
}

// The passport details typed one by one: { passenger id: { field: value } }.
function eachValues() {
  const v = {};
  for (const el of $('needsBody').querySelectorAll('[id^="m_"]')) {
    const [, id, key] = el.id.split('_');
    if (el.value) (v[id] = v[id] || {})[key] = el.value;
  }
  return v;
}

function renderNeeds(keep, each = {}) {
  if (!needs) return;
  const ids = needs.ids.filter((id) => S.passengers.some((p) => p.id === id));
  needs.ids = ids;
  const list = needFields(ids);
  const personal = personalGaps(ids);
  const n = ids.length;
  const sites = chosenSites().map((s) => meta.siteNames[s]).join(' and ') || 'no form chosen';
  let html = `<p><b>For ${esc(needs.intro || plural(n, 'passenger'))}</b><br><span class="muted">Forms: ${esc(sites)}</span></p>`;
  if (!n) html += '<p class="muted">These passengers have been removed.</p>';
  else if (!list.length && !personal.length) {
    html += `<div class="all-set">Every detail the forms need is filled in for ${n === 1 ? 'this passenger' : `all ${n} passengers`}.</div>`;
  } else {
    html += `<p class="muted">Type each detail once and press Apply. It goes only to the passengers who do not have it yet; details already in the sheet are kept. Leave a box empty to answer it on the form instead.</p>`;
    html += `<div class="box"><b>Presets</b><div class="row"><select id="n_preset"><option value="">${S.presets.length ? 'Fill in from a preset' : 'No presets saved yet'}</option>${S.presets.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}</select></div></div>`;
    const groups = [...new Set(list.map((x) => x.f.group))];
    for (const g of groups) {
      html += `<div class="group"><h3>${esc(g)}</h3>`;
      if (g === 'Stay in India' && S.addresses.length) {
        html += `<div class="field" style="margin-bottom:10px"><select id="n_addr"><option value="">Use a saved address</option>${S.addresses.map((a) => `<option value="${a.id}">${esc(a.name)}</option>`).join('')}</select></div>`;
      }
      if (g === 'Declarations') html += '<p class="muted" style="margin:0 0 8px">Each passenger\'s own answers. Fill these only if you have confirmed the same answer for everyone.</p>';
      html += '<div class="grid">';
      // A country code is asked together with its number, or alone when only the code is missing.
      const withNumber = (c) => list.some((x) => x.f.codeKey === c.key);
      for (const { f, missing } of list.filter((x) => x.f.group === g && !withNumber(x.f))) {
        const count = missing === n ? (n === 1 ? 'missing' : `missing for all ${n}`) : `missing for ${missing} of ${n}`;
        html += `<div class="field"><label for="n_${f.key}">${esc(f.label)} <span class="count">${count}</span></label>${inputFor(f, keep[f.key] || '', 'n_', keep)}${f.hint ? `<span class="hint">${esc(f.hint)}</span>` : ''}</div>`;
      }
      html += '</div></div>';
    }
    if (personal.length) {
      html += '<div class="group"><h3>For each passenger</h3><p class="muted" style="margin:0 0 8px">These are different for everyone. Copy them from each passport.</p><div class="grid">';
      for (const p of S.passengers.filter((x) => personal.some((g) => g.who.includes(x)))) {
        for (const { f } of personal.filter((g) => g.who.includes(p))) {
          html += `<div class="field"><label for="m_${p.id}_${f.key}">${esc(f.label)} <span class="count">${esc(p.fullName || p.passportNo || 'Unnamed')}</span></label>${inputFor(f, (each[p.id] || {})[f.key] || '', `m_${p.id}_`)}</div>`;
        }
      }
      html += '</div></div>';
    }
  }
  $('needsBody').innerHTML = html;
  const gaps = list.length + personal.length;
  $('needsApply').disabled = !gaps || !n;
  $('needsRun').disabled = !n || !chosenSites().length;
  $('needsRun').textContent = gaps ? 'Apply and open forms' : 'Open forms';

  const preset = $('n_preset');
  if (preset) preset.onchange = () => {
    const pr = S.presets.find((x) => x.id === preset.value);
    if (!pr) return;
    for (const [k, v] of Object.entries(pr.values)) if ($(`n_${k}`) && v) setInput(`n_${k}`, v);
  };
  const addr = $('n_addr');
  if (addr) addr.onchange = () => {
    const a = S.addresses.find((x) => x.id === addr.value);
    if (a) for (const k of meta.addressKeys) if ($(`n_${k}`) && a[k]) $(`n_${k}`).value = a[k];
  };
}

async function applyNeeds() {
  const typed = needsValues();
  const r = await window.api.fillMissing(needs.ids, typed, eachValues());
  S = r.state;
  render();
  // Keep anything that could not be used, so it can be corrected.
  const keep = {};
  for (const f of meta.fields) if (r.bad.includes(f.label)) keep[f.key] = typed[f.key];
  renderNeeds(keep);
  if (r.bad.length) toast(`Not applied, please check: ${r.bad.join(', ')}.`, true);
  return r;
}
$('needsApply').addEventListener('click', async () => {
  const r = await applyNeeds();
  if (!r.bad.length) toast(r.fields ? `Filled ${plural(r.fields, 'missing detail')} for ${plural(r.passengers, 'passenger')}.` : 'Nothing was typed in, so nothing changed.');
});
$('needsRun').addEventListener('click', async () => {
  if (!$('needsApply').disabled) { const r = await applyNeeds(); if (r.bad.length) return; }
  await runForms(needs.ids);
});
function closeNeeds() { needs = null; $('needs').hidden = true; }
$('needsClose').addEventListener('click', closeNeeds);
$('needsBtn').addEventListener('click', () => openNeeds([...selected], selected.size === 1 ? '1 selected passenger' : `${selected.size} selected passengers`));
for (const id of ['siteEarrival', 'siteAirsuvidha']) $(id).addEventListener('change', () => { if (needs) renderNeeds(needsValues(), eachValues()); });

async function runForms(ids, anyway) {
  const sites = chosenSites();
  // Ask for what is missing before the forms are opened, not after.
  const gaps = [...needFields(ids), ...personalGaps(ids)].filter((x) => x.f.required);
  if (gaps.length && !anyway) {
    openDialog('Some details are missing', missingHtml(ids) + '<p>If you open the forms now, these stay empty and have to be typed on every form by hand.</p>',
      '<button id="gapsAnyway">Open forms anyway</button><span class="spacer"></span><button class="primary" id="gapsNow">Fill in the details</button>');
    $('gapsAnyway').onclick = () => { $('dialog').close(); runForms(ids, true); };
    $('gapsNow').onclick = () => {
      $('dialog').close();
      const same = needs && needs.ids.length === ids.length && ids.every((id) => needs.ids.includes(id));
      if (!same) openNeeds(ids, `${plural(ids.length, 'selected passenger')}`);
      focusNeeds();
    };
    return;
  }
  $('runBtn').disabled = true;
  const r = await window.api.run({ ids, sites, together: $('together').checked });
  renderBar();
  if (r.error) { toast(r.error, true); return; }
  const who = r.people > r.opened / Math.max(sites.length, 1) ? ` for ${plural(r.people, 'passenger')}` : '';
  if (r.blocked.length) {
    openDialog(`Opened ${plural(r.opened, 'tab')}${who}`, `<p>Skipped because of errors in the data:</p><ol>${r.blocked.map((b) => `<li>${esc(b)}</li>`).join('')}</ol>`);
  } else toast(`Opening ${plural(r.opened, 'form')}${who} in the forms window. Each one is filled and checked in turn. Details that are missing are left for you on the form. Nothing is submitted.`);
}
$('runBtn').addEventListener('click', () => runForms([...selected]));

// ---------- drag and drop ----------
let dragDepth = 0;
window.addEventListener('dragenter', (e) => { e.preventDefault(); dragDepth += 1; $('dropveil').hidden = false; });
window.addEventListener('dragleave', () => { dragDepth -= 1; if (dragDepth <= 0) { dragDepth = 0; $('dropveil').hidden = true; } });
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', async (e) => {
  e.preventDefault();
  dragDepth = 0;
  $('dropveil').hidden = true;
  for (const f of e.dataTransfer.files) await importFile(window.api.pathOf(f));
});

// District boxes offer the districts of the state chosen next to them, as the forms list
// them. With no state on screen, the states of the passengers concerned are used.
function fillDistrictLists() {
  for (const dl of document.querySelectorAll('datalist[id$="addrDistrict_list"]')) {
    const prefix = dl.id.slice(0, -'addrDistrict_list'.length);
    const stateBox = $(`${prefix}addrState`);
    let states = stateBox && stateBox.value ? [stateBox.value] : [];
    if (!states.length) {
      const ids = prefix === 'n_' && needs ? needs.ids : prefix === 'f_' && editing ? [editing.id] : [...selected];
      states = [...new Set(S.passengers.filter((p) => ids.includes(p.id) && p.addrState).map((p) => p.addrState))];
    }
    const names = [...new Set(states.flatMap((s) => meta.districts[s] || []))];
    dl.innerHTML = names.map((d) => `<option value="${esc(d)}">`).join('');
  }
}
document.addEventListener('change', (e) => { if (e.target.id && e.target.id.endsWith('addrState')) fillDistrictLists(); });
document.addEventListener('focusin', (e) => { if (e.target.id && e.target.id.endsWith('addrDistrict')) fillDistrictLists(); });

// ---------- edit drawer ----------
// Puts a value in a box made by inputFor, whatever kind of box it is.
function setInput(id, value) {
  const el = $(id);
  const v = value || '';
  if (el.tagName === 'SELECT' && v && ![...el.options].some((o) => o.value === v)) el.add(new Option(v, v));
  el.value = v;
  const yn = el.closest('[data-yn]');
  if (yn) showYesNo(yn);
  const ba = el.closest('[data-ba]');
  if (ba) showBoarding(ba);
}

// Boarding airport: a list, with a box to type any airport that is not on it.
function showBoarding(ba, typing) {
  const v = ba.querySelector('[data-ba-value]').value;
  const other = typing || (v && !meta.boardingAirports.some(([, name]) => name === v));
  ba.querySelector('[data-ba-pick]').value = other ? '*' : v;
  ba.querySelector('[data-ba-more]').hidden = !other;
  ba.querySelector('[data-ba-text]').value = other ? v : '';
}
document.addEventListener('change', (e) => {
  if (!e.target.matches('[data-ba-pick]')) return;
  const ba = e.target.closest('[data-ba]');
  const other = e.target.value === '*';
  ba.querySelector('[data-ba-value]').value = other ? '' : e.target.value;
  showBoarding(ba, other);
  if (other) ba.querySelector('[data-ba-text]').focus();
});
document.addEventListener('input', (e) => {
  if (e.target.matches('[data-ba-text]')) e.target.closest('[data-ba]').querySelector('[data-ba-value]').value = e.target.value.trim();
});

// The default boarding airport, unless one of these people boards in another country.
function defaultBoarding(people) {
  const name = S.defaults.boardingAirport || '';
  const hit = meta.boardingAirports.find((a) => a[1] === name);
  return hit && people.some((p) => p.boardingCountry && p.boardingCountry !== hit[3]) ? '' : name;
}

// What the trip dialog starts with: the value these passengers already share, or the saved
// default when none of them has one. Where they differ it stays empty, so that pressing Apply
// never replaces somebody's own details with the default.
function startValues(people) {
  const v = {};
  const none = (k) => people.every((p) => !p[k]);
  const shared = (k) => (people.length && people.every((p) => (p[k] || '') === (people[0][k] || '')) ? people[0][k] || '' : '');
  v.purpose = none('purpose') ? S.defaults.purpose || '' : shared('purpose');
  v.email = none('email') ? S.defaults.email || '' : shared('email');
  v.boardingAirport = none('boardingAirport') ? defaultBoarding(people) : shared('boardingAirport');
  for (const [c, n] of [['mobileCode', 'mobile'], ['emergencyCode', 'emergency']]) {
    const from = none(c) && none(n) ? (k) => S.defaults[k] || '' : shared;
    v[c] = from(c);
    v[n] = from(n);
  }
  return v;
}

// Yes/No answers. The answer itself is kept in the hidden box: No, Yes, or the country names.
const isNo = (v) => /^(no|none|nil|n\/a|na)$/i.test(String(v || '').trim());
function showYesNo(yn) {
  const v = yn.querySelector('[data-yn-value]').value.trim();
  yn.querySelector('[data-yn-pick]').value = !v ? '' : isNo(v) ? 'No' : 'Yes';
  const more = yn.querySelector('[data-yn-more]');
  if (!more) return;
  more.hidden = !v || isNo(v);
  more.querySelector('[data-yn-text]').value = more.hidden || /^yes$/i.test(v) ? '' : v;
}
document.addEventListener('change', (e) => {
  const yn = e.target.closest('[data-yn]');
  if (!yn) return;
  const box = yn.querySelector('[data-yn-value]');
  if (e.target.matches('[data-yn-pick]')) { box.value = e.target.value; showYesNo(yn); }
  if (e.target.matches('[data-yn-add]') && e.target.value) {
    const names = box.value.split(/[;\n]+/).map((s) => s.trim()).filter((s) => s && !/^yes$/i.test(s));
    if (!names.includes(e.target.value)) names.push(e.target.value);
    box.value = names.join('; ');
    e.target.value = '';
    showYesNo(yn);
  }
});
document.addEventListener('input', (e) => {
  if (e.target.matches('[data-yn-text]')) e.target.closest('[data-yn]').querySelector('[data-yn-value]').value = e.target.value.trim() || 'Yes';
});

const optionList = (pairs, value) => {
  const same = (a) => String(a).toUpperCase() === String(value || '').toUpperCase();
  const i = value ? pairs.findIndex(([v]) => same(v)) : -1;
  // A value that is not on the list is kept as its own option, never dropped.
  const extra = value && i < 0 ? `<option value="${esc(value)}" selected>${esc(value)}</option>` : '';
  return `<option value=""></option>${extra}${pairs.map(([v, text], n) => `<option value="${esc(v)}" ${n === i ? 'selected' : ''}>${esc(text)}</option>`).join('')}`;
};
function codeSelect(id, value) {
  return `<select id="${id}" aria-label="Country code" title="Country code">${optionList(meta.countries.filter(([, c]) => c).map(([n, c]) => [c, `+${c} ${n}`]), value)}</select>`;
}

// `all` is the record the value comes from; a phone number also shows its country code.
function inputFor(f, value, prefix = 'f_', all = {}) {
  const id = `${prefix}${f.key}`;
  const v = esc(value || '');
  if (f.codeKey) return `<div class="phone">${codeSelect(`${prefix}${f.codeKey}`, all[f.codeKey])}<input type="text" inputmode="tel" id="${id}" value="${v}" placeholder="Number" spellcheck="false"></div>`;
  if (f.type === 'code') return codeSelect(id, value);
  if (f.type === 'country') return `<select id="${id}">${optionList(meta.countries.map(([n]) => [n, n]), value)}</select>`;
  if (f.type === 'yesno') {
    const yes = value && !isNo(value);
    const names = yes && !/^yes$/i.test(value) ? v : '';
    const choices = f.details === 'countries' ? meta.countries.map(([n]) => n) : f.details;
    const more = choices ? `<div class="yn-more" data-yn-more ${yes ? '' : 'hidden'}><select data-yn-add aria-label="Add a country"><option value="">Add a country</option>${choices.map((c) => `<option>${esc(c)}</option>`).join('')}</select>
      <input type="text" data-yn-text value="${names}" placeholder="Countries chosen" spellcheck="false" aria-label="Countries chosen"></div>` : '';
    return `<div data-yn><input type="hidden" data-yn-value id="${id}" value="${v}"><select data-yn-pick aria-label="${esc(f.label)}"><option value="">Choose</option><option ${value && !yes ? 'selected' : ''}>No</option><option ${yes ? 'selected' : ''}>Yes</option></select>${more}</div>`;
  }
  if (f.type === 'date') return `<input type="date" id="${id}" value="${v}" max="2099-12-31">`;
  if (f.type === 'time') return `<input type="time" id="${id}" value="${v}" step="900">`;
  if (f.type === 'boarding') {
    const other = value && !meta.boardingAirports.some(([, name]) => name === value);
    const opts = meta.boardingAirports.map(([code, name, city, country]) => `<option value="${esc(name)}" ${name === value ? 'selected' : ''}>${esc(name)} (${code === 'CMB' ? 'BIA' : code}), ${esc(city === country ? city : `${city}, ${country}`)}</option>`).join('');
    return `<div data-ba><input type="hidden" data-ba-value id="${id}" value="${v}"><select data-ba-pick aria-label="${esc(f.label)}"><option value=""></option>${opts}<option value="*" ${other ? 'selected' : ''}>Other airport (type the name)</option></select>
      <div class="yn-more" data-ba-more ${other ? '' : 'hidden'}><input type="text" data-ba-text value="${other ? v : ''}" placeholder="Airport name" spellcheck="false" aria-label="Airport name"></div></div>`;
  }
  if (f.type === 'airport') return `<select id="${id}"><option value=""></option>${meta.airports.map(([c, n]) => `<option value="${c}" ${c === value ? 'selected' : ''}>${esc(n)} (${c})</option>`).join('')}</select>`;
  if (f.type === 'enum') return `<select id="${id}"><option value=""></option>${f.options.map((o) => `<option ${o === value ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
  if (f.key === 'homeAddress') return `<textarea id="${id}" rows="2" maxlength="300">${v}</textarea>`;
  if (f.key === 'addrDistrict') return `<input type="text" id="${id}" value="${v}" spellcheck="false" list="${id}_list" autocomplete="off"><datalist id="${id}_list"></datalist>`;
  return `<input type="text" id="${id}" value="${v}" spellcheck="false">`;
}

function openDrawer(p) {
  editing = p;
  $('drawerTitle').textContent = p.id ? (p.fullName || 'Passenger') : 'Add passenger';
  const groups = [...new Set(meta.fields.map((f) => f.group))];
  let html = `<div class="box"><b>Read from the passport code</b>
    <span class="hint muted">Type or paste the two lines of letters and arrows from the bottom of the passport photo page. The check digits are verified.</span>
    <div class="row"><textarea id="mrz" rows="2" spellcheck="false" placeholder="P&lt;LKA..."></textarea><button id="mrzBtn">Read</button></div></div>`;
  for (const g of groups) {
    html += `<div class="group"><h3>${esc(g)}</h3>`;
    if (g === 'Stay in India' && S.addresses.length) {
      html += `<div class="field wide" style="margin-bottom:10px"><select id="pickAddr"><option value="">Use a saved address</option>${S.addresses.map((a) => `<option value="${a.id}">${esc(a.name)}</option>`).join('')}</select></div>`;
    }
    if (g === 'Declarations') html += '<p class="muted" style="margin:0 0 8px">These are the passenger\'s own answers. An empty one is never guessed and is left for you on the form.</p>';
    html += '<div class="grid">';
    for (const f of meta.fields.filter((x) => x.group === g && x.type !== 'code')) {
      const bad = p._bad && p._bad[f.key];
      const mine = (p.issues || []).filter((i) => i.field === f.key || (f.codeKey && i.field === f.codeKey));
      const issue = mine.find((i) => i.level === 'error') || mine[0];
      const wide = f.codeKey || ['fullName', 'addrLine1', 'addrLine2', 'homeAddress', 'email'].includes(f.key);
      html += `<div class="field ${wide ? 'wide' : ''} ${issue && p.id ? issue.level : ''}" data-field="${f.key}">
        <label for="f_${f.key}">${esc(f.label)}${f.required && S.defaults.strict ? ' <span class="req">*</span>' : ''}</label>
        ${inputFor(f, p[f.key], 'f_', p)}
        ${issue && p.id ? `<span class="msg">${esc(issue.message)}</span>` : bad ? `<span class="msg">Sheet value: ${esc(bad)}</span>` : f.hint ? `<span class="hint">${esc(f.hint)}</span>` : ''}
      </div>`;
    }
    html += '</div></div>';
  }
  $('drawerBody').innerHTML = html;
  $('drawerBody').scrollTop = 0;
  $('drawerNote').textContent = p.sourceRow ? `From row ${p.sourceRow} of the sheet` : '';
  $('drawer').hidden = false;
  $('veil').hidden = false;

  $('mrzBtn').onclick = async () => {
    const r = await window.api.mrz($('mrz').value);
    if (r.error) { toast(r.error, true); return; }
    if (r.failed.length) { toast(`The ${r.failed.join(' and ')} check digit does not match. Re-type the lines carefully.`, true); return; }
    $('f_fullName').value = (S.defaults.nameOrder === 'givenFirst' ? `${r.given} ${r.surname}` : `${r.surname} ${r.given}`).trim();
    $('f_passportNo').value = r.passportNo;
    $('f_dob').value = r.dob;
    $('f_gender').value = r.gender;
    toast(`Read ${r.passportNo}. Check the name order and add the nationality (${r.countryCode}).`);
  };
  const pick = $('pickAddr');
  if (pick) pick.onchange = () => {
    const a = S.addresses.find((x) => x.id === pick.value);
    if (a) for (const k of meta.addressKeys) $(`f_${k}`).value = a[k] || '';
  };
}

function closeDrawer() { editing = null; $('drawer').hidden = true; $('veil').hidden = true; }
$('drawerClose').addEventListener('click', closeDrawer);
$('drawerCancel').addEventListener('click', closeDrawer);
$('veil').addEventListener('click', closeDrawer);
$('drawerSave').addEventListener('click', async () => {
  const raw = { id: editing.id, batchId: editing.batchId };
  for (const f of meta.fields) raw[f.key] = $(`f_${f.key}`).value;
  const id = editing.id;
  const res = await window.api.savePassenger(raw);
  if (res && res.error) { toast(res.error, true); return; }
  S = await window.api.state();
  closeDrawer();
  const saved = id ? S.passengers.find((p) => p.id === id) : S.passengers[S.passengers.length - 1];
  const errors = saved ? saved.issues.filter((i) => i.level === 'error').length : 0;
  toast(errors ? `Saved. ${plural(errors, 'error')} still to fix.` : 'Saved.', errors > 0);
});
window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && editing && !$('dialog').open) closeDrawer(); });

// ---------- saved addresses and defaults ----------
function addressBlock(a, i, isDefault) {
  const f = (k) => meta.fields.find((x) => x.key === k);
  const sel = (k) => `<select data-k="${k}"><option value=""></option>${f(k).options.map((o) => `<option ${o === a[k] ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
  const txt = (k) => `<input type="text" data-k="${k}" value="${esc(a[k] || '')}" spellcheck="false">`;
  return `<div class="addr" data-i="${i}" data-id="${esc(a.id || '')}">
    <div class="addr-head"><input type="text" data-k="name" value="${esc(a.name || '')}" placeholder="Name for this address, for example Narayana Hospital Chennai">
      <label class="check"><input type="radio" name="defAddr" ${isDefault ? 'checked' : ''}> Default</label>
      <button class="danger" data-del>Delete</button></div>
    <div class="grid">
      <div class="field wide"><label>Stay Name or House No</label>${txt('addrLine1')}</div>
      <div class="field wide"><label>Street and Area</label>${txt('addrLine2')}</div>
      <div class="field"><label>State</label>${sel('addrState')}</div>
      <div class="field"><label>District</label>${txt('addrDistrict')}</div>
      <div class="field"><label>PIN Code</label>${txt('addrPin')}</div>
      <div class="field"><label>Stay Type</label>${sel('stayType')}</div>
    </div></div>`;
}

function readSettings() {
  const addresses = [...document.querySelectorAll('#addrList .addr')].map((el) => {
    const a = { id: el.dataset.id, isDefault: el.querySelector('input[type=radio]').checked };
    el.querySelectorAll('[data-k]').forEach((x) => { a[x.dataset.k] = x.value; });
    return a;
  });
  const defaults = {};
  for (const k of meta.contactKeys) defaults[k] = $(`d_${k}`).value;
  defaults.boardingAirport = $('d_boardingAirport').value;
  defaults.purpose = $('d_purpose').value;
  defaults.nameOrder = $('d_nameOrder').value;
  defaults.strict = $('d_strict').checked;
  defaults.saveFolder = $('d_saveFolder').dataset.folder;
  defaults.nameFilesBy = $('d_nameFilesBy').value;
  return { addresses, defaults };
}

function openSettings() {
  const d = S.defaults;
  const field = (k) => meta.fields.find((f) => f.key === k);
  openDialog('Settings',
    `<p>When a row in the sheet has no stay address, the default address below is used. When it has no purpose of visit, email, phone or boarding airport, the defaults below are used. This is how one address or one agency email can serve many customers.</p>
     <div class="group"><h3>Stay addresses in India</h3><div id="addrList">${S.addresses.map((a, i) => addressBlock(a, i, a.id === d.addressId)).join('')}</div>
     <button id="addAddr">Add an address</button></div>
     <div class="group"><h3>Default contact details</h3><div class="grid">
       ${meta.contactKeys.map(field).filter((f) => f.type !== 'code').map((f) => `<div class="field wide"><label for="d_${f.key}">${esc(f.label)}</label>${inputFor(f, d[f.key], 'd_', d)}</div>`).join('')}
     </div></div>
     <div class="group"><h3>Default purpose of visit</h3><div class="field"><label for="d_purpose">Used when a passenger has no purpose</label>${inputFor(field('purpose'), d.purpose, 'd_')}</div></div>
     <div class="group"><h3>Default boarding airport</h3><div class="field"><label for="d_boardingAirport">Airport the passengers fly from</label>${inputFor(field('boardingAirport'), d.boardingAirport, 'd_')}
       <span class="hint">Not used for a passenger whose boarding country is a different one.</span></div></div>
     <div class="group"><h3>Saved forms</h3>
       <div class="field"><label for="d_saveFolder">Folder for the finished forms</label>
         <div class="folder"><input id="d_saveFolder" readonly data-folder="${esc(d.saveFolder || '')}" value="${esc(d.saveFolder || S.defaultFolder)}"><button id="pickFolder">Choose folder</button><button id="showFolder">Open</button></div>
         <span class="hint">After you submit, the PDFs from both sites are saved here. On Air Suvidha, press its download button first. If the folder cannot be reached, ${esc(S.defaultFolder)} is used.</span></div>
       <div class="field"><label for="d_nameFilesBy">Name each file by</label>
         <select id="d_nameFilesBy">${[['both', 'Name and passport number'], ['name', 'Name only'], ['passport', 'Passport number only']].map(([v, l]) => `<option value="${v}" ${(d.nameFilesBy || 'both') === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
         <span class="hint" id="nameEg"></span></div></div>
     <div class="group"><h3>Name order</h3><div class="field"><label for="d_nameOrder">When the sheet has Surname and Other Name columns, write the full name as</label>
       <select id="d_nameOrder"><option value="surnameFirst">Surname, then other names</option><option value="givenFirst" ${d.nameOrder === 'givenFirst' ? 'selected' : ''}>Other names, then surname</option></select>
       <span class="hint">Applies to sheets imported from now on.</span></div></div>
     <div class="group"><h3>Checks before filling</h3>
       <label class="check"><input type="checkbox" id="d_strict" ${d.strict ? 'checked' : ''}> Do not open a form while the passenger has missing or invalid details</label>
       <p class="muted">When this is off, problems are listed in the Data check column for review, the form is still opened, and anything missing is left for you to type on the page.</p></div>
     <div class="group"><h3>Customer data</h3>
       <p class="muted">${plural(S.batches.length, 'list')} with ${plural(S.passengers.length, 'passenger')} are stored on this computer, encrypted with your Windows account. Clearing removes all of them. Saved addresses, presets and these settings are kept. The Excel files are not touched.</p>
       <button class="danger" id="clearAll" ${S.batches.length ? '' : 'disabled'}>Clear all lists and passengers</button></div>`,
    '<span class="spacer"></span><button id="setCancel">Cancel</button><button class="primary" id="setSave">Save</button>');
  const example = () => {
    const by = $('d_nameFilesBy').value;
    $('nameEg').textContent = `Example: ${[by !== 'passport' && 'PERERA KAMAL', by !== 'name' && 'N1234567', 'e-Arrival Card'].filter(Boolean).join(' - ')}.pdf`;
  };
  example();
  $('d_nameFilesBy').onchange = example;
  $('pickFolder').onclick = async () => {
    const r = await window.api.chooseFolder($('d_saveFolder').value);
    if (r.error) { toast(r.error, true); return; }
    if (r.folder) { $('d_saveFolder').value = r.folder; $('d_saveFolder').dataset.folder = r.folder; }
  };
  $('showFolder').onclick = () => openSaved($('d_saveFolder').value);
  $('addAddr').onclick = () => {
    const cur = readSettings();
    $('addrList').insertAdjacentHTML('beforeend', addressBlock({}, cur.addresses.length, cur.addresses.length === 0));
  };
  $('addrList').onclick = (ev) => { if (ev.target.matches('[data-del]')) ev.target.closest('.addr').remove(); };
  $('clearAll').onclick = () => {
    const nl = S.batches.length;
    const np = S.passengers.length;
    openDialog('Clear all customer data?',
      `<p>All ${plural(nl, 'list')} and ${plural(np, 'passenger')} are removed from this app. This cannot be undone.</p><p class="muted">Saved addresses, presets and settings stay. Unsaved changes to the settings are discarded.</p>`,
      '<span class="spacer"></span><button id="clrNo">Cancel</button><button class="primary danger-fill" id="clrYes">Clear everything</button>');
    $('clrNo').onclick = () => $('dialog').close();
    $('clrYes').onclick = async () => {
      await window.api.clearAll();
      $('dialog').close();
      goHome();
      toast('All lists and passengers have been cleared.');
    };
  };
  $('setCancel').onclick = () => $('dialog').close();
  $('setSave').onclick = async () => {
    const cur = readSettings();
    // Give new addresses an id here so the default choice can point at one.
    cur.addresses.forEach((a) => { if (!a.id) a.id = `a${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`; });
    const def = cur.addresses.find((a) => a.isDefault);
    cur.defaults.addressId = def ? def.id : '';
    await window.api.saveSettings(cur);
    $('dialog').close();
    toast('Saved.');
  };
}

// ---------- start ----------
(async () => {
  meta = await window.api.meta();
  S = await window.api.state();
  window.api.onState((s) => { S = s; render(); });
  render();
})();
