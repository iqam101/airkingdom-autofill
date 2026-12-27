// Shared helpers for the form fillers. Nothing in here ever clicks a submit button.
(() => {
  if (globalThis.AK) return;

  // The form tabs run with background throttling switched off, so plain timers keep
  // their pace even when the window is covered or minimised.
  const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

  const norm = (s) =>
    String(s ?? '')
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toUpperCase()
      .replace(/&/g, ' AND ')
      .replace(/[^A-Z0-9]+/g, ' ')
      .trim();

  const blank = (v) => v === undefined || v === null || String(v).trim() === '';

  async function waitFor(fn, timeout = 8000, step = 150) {
    const end = Date.now() + timeout;
    for (;;) {
      let v;
      try { v = fn(); } catch { v = null; }
      if (v) return v;
      if (Date.now() > end) return null;
      await sleep(step);
    }
  }

  // Sets a value the way React-controlled inputs need it: native setter, then events.
  function setNative(el, value) {
    const proto =
      el.tagName === 'SELECT' ? HTMLSelectElement.prototype
      : el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function blur(el) {
    el.dispatchEvent(new FocusEvent('blur'));
    el.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  }

  // Names that the two portals spell differently. Each group is one place.
  const ALIASES = [
    ['RUSSIA', 'RUSSIAN FEDERATION'],
    ['CHINA', 'CHINA CHINA'],
    ['HONG KONG', 'CHINA SAR HONGKONG'],
    ['MACAU', 'MACAO', 'CHINA SAR MACAU'],
    ['SOUTH KOREA', 'REPUBLIC OF KOREA', 'KOREA SOUTH'],
    ['NORTH KOREA', 'DEMOCRATIC PEOPLE S REPUBLIC OF KOREA'],
    ['UNITED STATES', 'UNITED STATES OF AMERICA', 'USA', 'US'],
    ['UNITED KINGDOM', 'UK', 'GREAT BRITAIN', 'BRITAIN'],
    ['UNITED ARAB EMIRATES', 'UAE'],
    ['SYRIA', 'SYRIAN ARAB REPUBLIC'],
    ['DR CONGO DRC', 'CONGO DEMOCRATIC REPUBLIC OF', 'DR CONGO', 'DRC'],
    ['CONGO', 'CONGO REPUBLIC'],
    ['NORTH MACEDONIA', 'REPUBLIC OF NORTH MACEDONIA'],
    ['TIMOR LESTE', 'EAST TIMOR DEMOCRATIC REPUBLIC OF', 'EAST TIMOR'],
    ['CABO VERDE', 'CAPE VERDE'],
    ['SAMOA', 'WEST SAMOA'],
    ['MICRONESIA', 'MICRONESIA FEDERATED STATES OF'],
    ['STATE OF PALESTINE', 'PALESTINE'],
    ['TURKEY', 'TURKIYE'],
    ['VIETNAM', 'VIET NAM'],
    ['SRI LANKA', 'SRI LANKAN', 'SRILANKA', 'LKA'],
    ['INDIA', 'INDIAN', 'IND'],
    ['PUDUCHERRY', 'PONDICHERRY'],
    ['ODISHA', 'ORISSA'],
    ['DELHI', 'NEW DELHI', 'NCT OF DELHI'],
    ['TIRUCHIRAPALLI', 'TIRUCHIRAPPALLI', 'TRICHY'],
    ['BANGALORE', 'BENGALURU'],
    ['COCHIN', 'KOCHI'],
    ['TRIVANDRUM', 'THIRUVANANTHAPURAM'],
    ['CALICUT', 'KOZHIKODE'],
    ['MANGLURU', 'MANGALORE', 'MANGALURU'],
    ['KANNIYAKUMARI', 'KANYAKUMARI'],
    ['THOOTHUKKUDI', 'THOOTHUKUDI', 'TUTICORIN'],
    ['VILUPPURAM', 'VILLUPURAM'],
    ['KANCHEEPURAM', 'KANCHIPURAM'],
    ['THIRUVALLUR', 'TIRUVALLUR'],
    ['THIRUVARUR', 'TIRUVARUR'],
    ['THE NILGIRIS', 'NILGIRIS'],
    ['TIRUPATHUR', 'TIRUPATTUR'],
    ['SIVAGANGA', 'SIVAGANGAI'],
    ['PONDICHERRY', 'PUDUCHERRY'],
  ];

  function distance(a, b) {
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) {
      for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    return d[a.length][b.length];
  }

  function variants(text) {
    const n = norm(text);
    const out = new Set([n]);
    for (const group of ALIASES) if (group.includes(n)) group.forEach((g) => out.add(g));
    return [...out];
  }

  // Picks the best match for `wanted` among { text } candidates. Exact first,
  // then known aliases, then a unique partial match. Ambiguity returns null.
  function bestMatch(candidates, wanted) {
    const want = variants(wanted);
    const items = candidates.map((c) => ({ c, n: norm(c.text) })).filter((x) => x.n);
    let hit = items.find((x) => x.n === want[0]);
    if (hit) return hit.c;
    hit = items.find((x) => want.includes(x.n));
    if (hit) return hit.c;
    const partial = items.filter((x) => want.some((w) => w.length >= 3 && (x.n.startsWith(w + ' ') || x.n.endsWith(' ' + w))));
    if (partial.length === 1) return partial[0].c;
    const loose = items.filter((x) => want.some((w) => w.length >= 4 && x.n.includes(w)));
    if (loose.length === 1) return loose[0].c;
    // One or two letters apart, for place names spelled two ways (Tiruchirapalli, Tiruchirappalli).
    if (want[0].length >= 7) {
      const near = items.map((x) => ({ x, k: distance(x.n, want[0]) })).filter((y) => y.k <= 2).sort((a, b) => a.k - b.k);
      const best = near.filter((y) => y.k === (near[0] && near[0].k));
      if (best.length && new Set(best.map((y) => y.x.c.o || y.x.c)).size === 1) return best[0].x.c;
    }
    return null;
  }

  const realOptions = (sel) => [...sel.options].filter((o) => o.value !== '' && o.value !== '0' && !/^-*\s*select/i.test(o.text.trim()));

  // One fill run. Collects what was done so it can be re-checked and reported.
  class Run {
    constructor(site) {
      this.site = site;
      this.items = [];
    }

    add(label, expected, status, note, check) {
      const i = this.items.findIndex((x) => x.label === label);
      const item = { label, expected: blank(expected) ? '' : String(expected), status, note: note || '', check };
      if (i >= 0) this.items[i] = item; else this.items.push(item);
      return item;
    }

    // `optional` marks a reminder that does not hold back moving to the next page.
    manual(label, note, optional) { this.add(label, '', 'manual', note).optional = !!optional; }

    // Details the form asks only once, for everybody on it, are taken from the main
    // passenger. Says so when somebody else on the form has a different answer.
    shared(p, details) {
      for (const [key, label] of details) {
        const differ = (p.members || []).filter((m) => !blank(m[key]) && norm(m[key]) !== norm(p[key]));
        if (differ.length) {
          this.manual(`${label}: one answer for everyone`, `The form asks this once, so ${p.fullName}'s answer was used. Different in the sheet for: ${differ.map((m) => `${m.fullName} (${m[key]})`).join(', ')}.`);
        }
      }
    }

    async text(label, el, value, opts = {}) {
      if (blank(value)) { if (opts.required) this.manual(label, 'No value in the sheet'); return false; }
      if (!el) { this.add(label, value, 'missing', 'Field not found on the page'); return false; }
      let v = String(value).trim();
      if (el.maxLength > 0 && v.length > el.maxLength) {
        this.add(label, v, 'mismatch', `Longer than the ${el.maxLength} characters the form allows`);
        return false;
      }
      el.focus();
      setNative(el, v);
      blur(el);
      await sleep(60);
      this.add(label, v, 'pending', opts.note, () => ({ actual: el.value, ok: el.isConnected && norm(el.value) === norm(v) }))
        .redo = async () => { if (el.isConnected) { setNative(el, v); blur(el); await sleep(120); } };
      return true;
    }

    async select(label, sel, value, opts = {}) {
      if (blank(value)) { if (opts.required) this.manual(label, 'No value in the sheet'); return false; }
      if (!sel) { this.add(label, value, 'missing', 'Field not found on the page'); return false; }
      // The sites load their lists after the page appears, so wait for the wanted entry itself.
      const find = () => {
        const list = realOptions(sel);
        return bestMatch(list.map((o) => ({ text: o.text, o })).concat(list.map((o) => ({ text: o.value, o }))), value);
      };
      const hit = await waitFor(() => !sel.disabled && find(), opts.waitOptions || 1500);
      const options = realOptions(sel);
      if (!hit) {
        this.add(label, value, 'mismatch', options.length ? 'No matching option in the list' : 'The list did not load');
        return false;
      }
      sel.focus();
      setNative(sel, hit.o.value);
      blur(sel);
      await sleep(80);
      const wantValue = hit.o.value;
      const wantText = hit.o.text.trim();
      this.add(label, wantText, 'pending', opts.note, () => ({
        actual: sel.selectedOptions[0] ? sel.selectedOptions[0].text.trim() : '',
        ok: sel.isConnected && sel.value === wantValue,
      })).redo = async () => { if (sel.isConnected && [...sel.options].some((o) => o.value === wantValue)) { setNative(sel, wantValue); blur(sel); await sleep(250); } };
      return true;
    }

    async radio(label, input, shownAs) {
      if (!input) { this.add(label, shownAs, 'missing', 'Option not found on the page'); return false; }
      if (!input.checked) input.click();
      await sleep(80);
      this.add(label, shownAs, 'pending', '', () => ({ actual: input.checked ? shownAs : 'not selected', ok: input.checked }));
      return true;
    }

    // Looks at the page again after it has settled and types anything it dropped once more.
    // Goes in form order, as a state has to be right before its district can be.
    async repair() {
      for (let round = 0; round < 3; round++) {
        await sleep(500);
        let again = 0;
        for (const it of this.items) {
          if (!it.redo || !it.check) continue;
          let ok = false;
          try { ok = it.check().ok; } catch { /* field gone */ }
          if (!ok) { await it.redo(); again += 1; }
        }
        if (!again) return;
      }
    }

    // Re-reads every field from the page after all filling is finished.
    verify() {
      for (const it of this.items) {
        if (!it.check) continue;
        let r;
        try { r = it.check(); } catch { r = { actual: '', ok: false }; }
        it.actual = r.actual;
        it.status = r.ok ? 'ok' : 'mismatch';
        if (!r.ok && !it.note) it.note = 'The page shows a different value';
      }
      return this.summary();
    }

    summary() {
      const plain = this.items.map(({ label, expected, actual, status, note }) => ({ label, expected, actual: actual ?? '', status, note }));
      const count = (s) => plain.filter((x) => x.status === s).length;
      return {
        site: this.site,
        items: plain,
        ok: count('ok'),
        problems: count('mismatch') + count('missing'),
        manual: count('manual'),
      };
    }
  }

  // Small status panel on the page so the operator sees what was checked.
  function panel(title, summary, footer) {
    let host = document.getElementById('ak-autofill-panel');
    if (host) host.remove();
    host = document.createElement('div');
    host.id = 'ak-autofill-panel';
    const root = host.attachShadow({ mode: 'open' });
    const issues = summary ? summary.items.filter((i) => i.status !== 'ok') : [];
    const css = `
      :host{all:initial}
      .box{position:fixed;right:16px;bottom:16px;z-index:2147483647;width:340px;max-height:70vh;display:flex;flex-direction:column;
        font:13px/1.45 "Segoe UI",system-ui,sans-serif;color:#1b2433;background:#fff;border:1px solid #c9d1de;border-radius:8px;
        box-shadow:0 8px 28px rgba(16,32,64,.22)}
      .head{display:flex;align-items:center;justify-content:space-between;padding:10px 12px;background:#16325c;color:#fff;border-radius:8px 8px 0 0;font-weight:600}
      .head button{all:unset;cursor:pointer;padding:0 6px;font-size:16px;line-height:1}
      .body{padding:10px 12px;overflow:auto}
      .line{margin:0 0 8px}
      .ok{color:#17663a;font-weight:600}.bad{color:#a4281f;font-weight:600}.warn{color:#8a5a00;font-weight:600}
      ul{margin:6px 0 8px;padding:0;list-style:none}
      li{padding:6px 0;border-top:1px solid #e6eaf0}
      li b{display:block}
      .muted{color:#5a6577}
      .foot{padding:9px 12px;border-top:1px solid #e6eaf0;background:#f5f7fa;border-radius:0 0 8px 8px;color:#1b2433}
    `;
    const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    let body = '';
    if (summary) {
      body += `<p class="line"><span class="ok">${summary.ok} checked</span>`;
      if (summary.problems) body += ` &nbsp; <span class="bad">${summary.problems} need attention</span>`;
      if (summary.manual) body += ` &nbsp; <span class="warn">${summary.manual} to fill by hand</span>`;
      body += '</p>';
      if (issues.length) {
        body += '<ul>' + issues.map((i) =>
          `<li><b class="${i.status === 'manual' ? 'warn' : 'bad'}">${esc(i.label)}</b>` +
          (i.expected ? `<span class="muted">Sheet: ${esc(i.expected)}</span><br>` : '') +
          `<span>${esc(i.note || '')}</span></li>`).join('') + '</ul>';
      }
    }
    root.innerHTML = `<style>${css}</style><div class="box"><div class="head"><span>${esc(title)}</span><button title="Hide">&times;</button></div>
      <div class="body">${body}</div><div class="foot">${esc(footer || '')}</div></div>`;
    root.querySelector('button').addEventListener('click', () => host.remove());
    document.documentElement.appendChild(host);
  }

  // 2026-12-05 -> 05/12/2026 (sep "/") or 05-12-2026 (sep "-")
  function dmy(iso, sep) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || '').trim());
    return m ? `${m[3]}${sep}${m[2]}${sep}${m[1]}` : '';
  }

  const digits = (s) => String(s ?? '').replace(/\D+/g, '');

  globalThis.AK = { sleep, norm, blank, waitFor, setNative, blur, bestMatch, realOptions, Run, panel, dmy, digits, fillers: {} };
})();
