// Filler for https://airsuvidha.civilaviation.gov.in/  (Air Suvidha health declaration)
// The form has four pages. Page 1 ends with an OTP that the operator requests and types.
// Pages 2 and 3 are filled when they appear, and "Continue" is pressed between pages when a
// page has nothing left to fix. The last page (consent and Submit) is never touched.
(() => {
  const { sleep, norm, blank, waitFor, setNative, blur, bestMatch, dmy, digits } = AK;

  const byId = (id) => document.getElementById(id);
  const labelOf = (input) => {
    const l = input.closest('label') || (input.id && document.querySelector(`label[for="${CSS.escape(input.id)}"]`));
    return (l ? l.innerText : input.parentElement ? input.parentElement.innerText : '').trim();
  };
  const firstLine = (s) => norm(String(s).split('\n')[0]);
  const isNone = (v) => /^(none|no|nil|n\/a|na|none of above|none of the above)$/i.test(String(v ?? '').trim());

  // Searchable drop-down used for airport, airline and some step-2 fields.
  async function pick(run, label, input, value, opts = {}) {
    if (blank(value)) { if (opts.required) run.manual(label, 'No value in the sheet'); return false; }
    if (!input) { run.add(label, value, 'missing', 'Field not found on the page'); return false; }
    await waitFor(() => !input.disabled, 25000);
    const wrap = input.closest('.searchable-select') || input.parentElement;
    const options = () => [...wrap.querySelectorAll('[role=option]')];
    const open = async () => {
      input.focus();
      setNative(input, '');
      if (!options().length) { setNative(input, String(value).trim().slice(0, 2)); await sleep(350); }
      if (!options().length) { input.click(); await sleep(350); }
      // The list may still be on its way from the site.
      return waitFor(() => { if (options().length) return options(); if (input.value) setNative(input, ''); return null; }, 20000, 400);
    };
    let opt = await open();
    let hit = opt && bestMatch(opt.map((o) => ({ text: o.innerText, o })), value);
    if (!hit) {
      // The typed letters may have filtered the list; look at the full list once.
      setNative(input, '');
      await sleep(350);
      opt = options();
      hit = opt.length ? bestMatch(opt.map((o) => ({ text: o.innerText, o })), value) : null;
    }
    if (!hit) {
      if (opts.other) {
        const other = options().find((o) => norm(o.innerText) === 'OTHER');
        if (other) {
          other.click();
          await sleep(400);
          const free = await waitFor(() => byId(opts.other), 3000);
          run.add(label, 'Other', 'pending', '', () => ({ actual: input.value, ok: norm(input.value) === 'OTHER' }));
          await run.text(`${label} (typed)`, free, value);
          return true;
        }
      }
      setNative(input, '');
      blur(input);
      run.add(label, value, 'mismatch', 'No matching option in the list');
      return false;
    }
    const text = hit.o.innerText.trim();
    hit.o.click();
    await sleep(400);
    run.add(label, text, 'pending', '', () => ({ actual: input.value, ok: norm(input.value) === norm(text) }));
    return true;
  }

  // Handles a field whose control type we cannot know in advance (steps behind the OTP).
  async function auto(run, label, el, value, opts = {}) {
    if (el && el.tagName === 'SELECT') return run.select(label, el, value, opts);
    if (el && el.getAttribute('role') === 'combobox') return pick(run, label, el, value, opts);
    return run.text(label, el, value, opts);
  }

  async function dateField(run, label, el, iso, opts = {}) {
    const ok = await run.text(label, el, dmy(iso, '-'), opts);
    if (ok && el) {
      const native = el.parentElement && el.parentElement.parentElement
        ? el.parentElement.parentElement.querySelector('input[type=date]') : null;
      if (native && ((native.min && iso < native.min) || (native.max && iso > native.max))) {
        const item = run.items.find((x) => x.label === label);
        item.check = () => ({ actual: el.value, ok: false });
        item.note = `Outside the dates the form accepts (${dmy(native.min, '-')} to ${dmy(native.max, '-')})`;
      }
    }
    return ok;
  }

  const EBOLA = ['NONE', 'DR CONGO DRC', 'UGANDA', 'SOUTH SUDAN', 'KENYA'];
  const ebolaBoxes = (root) => [...root.querySelectorAll('input[type=checkbox]')]
    .map((b) => ({ b, n: firstLine(labelOf(b)) }))
    .filter((x) => EBOLA.includes(x.n));

  // The block of one family member: the nearest container around its name box that
  // also holds that member's own Ebola boxes.
  const memberBlock = (n) => {
    let el = byId(`cx${n}n`);
    while (el && el !== document.body && !ebolaBoxes(el).length) el = el.parentElement;
    return el && el !== document.body ? el : null;
  };
  const inMember = (box) => { for (let n = 1; n <= 4; n++) { const b = byId(`cx${n}n`) && memberBlock(n); if (b && b.contains(box)) return true; } return false; };

  // Family application: up to 4 people besides the main passenger.
  async function familyMembers(run, list) {
    let n = 1; // the block on the form this person goes into
    for (let i = 0; i < Math.min(list.length, 4); i++) {
      const m = list[i];
      const label = `Family member ${i + 1}`;
      for (let attempt = 0; attempt < 4 && !byId(`cx${n}n`); attempt++) {
        const add = await waitFor(() => { const b = byId('btn-add-copax'); return b && !b.disabled ? b : null; }, 3000);
        if (!add) break;
        add.click();
        await waitFor(() => byId(`cx${n}n`), 5000);
      }
      if (!byId(`cx${n}n`)) { run.add(`${label}: ${m.fullName}`, m.passportNo, 'missing', 'The form did not add another family member. Add this person by hand.'); continue; }
      await run.text(`${label}: full name`, byId(`cx${n}n`), m.fullName, { required: true });
      await run.text(`${label}: passport number`, byId(`cx${n}p`), m.passportNo, { required: true });
      await run.select(`${label}: nationality`, byId(`cx${n}nat`), m.nationality, { required: true, waitOptions: 20000 });
      const sex = { M: 'Male', F: 'Female', O: 'Other' }[String(m.gender || '').trim().toUpperCase()[0]] || m.gender;
      await run.select(`${label}: gender`, byId(`cx${n}sex`), sex, { required: true });
      await run.text(`${label}: age`, byId(`cx${n}age`), m.age, { required: true });
      await run.text(`${label}: seat`, byId(`cx${n}seat`), m.seat);
      const block = memberBlock(n);
      const elabel = `${label}: Ebola countries`;
      if (blank(m.ebolaCountries)) run.manual(elabel, 'No answer in the sheet. Select the countries or "None".');
      else if (!block) run.add(elabel, m.ebolaCountries, 'missing', 'Options not found on the page');
      else if (isNone(m.ebolaCountries)) await run.radio(elabel, ebolaBoxes(block).find((x) => x.n === 'NONE').b, 'None');
      else run.manual(elabel, `Sheet says "${m.ebolaCountries}". Select the countries and enter the visit dates by hand.`);
      n += 1;
    }
    const names = () => [byId('f-name'), ...[1, 2, 3, 4].map((k) => byId(`cx${k}n`))].filter((el) => el && el.value.trim()).length;
    run.add('People on this form', String(list.length + 1), 'pending', '', () => ({ actual: String(names()), ok: names() === list.length + 1 }));
    if (list.length > 4) run.add('More family members', `${list.length - 4} more`, 'mismatch', 'The form takes 4 family members. Fill a separate form for the rest.');
  }

  async function ebola(run, value) {
    const label = 'Ebola-affected countries (last 21 days)';
    const find = () => ebolaBoxes(document.querySelector('main') || document).filter((x) => !inMember(x.b));
    const boxes = blank(value) ? find() : (await waitFor(() => { const f = find(); return f.length ? f : null; }, 25000)) || [];
    if (blank(value)) { run.manual(label, 'No answer in the sheet. Select the countries or "None".'); return; }
    if (!boxes.length) { run.add(label, value, 'missing', 'Options not found on the page'); return; }
    if (isNone(value)) { await run.radio(label, boxes.find((x) => x.n === 'NONE').b, 'None'); return; }
    run.manual(label, `Sheet says "${value}". Select the countries and enter the visit dates by hand.`);
  }

  async function isdCode(run, label, button, code) {
    const want = '+' + digits(code);
    if (blank(code)) { run.manual(label, 'No value in the sheet. The form shows +91 (India) until you choose the right code.'); return; }
    if (!button) { run.add(label, want, 'missing', 'Field not found on the page'); return; }
    const shown = () => (button.querySelector('.mobile-isd-select__code') || button).innerText.trim().split('\n')[0];
    const choose = async () => {
      if (shown() === want) return;
      button.click();
      const opts = await waitFor(() => {
        const o = [...button.parentElement.querySelectorAll('[role=option]')];
        return o.length ? o : null;
      }, 3000);
      const hit = opts && opts.find((o) => o.innerText.replace(/\s+/g, ' ').trim().endsWith(' ' + want));
      if (hit) { hit.click(); await sleep(300); } else if (button.getAttribute('aria-expanded') === 'true') button.click();
    };
    await choose();
    run.add(label, want, 'pending', '', () => ({ actual: shown(), ok: shown() === want })).redo = choose;
  }

  // Until the site's country list arrives, the nationality box offers India alone.
  const countriesLoaded = () => byId('f-nat') && AK.realOptions(byId('f-nat')).length > 5;

  async function step1(p, run) {
    const radioByLabel = (name, text) =>
      [...document.querySelectorAll(`main input[type=radio][name="${name}"]`)].find((r) => firstLine(labelOf(r)) === text);

    // The site fetches its country lists after the page appears; wait for them.
    await waitFor(countriesLoaded, 15000);
    const family = (p.members || []).length > 0;
    if (family) await run.radio('Travelling as', byId('travel-mode-family'), 'Family');
    else await run.radio('Travelling as', byId('travel-mode-individual'), 'Individual');
    await run.text('Full name', byId('f-name'), p.fullName, { required: true });
    const sex = { M: 'Male', F: 'Female', O: 'Other' }[String(p.gender || '').trim().toUpperCase()[0]] || p.gender;
    await run.select('Gender', byId('f-sex'), sex, { required: true });
    await run.text('Age', byId('f-age'), p.age, { required: true });
    await run.select('Nationality', byId('f-nat'), p.nationality, { required: true, waitOptions: 20000 });
    await run.text('Passport number', byId('f-pass'), p.passportNo, { required: true });
    await ebola(run, p.ebolaCountries);
    if (family) await familyMembers(run, p.members);

    if (blank(p.journey) || /direct/i.test(p.journey)) {
      await run.radio('Journey to India', byId('journey-direct-india'), 'Direct to India');
    } else {
      run.manual('Journey to India', `Sheet says "${p.journey}". Select the transit option and enter the stopovers by hand.`);
    }
    await run.select('First country of boarding', byId('f-first-point'), p.boardingCountry, { required: true, waitOptions: 20000 });
    await dateField(run, 'Date of departure', byId('f-first-point-date'), p.departureDate, { required: true });
    await run.text('Airport of first boarding', byId('f-boarding-airport'), p.boardingAirport, { required: true });

    const gotAirport = await pick(run, 'Arrival airport in India', byId('f-dest'), p.arrivalAirport, { required: true });
    if (gotAirport) {
      await sleep(500);
      const gotAirline = await pick(run, 'Airline', byId('f-airline'), p.airline, { required: true, other: 'f-airline-other' });
      const flight = String(p.flightNo || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (blank(flight)) {
        run.manual('Flight number', 'No value in the sheet');
      } else if (gotAirline) {
        const sel = byId('f-flight-select');
        await waitFor(() => (sel && !sel.disabled && AK.realOptions(sel).length) || byId('f-flight'), 15000);
        const listed = sel && [...sel.options].find((o) => o.value.toUpperCase().replace(/[^A-Z0-9]/g, '') === flight);
        if (listed) {
          await run.select('Flight number', sel, listed.value);
        } else if (sel && [...sel.options].some((o) => o.value === 'Other')) {
          await run.select('Flight number', sel, 'Other');
          const free = await waitFor(() => byId('f-flight'), 3000);
          await run.text('Flight number (typed)', free, flight, { note: 'Not in the airline list, typed under Other' });
        } else {
          await run.text('Flight number', byId('f-flight'), flight);
        }
      } else {
        run.add('Flight number', flight, 'mismatch', 'Needs the airline to be selected first');
      }
    } else {
      if (!blank(p.airline)) run.add('Airline', p.airline, 'mismatch', 'Needs the arrival airport to be selected first');
      if (!blank(p.flightNo)) run.add('Flight number', p.flightNo, 'mismatch', 'Needs the arrival airport to be selected first');
    }
    await run.text('Seat number', byId('f-seat'), p.seat);

    if (await dateField(run, 'Arrival date', byId('f-arrival-date'), p.arrivalDate, { required: true })) await sleep(400);
    const time = byId('f-arrival-time');
    if (blank(p.arrivalTime)) run.manual('Arrival time (IST)', 'No value in the sheet');
    else if (time && [...time.options].some((o) => o.value === p.arrivalTime)) await run.select('Arrival time (IST)', time, p.arrivalTime);
    else run.add('Arrival time (IST)', p.arrivalTime, 'mismatch', 'Not offered by the form. It lists 15-minute steps and no times already past.');

    // The form drops the onward-travel and places-to-visit sections when no
    // Ebola-affected country is declared, so they are only filled when present.
    await sleep(400);
    const onwardShown = document.querySelector('main input[type=radio][name="travelType"]');
    if (!onwardShown) {
      // not asked
    } else if (blank(p.onwardTravel) || isNone(p.onwardTravel)) {
      await run.radio('Onward travel', radioByLabel('travelType', 'NONE'), 'None');
    } else {
      run.manual('Onward travel', `Sheet says "${p.onwardTravel}". Select it and enter the details by hand.`);
    }

    const vState = byId('visit-state-0');
    if (!vState) {
      // not asked
    } else if (await run.select('Place to visit: state', vState, p.addrState, { required: true })) {
      await run.select('Place to visit: district', byId('visit-district-0'), p.addrDistrict, { required: true, waitOptions: 20000 });
    } else if (!blank(p.addrDistrict)) {
      run.add('Place to visit: district', p.addrDistrict, 'mismatch', 'Needs the state to be selected first');
    }
    if (vState) {
      await dateField(run, 'Visit from', byId('visit-from-0'), p.stayFrom || p.arrivalDate, { required: true });
      await dateField(run, 'Visit until', byId('visit-to-0'), p.stayTo, { required: true });
    }

    await run.text('Email', byId('f-email-step1'), p.email, { required: true });
    await isdCode(run, 'Mobile country code', byId('f-mobile-isd-step1'), p.mobileCode);
    await run.text('Mobile number', byId('f-mobile-num-step1'), digits(p.mobile), { required: true });
    run.manual('OTP', 'Press Send OTP and type the code that arrives by email. The app does not do this. Once the code is accepted it moves on to the next page by itself.', true);
  }

  const VISA = {
    PILGRIMAGE: 'Tourist Visa', TOURIST: 'Tourist Visa', BUSINESS: 'Business Visa', MEDICAL: 'Medical Visa', CONFERENCE: 'Conference Visa',
    RESEARCH: 'Research Visa', STUDY: 'Student Visa', STUDENT: 'Student Visa', EMPLOYMENT: 'Employment Visa',
    'OFFICIAL DIPLOMATIC': 'Diplomat Visa / UN Diplomat Visa / Official',
  };

  async function step2(p, run) {
    const indian = byId('f-house');
    if (indian) {
      await run.text('House / building', indian, p.addrLine1, { required: true });
      await run.text('Street / area', byId('f-street'), p.addrLine2);
      if (await auto(run, 'Address state', byId('f-state'), p.addrState, { required: true })) {
        await auto(run, 'Address district', byId('f-district'), p.addrDistrict, { required: true, waitOptions: 20000 });
      }
      await run.text('PIN code', byId('f-pin'), digits(p.addrPin), { required: true });
    } else {
      const visa = p.visaType || VISA[norm(p.purpose)] || '';
      await run.select('Visa type', byId('f-visa'), visa, { required: true });
      await run.select('Stay type', byId('f-stay-type'), p.stayType, { required: true });
      await sleep(300);
      await run.text('Hotel / house name or number', byId('f-hotel-num'), p.addrLine1, { required: true });
      await run.text('Street / area', byId('f-hotel-street'), p.addrLine2);
      if (await auto(run, 'Stay state', byId('f-hotel-state'), p.addrState, { required: true })) {
        await auto(run, 'Stay district', byId('f-hotel-district'), p.addrDistrict, { required: true, waitOptions: 20000 });
      }
      await run.text('PIN code', byId('f-pin-f'), digits(p.addrPin), { required: true });
      await run.text('Permanent home address', byId('f-homeaddr'), p.homeAddress, { required: true });
    }
    run.shared(p, [['purpose', 'Purpose'], ['addrLine1', 'Stay address'], ['homeAddress', 'Home address']]);
    run.manual('Messenger / alternate contact', 'Choose the messaging app option on the page if it is asked.', true);
  }

  async function step3(p, run) {
    const block = byId('health-declaration-block');
    const exposureLabel = 'Contact / exposure history';
    if (blank(p.exposure)) run.manual(exposureLabel, 'No answer in the sheet.');
    else if (isNone(p.exposure)) {
      const no = [...block.querySelectorAll('input[type=radio]')].find((r) => firstLine(labelOf(r)) === 'NO' || /^no$/i.test(r.value));
      await run.radio(exposureLabel, no, 'No');
    } else run.manual(exposureLabel, `Sheet says "${p.exposure}". Answer it by hand.`);

    const symptomLabel = 'Current symptoms';
    if (blank(p.symptoms)) run.manual(symptomLabel, 'No answer in the sheet.');
    else if (isNone(p.symptoms)) await run.radio(symptomLabel, block.querySelector('input[name="sym"][value="none"]'), 'None');
    else run.manual(symptomLabel, `Sheet says "${p.symptoms}". Select the symptoms by hand.`);
    if ((p.members || []).length) {
      run.manual('Family members\' health answers', `This page was answered for ${p.fullName}. If it asks the same questions for each family member, answer those by hand.`);
    }
  }

  // The "Continue to ..." button that moves to the next page of the form. The final
  // button on the last page has the class "submit" and different wording, so it can
  // never be returned here.
  const continueButton = () => [...document.querySelectorAll('button.btn.primary[type=submit]')].find((b) =>
    !b.disabled && !b.classList.contains('submit') && /^continue to\b/i.test(b.innerText.trim()) && !/submit/i.test(b.innerText));

  const otpVerified = () => { const s = byId('otp-status'); return !!(s && s.classList.contains('ok')); };

  AK.fillers.airsuvidha = {
    title: 'Air Suvidha',
    footer: 'Nothing has been submitted. Request and type the OTP. The app moves through the pages and stops on the last one. Review it, tick the consent boxes and submit yourself.',
    continueButton,
    ready: countriesLoaded,
    steps: [
      { key: 'step1', name: 'Personal and travel', present: () => byId('f-name') && byId('f-dest'), fill: step1, advance: otpVerified },
      { key: 'step2', name: 'Address and contact', present: () => byId('f-visa') || byId('f-house'), fill: step2, advance: () => true },
      { key: 'step3', name: 'Health declaration', present: () => byId('health-declaration-block') && document.querySelector('input[name="sym"]'), fill: step3, advance: () => true },
    ],
  };
})();
