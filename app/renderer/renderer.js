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

const visible = () => {
  const q = $('search').value.trim().toUpperCase();
  const hide = $('hideDone').checked;
  return S.passengers.filter((p) => (!hide || !p.done) && (!q || `${p.fullName} ${p.passportNo}`.toUpperCase().includes(q)));
};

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

function renderTable() {
  const list = visible();
  $('empty').hidden = S.passengers.length > 0;
  $('tableWrap').hidden = S.passengers.length === 0;
  $('rows').innerHTML = list.map((p) => `
    <tr data-id="${p.id}" class="${selected.has(p.id) ? 'sel' : ''} ${p.done ? 'done' : ''}">
      <td class="c-check"><input type="checkbox" data-select ${selected.has(p.id) ? 'checked' : ''} aria-label="Select"></td>
      <td class="name">${esc(p.fullName) || '<span class="muted">No name</span>'}<span class="sub">${esc(p.nationality)}</span></td>
      <td>${esc(p.passportNo)}</td>
      <td>${esc(showDate(p.arrivalDate))}<span class="sub">${esc(p.arrivalTime)}${p.arrivalAirport ? ` at ${esc(p.arrivalAirport)}` : ''}</span></td>
      <td>${esc(p.flightNo)}<span class="sub">${esc(p.airline)}</span></td>
      <td>${esc(p.addrLine1)}<span class="sub">${esc([p.addrDistrict, p.addrState].filter(Boolean).join(', '))}</span></td>
      <td>${dataCheck(p)}</td>
      <td>${siteStatus(p, 'earrival')}</td>
      <td>${siteStatus(p, 'airsuvidha')}</td>
      <td class="c-done"><input type="checkbox" data-done ${p.done ? 'checked' : ''} aria-label="Done" title="Mark as submitted"></td>
    </tr>`).join('');
  const ids = list.map((p) => p.id);
  $('selectAll').checked = ids.length > 0 && ids.every((id) => selected.has(id));
  renderBar();
}

function renderBar() {
  for (const id of [...selected]) if (!S.passengers.some((p) => p.id === id)) selected.delete(id);
  const n = selected.size;
  const sites = ['earrival', 'airsuvidha'].filter((s) => $(s === 'earrival' ? 'siteEarrival' : 'siteAirsuvidha').checked);
  const tabs = n * sites.length;
  $('selCount').textContent = n ? `${plural(n, 'passenger')} selected` : 'No passengers selected';
  $('deleteBtn').disabled = !n;
  $('runBtn').disabled = !n || !sites.length;
  $('runBtn').textContent = tabs ? `Open and fill ${plural(tabs, 'tab')}` : 'Open and fill';
  $('tripBtn').disabled = !n;
}

function renderTop() {
  const e = S.ext;
  $('extPill').classList.toggle('on', e.connected);
  $('extText').textContent = e.connected ? `Extension connected (v${e.version})` : 'Extension not connected';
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
  if (e.error) html = esc(e.error);
  else if (u.status === 'ready') { html = `Version ${esc(u.version)} has been downloaded. <button data-act="install">Restart and install</button>`; info = true; }
  else if (!e.connected) html = 'The Chrome extension is not connected. Open Chrome, or install the extension first. <button data-act="setup">Extension setup</button>';
  else if (e.note) { html = esc(e.note); info = /^Updating/.test(e.note); }
  n.hidden = !html;
  n.className = info ? 'notice info' : 'notice';
  n.innerHTML = html;
}

function render() { renderTop(); renderTable(); }

// ---------- table events ----------
$('rows').addEventListener('click', async (ev) => {
  const tr = ev.target.closest('tr');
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
  } else if (!ev.target.closest('td.c-check, td.c-done')) {
    openDrawer(p);
  }
});
$('selectAll').addEventListener('change', (ev) => {
  for (const p of visible()) { if (ev.target.checked) selected.add(p.id); else selected.delete(p.id); }
  renderTable();
});
$('search').addEventListener('input', renderTable);
$('hideDone').addEventListener('change', renderTable);
$('siteEarrival').addEventListener('change', renderBar);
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
  selected.clear();
  r.ids.forEach((id) => selected.add(id));
  renderTable();
  const notes = [];
  if (r.replaced) notes.push(`${plural(r.replaced, 'existing passenger')} updated by passport number.`);
  if (r.unknown.length) notes.push(`<b>Columns ignored:</b> ${esc(r.unknown.join(', '))}.`);
  if (r.missing.length && r.count) {
    openTrip(`Imported ${plural(r.count, 'passenger')} from ${r.file}. The sheet has passport details only.${r.replaced ? ` ${plural(r.replaced, 'existing passenger')} updated by passport number.` : ''}`);
  } else if (notes.length) openDialog(`Imported ${plural(r.count, 'passenger')} from ${r.file}`, notes.map((n) => `<p>${n}</p>`).join(''));
  else toast(`Imported ${plural(r.count, 'passenger')} from ${r.file}.`);
}
$('importBtn').addEventListener('click', () => importFile());
$('templateBtn').addEventListener('click', async () => { const r = await window.api.template(); if (r && r.error) toast(r.error, true); });
$('addBtn').addEventListener('click', () => openDrawer({ id: '', issues: [] }));
$('settingsBtn').addEventListener('click', openSettings);
$('extPill').addEventListener('click', openSetup);
$('updateBtn').addEventListener('click', () => {
  if (S.update.status === 'ready') window.api.installUpdate();
  else { askedUpdate = true; lastUpdateStatus = ''; window.api.checkUpdate(); }
});
$('notice').addEventListener('click', (ev) => {
  if (ev.target.dataset.act === 'setup') openSetup();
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
    for (const f of meta.fields.filter((x) => x.group === g)) {
      const wide = ['addrLine1', 'addrLine2', 'homeAddress', 'email'].includes(f.key);
      const d = S.defaults[f.key] || '';
      html += `<div class="field ${wide ? 'wide' : ''}"><label for="t_${f.key}">${esc(f.label)}</label>${inputFor(f, d, 't_')}${f.hint ? `<span class="hint">${esc(f.hint)}</span>` : ''}</div>`;
    }
    html += '</div></div>';
  }
  openDialog('Trip details for the selected passengers', html,
    '<span class="spacer"></span><button id="tripCancel">Cancel</button><button class="primary" id="tripApply">Apply</button>');
  const def = S.addresses.find((a) => a.id === S.defaults.addressId);
  const setAddr = (a) => { for (const k of meta.addressKeys) $(`t_${k}`).value = a[k] || ''; };
  if (def) { setAddr(def); $('tripAddr').value = def.id; }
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
    for (const f of meta.fields) if (f.group !== 'Passport') $(`t_${f.key}`).value = pr.values[f.key] || '';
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
$('runBtn').addEventListener('click', async () => {
  const sites = [];
  if ($('siteEarrival').checked) sites.push('earrival');
  if ($('siteAirsuvidha').checked) sites.push('airsuvidha');
  $('runBtn').disabled = true;
  const r = await window.api.run({ ids: [...selected], sites });
  renderBar();
  if (r.error) { toast(r.error, true); return; }
  if (r.blocked.length) {
    openDialog(`Opened ${plural(r.opened, 'tab')}`, `<p>Skipped because of errors in the data:</p><ol>${r.blocked.map((b) => `<li>${esc(b)}</li>`).join('')}</ol>`);
  } else toast(`Opening ${plural(r.opened, 'tab')} in Chrome. Each one is filled and checked in turn. Details that are missing are left for you on the form. Nothing is submitted.`);
});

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

// ---------- edit drawer ----------
function inputFor(f, value, prefix = 'f_') {
  const id = `${prefix}${f.key}`;
  const v = esc(value || '');
  if (f.type === 'date') return `<input type="date" id="${id}" value="${v}" max="2099-12-31">`;
  if (f.type === 'time') return `<input type="time" id="${id}" value="${v}" step="900">`;
  if (f.type === 'airport') return `<select id="${id}"><option value=""></option>${meta.airports.map(([c, n]) => `<option value="${c}" ${c === value ? 'selected' : ''}>${esc(n)} (${c})</option>`).join('')}</select>`;
  if (f.type === 'enum') return `<select id="${id}"><option value=""></option>${f.options.map((o) => `<option ${o === value ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
  if (f.key === 'homeAddress') return `<textarea id="${id}" rows="2" maxlength="300">${v}</textarea>`;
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
    for (const f of meta.fields.filter((x) => x.group === g)) {
      const bad = p._bad && p._bad[f.key];
      const issue = (p.issues || []).find((i) => i.field === f.key && i.level === 'error') || (p.issues || []).find((i) => i.field === f.key);
      const wide = ['fullName', 'addrLine1', 'addrLine2', 'homeAddress', 'email'].includes(f.key);
      html += `<div class="field ${wide ? 'wide' : ''} ${issue && p.id ? issue.level : ''}" data-field="${f.key}">
        <label for="f_${f.key}">${esc(f.label)}${f.required && S.defaults.strict ? ' <span class="req">*</span>' : ''}</label>
        ${inputFor(f, p[f.key])}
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
  const raw = { id: editing.id };
  for (const f of meta.fields) raw[f.key] = $(`f_${f.key}`).value;
  const id = editing.id;
  await window.api.savePassenger(raw);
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
  defaults.nameOrder = $('d_nameOrder').value;
  defaults.strict = $('d_strict').checked;
  return { addresses, defaults };
}

function openSettings() {
  const d = S.defaults;
  const label = (k) => meta.fields.find((f) => f.key === k).label;
  openDialog('Settings',
    `<p>When a row in the sheet has no stay address, the default address below is used. When it has no email or phone, the default contact details are used. This is how one address or one agency email can serve many customers.</p>
     <div class="group"><h3>Stay addresses in India</h3><div id="addrList">${S.addresses.map((a, i) => addressBlock(a, i, a.id === d.addressId)).join('')}</div>
     <button id="addAddr">Add an address</button></div>
     <div class="group"><h3>Default contact details</h3><div class="grid">
       ${meta.contactKeys.map((k) => `<div class="field ${k === 'email' ? 'wide' : ''}"><label for="d_${k}">${esc(label(k))}</label><input type="text" id="d_${k}" value="${esc(d[k] || '')}" spellcheck="false"></div>`).join('')}
     </div></div>
     <div class="group"><h3>Name order</h3><div class="field"><label for="d_nameOrder">When the sheet has Surname and Other Name columns, write the full name as</label>
       <select id="d_nameOrder"><option value="surnameFirst">Surname, then other names</option><option value="givenFirst" ${d.nameOrder === 'givenFirst' ? 'selected' : ''}>Other names, then surname</option></select>
       <span class="hint">Applies to sheets imported from now on.</span></div></div>
     <div class="group"><h3>Checks before filling</h3>
       <label class="check"><input type="checkbox" id="d_strict" ${d.strict ? 'checked' : ''}> Do not open a form while the passenger has missing or invalid details</label>
       <p class="muted">When this is off, problems are listed in the Data check column for review, the form is still opened, and anything missing is left for you to type on the page.</p></div>`,
    '<span class="spacer"></span><button id="setCancel">Cancel</button><button class="primary" id="setSave">Save</button>');
  $('addAddr').onclick = () => {
    const cur = readSettings();
    $('addrList').insertAdjacentHTML('beforeend', addressBlock({}, cur.addresses.length, cur.addresses.length === 0));
  };
  $('addrList').onclick = (ev) => { if (ev.target.matches('[data-del]')) ev.target.closest('.addr').remove(); };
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

// ---------- extension setup ----------
function openSetup() {
  const e = S.ext;
  openDialog('Extension setup',
    `<p><b>Status:</b> ${e.connected ? `connected, version ${esc(e.version)}` : 'not connected'}</p>
     <p>The extension is installed once. After that it updates by itself whenever this app updates.</p>
     <ol>
       <li>In Chrome, open <b>chrome://extensions</b></li>
       <li>Turn on <b>Developer mode</b> (top right)</li>
       <li>Press <b>Load unpacked</b> and choose this folder:</li>
     </ol>
     <div class="path"><code>${esc(e.dir)}</code><button id="copyPath">Copy</button><button id="openPath">Open folder</button></div>
     <p class="muted">Keep this app open while filling forms. Do not move or delete the folder: Chrome reads the extension from it.</p>`);
  $('copyPath').onclick = async () => { await window.api.copy(e.dir); toast('Folder path copied.'); };
  $('openPath').onclick = () => window.api.openExtFolder();
}

// ---------- start ----------
(async () => {
  meta = await window.api.meta();
  S = await window.api.state();
  window.api.onState((s) => { S = s; render(); });
  render();
})();
