// Filler for https://indianvisaonline.gov.in/earrival/  (e-Arrival Card)
// Leaves the captcha, the declaration tick box and the Submit button to the operator.
(() => {
  const { sleep, norm, blank, waitFor, setNative, bestMatch, dmy, digits } = AK;

  const byId = (id) => document.getElementById(id);
  const selects = () => [...document.querySelectorAll('select')];
  const hasOption = (sel, text) => [...sel.options].some((o) => o.text.trim() === text);

  function findFields() {
    const name = byId('name');
    if (!name) return null;
    const after = (el) => (name.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    const main = selects().filter(after);
    const state = main.find((s) => hasOption(s, 'TAMIL NADU'));
    const checkboxes = [...document.querySelectorAll('input[type=checkbox]')].filter(after);
    return {
      name,
      nationality: main.find((s) => hasOption(s, 'SRI LANKA')),
      passport: byId('passportNumber'),
      purpose: main.find((s) => hasOption(s, 'TOURIST')),
      date: [...document.querySelectorAll('input[placeholder="Select Date"]')].find(after),
      noCountry: checkboxes[0],
      countriesInput: document.querySelector('input[id^="react-select-"][id$="-input"]'),
      address: byId('indiaAddress'),
      state,
      district: state ? main[main.indexOf(state) + 1] : null,
      email: byId('email'),
      mobileCode: byId('countryCodeMbl'),
      mobile: byId('telephone'),
      emergencyCode: document.querySelector('input[name="countryCodeEmrgncyCntct"]'),
      emergency: byId('emrgncyCntct'),
    };
  }

  async function fillCountries(run, f, value) {
    const label = 'Countries visited in last 6 days';
    if (blank(value)) { run.manual(label, 'No answer in the sheet. Tick "No Country Visited" or pick the countries.'); return; }
    if (/^(none|no|nil|n\/a|na)$/i.test(String(value).trim())) {
      await run.radio(label, f.noCountry, 'No Country Visited');
      return;
    }
    if (/^yes$/i.test(String(value).trim())) { run.manual(label, 'Answered Yes without the country names. Pick the countries on the form.'); return; }
    const wanted = String(value).split(/[;\n]+|,(?! Republic)/).map((s) => s.trim()).filter(Boolean);
    const input = f.countriesInput;
    if (!input) { run.add(label, value, 'missing', 'Country picker not found on the page'); return; }
    if (f.noCountry && f.noCountry.checked) { f.noCountry.click(); await sleep(150); }
    const failed = [];
    for (const c of wanted) {
      input.focus();
      setNative(input, c.slice(0, 4));
      const opts = await waitFor(() => {
        const o = [...document.querySelectorAll('[class*="select__option"]')];
        return o.length ? o : null;
      }, 2500);
      const hit = opts && bestMatch(opts.map((o) => ({ text: o.innerText, o })), c);
      if (!hit) { failed.push(c); setNative(input, ''); continue; }
      hit.o.click();
      await sleep(200);
    }
    const chosen = () => [...document.querySelectorAll('[class*="select__multi-value__label"]')].map((e) => norm(e.innerText));
    run.add(label, wanted.join(', '), 'pending', failed.length ? `Not in the list: ${failed.join(', ')}` : '', () => {
      const got = chosen();
      const ok = failed.length === 0 && got.length === wanted.length;
      return { actual: got.join(', '), ok };
    });
  }

  async function fill(p, run) {
    const f = findFields();

    await run.text('Full name', f.name, p.fullName, { required: true });
    await run.select('Nationality', f.nationality, p.nationality, { required: true });
    await run.text('Passport number', f.passport, p.passportNo, { required: true });
    // The site's own list has no pilgrimage option.
    const pilgrim = norm(p.purpose) === 'PILGRIMAGE' && f.purpose && !bestMatch([...f.purpose.options], p.purpose);
    await run.select('Purpose', f.purpose, pilgrim ? 'TOURIST' : p.purpose, { required: true });
    if (pilgrim) run.manual('Purpose: pilgrimage', 'This form has no Pilgrimage option, so Tourist was chosen. Change it on the page if needed.', true);
    await run.text('Date of arrival', f.date, dmy(p.arrivalDate, '/'), { required: true });
    // Close the calendar that opens on the date box, so it does not cover the form.
    if (f.date) {
      f.date.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
      f.date.blur();
    }
    document.body.click();
    await fillCountries(run, f, p.countriesVisited);

    const address = [p.addrLine1, p.addrLine2, p.addrPin].filter((x) => !blank(x)).join(', ');
    await run.text('Address in India', f.address, address, { required: true });
    if (await run.select('State', f.state, p.addrState, { required: true })) {
      await waitFor(() => f.district && AK.realOptions(f.district).some((o) => !/no district/i.test(o.text)), 8000);
      await run.select('District', f.district, p.addrDistrict, { required: true });
    } else if (!blank(p.addrDistrict)) {
      run.add('District', p.addrDistrict, 'mismatch', 'Needs the state to be selected first');
    }

    await run.text('Email', f.email, p.email, { required: true });
    await run.text('Mobile country code', f.mobileCode, digits(p.mobileCode), { required: true });
    await run.text('Mobile number', f.mobile, digits(p.mobile), { required: true });
    await run.text('Emergency country code', f.emergencyCode, digits(p.emergencyCode), { required: true });
    await run.text('Emergency contact number', f.emergency, digits(p.emergency), { required: true });
    await members(run, p.members || []);
    run.shared(p, [['purpose', 'Purpose'], ['countriesVisited', 'Countries visited'], ['addrLine1', 'Address in India']]);
    run.manual('Captcha and declaration', 'Type the captcha and tick the declaration yourself.');
  }

  // Up to 5 more people on the same card ("Maximum five members can be added"). The form
  // adds a member row only after the previous one has its name and passport number, so each
  // row is filled before the next is asked for. A row that could not be completed is used
  // again for the next person, so one person with a problem does not hold back the rest.
  const MAX_MEMBERS = 5;
  async function members(run, list) {
    const all = (sel) => [...document.querySelectorAll(sel)];
    const rows = () => all('input[name="mbrName"]');
    let slot = 0;
    for (let i = 0; i < Math.min(list.length, MAX_MEMBERS); i++) {
      const m = list[i];
      const label = `Member ${i + 2}`;
      if (rows().length < slot + 1) {
        for (let attempt = 0; attempt < 2 && rows().length < slot + 1; attempt++) {
          const add = all('button').find((b) => b.innerText.trim() === 'Add Member');
          if (!add) break;
          add.click();
          await waitFor(() => rows().length >= slot + 1, 5000);
        }
      }
      if (rows().length < slot + 1) {
        run.add(`${label}: ${m.fullName}`, m.passportNo, 'missing', 'The form did not add another member row. Add this person by hand.');
        continue;
      }
      const named = await run.text(`${label}: full name`, rows()[slot], m.fullName, { required: true });
      const numbered = await run.text(`${label}: passport number`, all('input[name="mbrPassport"]')[slot], m.passportNo, { required: true });
      await run.select(`${label}: nationality`, all('select[name="mbrNationality"]')[slot], m.nationality, { required: true });
      if (named && numbered) slot += 1;
      else {
        // One line for the person instead of a line per box of a row that is reused.
        run.items = run.items.filter((x) => !x.label.startsWith(`${label}: `));
        run.add(`${label}: ${m.fullName || m.passportNo || 'unnamed'}`, '', 'mismatch', 'Not added: the name or passport number is missing or too long for the form. Add this person by hand.');
      }
    }
    if (list.length > MAX_MEMBERS) run.add('More members', `${list.length - MAX_MEMBERS} more`, 'mismatch', `The form takes ${MAX_MEMBERS} members. Fill a separate form for the rest.`);
  }

  AK.fillers.earrival = {
    title: 'e-Arrival Card',
    footer: 'Nothing has been submitted. Review the form, type the captcha, tick the declaration and press Submit yourself.',
    steps: [{ key: 'form', present: () => { const f = findFields(); return f && f.state && f.purpose; }, fill }],
  };
})();
