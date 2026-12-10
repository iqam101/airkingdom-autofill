// Runs a fill job on this page and reports the double-check result to the background worker.
(() => {
  if (globalThis.AK_RUNNER) return;
  globalThis.AK_RUNNER = true;

  const site = location.hostname.includes('airsuvidha') ? 'airsuvidha' : 'earrival';
  const filler = AK.fillers[site];
  let current = null; // { job, run, done:Set, token }

  const send = (msg) => { try { chrome.runtime.sendMessage(msg).catch(() => {}); } catch { /* extension reloaded */ } };

  function publish(state) {
    const summary = state.run.verify();
    const p = state.job.passenger;
    AK.panel(`${filler.title}: ${p.fullName || p.passportNo || ''}`, summary, filler.footer);
    send({ type: 'report', jobId: state.job.jobId, site, summary });
    return summary;
  }

  async function fillPresentSteps(state) {
    let filled = false;
    for (const step of filler.steps) {
      if (state.done.has(step.key)) continue;
      let here = false;
      try { here = !!step.present(); } catch { here = false; }
      if (!here) continue;
      state.done.add(step.key);
      const before = new Set(state.run.items.map((i) => i.label));
      try {
        await step.fill(state.job.passenger, state.run);
      } catch (e) {
        state.run.add(`${filler.title} ${step.key}`, '', 'missing', `Filling stopped: ${e && e.message ? e.message : e}`);
      }
      state.labels[step.key] = new Set(state.run.items.map((i) => i.label).filter((l) => !before.has(l)));
      state.advance = step.advance && filler.continueButton ? step : null;
      await AK.sleep(400);
      filled = true;
    }
    return filled;
  }

  // Presses the page's own "Continue" button once the filled page is ready and has
  // nothing left to fix. It is pressed at most once per page and never on the last page.
  async function tryAdvance(state) {
    const step = state.advance;
    if (!step) return false;
    let ready = false;
    try { ready = !!step.advance() && !!step.present(); } catch { ready = false; }
    if (!ready) return false;
    state.advance = null;
    const label = `Next page after "${step.name}"`;
    state.run.verify();
    const mine = state.labels[step.key] || new Set();
    const open = state.run.items.filter((i) => mine.has(i.label) &&
      (i.status === 'mismatch' || i.status === 'missing' || (i.status === 'manual' && !i.optional)));
    if (open.length) {
      state.run.manual(label, 'Continue was not pressed, because this page still has details that need attention. Complete them and press Continue yourself.', true);
      return true;
    }
    const button = filler.continueButton();
    if (!button) {
      state.run.manual(label, 'The Continue button was not found. Press it yourself.', true);
      return true;
    }
    button.click();
    const next = filler.steps[filler.steps.indexOf(step) + 1];
    const moved = await AK.waitFor(() => !step.present() || (next && next.present()), 8000, 250);
    if (!moved) state.run.manual(label, 'Continue was pressed but the page did not move on. Check the messages on the page, then press Continue yourself.', true);
    return true;
  }

  async function start(job) {
    const state = { job, run: new AK.Run(site), done: new Set(), labels: {}, advance: null, token: Symbol('job') };
    current = state;
    AK.panel(`${filler.title}: filling`, null, 'Please wait. Do not type in the form until this finishes.');

    const first = await AK.waitFor(() => { try { return filler.steps[0].present(); } catch { return null; } }, 20000, 250);
    if (current !== state) return null;
    if (!first) {
      state.run.add(filler.title, '', 'missing', 'The form did not load. Reload the page, then use Fill this tab in the extension.');
      return publish(state);
    }
    await fillPresentSteps(state);
    if (current !== state) return null;
    const summary = publish(state);

    // Later steps (Air Suvidha after the OTP) are filled when they appear, and the
    // page's Continue button is pressed between them.
    if (filler.steps.length > state.done.size || state.advance) {
      const timer = setInterval(async () => {
        if (current !== state || state.busy) { if (current !== state) clearInterval(timer); return; }
        state.busy = true;
        try {
          const filled = await fillPresentSteps(state);
          const advanced = await tryAdvance(state);
          if (current === state && (filled || advanced)) publish(state);
        } finally { state.busy = false; }
        if (state.done.size === filler.steps.length && !state.advance) clearInterval(timer);
      }, 1000);
    }
    return summary;
  }

  chrome.runtime.onMessage.addListener((msg, _sender, respond) => {
    if (msg && msg.type === 'fill' && msg.job && msg.job.site === site) {
      start(msg.job).then((summary) => respond({ ok: true, summary })).catch((e) => respond({ ok: false, error: String(e) }));
      return true;
    }
    if (msg && msg.type === 'ping') { respond({ ok: true, site }); return false; }
    return false;
  });

  send({ type: 'pageReady', site });
})();
