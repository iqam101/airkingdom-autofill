// Tab strip of the forms window.
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let S = { tabs: [], activeId: null };

function look(t) {
  if (t.state === 'queued') return ['', 'Waiting to fill'];
  if (t.state === 'opening') return ['busy', t.loading ? 'Loading' : 'Opening'];
  if (t.state === 'filling') return ['busy', 'Filling'];
  if (t.state === 'error') return ['bad', t.error || 'Could not fill'];
  if (t.state === 'reloaded') return ['', 'Page reloaded, not filled. Use Fill again.'];
  if (t.state === 'free') return ['', t.title];
  const s = t.summary;
  if (!s) return ['ok', 'Filled'];
  if (s.problems) return ['bad', `${s.problems} need attention, ${s.manual} by hand`];
  if (s.manual) return ['warn', `${s.ok} checked, ${s.manual} by hand`];
  return ['ok', `${s.ok} checked`];
}

// What happened to the files the site handed out after the form was submitted.
function filesNote(a) {
  const files = a.files || [];
  const bad = files.find((f) => f.state === 'failed');
  if (bad) return ['bad', esc(bad.error)];
  if (files.some((f) => f.state === 'saving')) return ['wait', 'Saving the file from the site.'];
  const unsure = files.find((f) => !f.sure);
  if (unsure) return ['bad', `Saved, but the app could not tell whose file this is. Open it and rename it: ${esc(unsure.name)}`];
  const moved = files.some((f) => f.moved) ? ' The folder from Settings could not be reached, so the Downloads folder was used.' : '';
  const folder = files[files.length - 1].folder;
  return [moved ? 'bad' : '', `<b>${files.length === 1 ? 'Saved' : `${files.length} files saved`}</b> in <button class="where" data-folder title="Open this folder">${esc(folder)}</button>: ${files.map((f) => esc(f.name)).join(', ')}.${moved}`];
}

// What the operator should do on the form that is on screen.
function guide(a) {
  if (!a) return ['', ''];
  if (a.files && a.files.length) return filesNote(a);
  if (a.reviewed) return ['', `<b>${esc(a.passenger)}</b>: marked as done.`];
  if (!a.siteKey) return ['', 'A page opened from a form. Close it when you are finished.'];
  if (['opening', 'queued', 'filling'].includes(a.state)) return ['wait', `Filling <b>${esc(a.site)}</b> for <b>${esc(a.passenger)}</b>. Please wait, and do not type in the form yet.`];
  if (a.state === 'error') return ['bad', `${esc(a.error || 'Could not fill this form.')} Press Fill again, or fill it by hand.`];
  if (a.state === 'reloaded') return ['bad', 'The page reloaded, so the filled details are gone. Press Fill again.'];
  const fix = a.summary && a.summary.problems ? ` First fix the ${a.summary.problems} details listed in the box on the form.` : '';
  if (a.siteKey === 'earrival') return ['', `<b>${esc(a.passenger)}</b>:${fix} Check the form, type the captcha, tick the declaration and press Submit. Then press Next customer.`];
  return ['', `<b>${esc(a.passenger)}</b>:${fix} Press Send OTP and type the code from the email. The next pages fill by themselves. On the last page tick the consent boxes and press Submit. Then press Next customer.`];
}

function render() {
  $('tabs').innerHTML = S.tabs.map((t) => {
    let [cls, note] = look(t);
    if (t.reviewed) { cls = 'done'; note = 'Done'; }
    const name = t.passenger || t.title || 'Page';
    const sub = t.site || '';
    return `<div class="tab ${t.id === S.activeId ? 'active' : ''} ${t.reviewed ? 'done' : ''}" role="tab" aria-selected="${t.id === S.activeId}" data-id="${t.id}" title="${esc(`${name}${sub ? `\n${sub}` : ''}\n${note}`)}">
      <span class="dot ${cls}"></span>
      <span class="text"><span class="name">${esc(name)}</span><span class="site">${esc(sub ? `${sub} - ${note}` : note)}</span></span>
      <button class="x" data-close="${t.id}" title="Close tab (Ctrl+W)" aria-label="Close tab">&times;</button>
    </div>`;
  }).join('');
  const a = S.tabs.find((t) => t.id === S.activeId);
  $('back').disabled = !a || !a.canBack;
  $('reload').disabled = !a;
  $('refill').disabled = !a || !a.canRefill;

  const forms = S.tabs.filter((t) => t.siteKey);
  const left = S.tabs.filter((t) => !t.reviewed);
  const [cls, say] = left.length ? guide(a) : ['', 'All forms are done. You can close this window.'];
  $('guide').className = `guide ${cls}`;
  $('say').innerHTML = say;
  $('say').title = $('say').textContent;
  const pos = forms.indexOf(a);
  $('step').textContent = pos >= 0 ? `Form ${pos + 1} of ${forms.length}` : `${forms.length} forms`;
  $('step').hidden = !forms.length;
  const others = left.filter((t) => t !== a).length;
  $('next').disabled = !a || a.reviewed;
  $('folder').hidden = !a || !(a.files || []).some((f) => f.state === 'saved');
  $('next').textContent = others ? 'Next customer' : 'Finish';
  const el = document.querySelector('.tab.active');
  if (el) el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

$('tabs').addEventListener('click', (e) => {
  const close = e.target.closest('[data-close]');
  if (close) { window.bar.act('close', Number(close.dataset.close)); return; }
  const tab = e.target.closest('.tab');
  if (tab) window.bar.act('select', Number(tab.dataset.id));
});
$('tabs').addEventListener('auxclick', (e) => {
  const tab = e.target.closest('.tab');
  if (tab && e.button === 1) window.bar.act('close', Number(tab.dataset.id));
});
$('back').addEventListener('click', () => window.bar.act('back'));
$('reload').addEventListener('click', () => window.bar.act('reload'));
$('refill').addEventListener('click', () => window.bar.act('refill'));
$('say').addEventListener('click', (e) => { if (e.target.closest('[data-folder]')) window.bar.act('folder'); });
$('folder').addEventListener('click', () => window.bar.act('folder'));
$('next').addEventListener('click', () => window.bar.act('next'));

window.bar.onState((s) => { S = s; render(); });
window.bar.state().then((s) => { if (s) { S = s; render(); } });
