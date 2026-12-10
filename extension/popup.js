const $ = (id) => document.getElementById(id);

chrome.runtime.sendMessage({ type: 'popupState' }).then((s) => {
  $('version').textContent = `v${s.version}`;
  $('dot').classList.toggle('on', s.connected);
  $('conn').textContent = s.connected ? 'Connected to the desktop app' : 'Desktop app not running';
  $('connHelp').textContent = s.connected
    ? `${s.passengers.length} passenger${s.passengers.length === 1 ? '' : 's'} available.`
    : 'Open Airkingdom Autofill on this computer. The extension connects by itself.';

  if (!s.tab || !s.tab.site) return;
  $('fillBox').hidden = false;
  const sel = $('passenger');
  if (!s.passengers.length) {
    sel.innerHTML = '<option>No passengers yet</option>';
    $('fill').disabled = true;
    return;
  }
  for (const p of s.passengers) {
    const o = document.createElement('option');
    o.value = p.id;
    o.textContent = `${p.fullName || 'No name'} (${p.passportNo || 'no passport'})`;
    if (p.id === s.tab.assigned) o.selected = true;
    sel.appendChild(o);
  }
  $('fill').addEventListener('click', async () => {
    $('fill').disabled = true;
    $('msg').textContent = '';
    const r = await chrome.runtime.sendMessage({ type: 'popupFill', tabId: s.tab.id, site: s.tab.site, passengerId: sel.value });
    if (r && r.ok) window.close();
    else { $('msg').textContent = (r && r.error) || 'Could not fill this tab. Reload the page and try again.'; $('fill').disabled = false; }
  });
});
