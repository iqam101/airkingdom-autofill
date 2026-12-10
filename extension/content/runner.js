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
      try {
        await step.fill(state.job.passenger, state.run);
      } catch (e) {
        state.run.add(`${filler.title} ${step.key}`, '', 'missing', `Filling stopped: ${e && e.message ? e.message : e}`);
      }
      await AK.sleep(400);
      filled = true;
    }
    return filled;
  }

  async function start(job) {
    const state = { job, run: new AK.Run(site), done: new Set(), token: Symbol('job') };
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

    // Later steps (Air Suvidha after the OTP) are filled when they appear.
    if (filler.steps.length > state.done.size) {
      const timer = setInterval(async () => {
        if (current !== state || state.busy) { if (current !== state) clearInterval(timer); return; }
        state.busy = true;
        try { if (await fillPresentSteps(state)) publish(state); } finally { state.busy = false; }
        if (state.done.size === filler.steps.length) clearInterval(timer);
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
