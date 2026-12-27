// Preload for the form tabs. It runs in its own isolated world, apart from the site's
// scripts, and only does anything on the two form sites. It never submits a form.
const { ipcRenderer } = require('electron');

function siteOf(loc) {
  if (loc.protocol !== 'https:') return null;
  if (loc.hostname === 'airsuvidha.civilaviation.gov.in') return 'airsuvidha';
  if (loc.hostname === 'indianvisaonline.gov.in' && /^\/earrival(\/|$)/i.test(loc.pathname)) return 'earrival';
  return null;
}

const site = siteOf(window.location);

if (site) {
  globalThis.AKHost = {
    site,
    send: (msg) => ipcRenderer.send('form:event', msg),
    onFill: (fn) => ipcRenderer.on('form:fill', (_e, job) => fn(job)),
  };

  const startUp = () => {
    require('./common.js');
    if (site === 'airsuvidha') require('./airsuvidha.js'); else require('./earrival.js');
    require('./runner.js');
  };
  // Starts as soon as the page's own script has run. The runner then waits for the form and
  // its lists, so a slow picture or font does not hold anything up.
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startUp, { once: true });
  else startUp();
}
