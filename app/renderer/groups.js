// Who goes on which form. Used by the app when it opens the forms (main.js) and by the
// window for the counts, so the two always agree.
//
// People are put on forms strictly in list order, a full form at a time. Families do not
// matter. Only a different arrival date (and, on Air Suvidha, a different flight) starts
// another form, because the form has one box for each. An empty date or flight fits anywhere.
(function (root) {
  const flightParts = (v) => /^([A-Z]{2}|[A-Z]\d|\d[A-Z])?0*(\d{1,4})$/.exec(String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, ''));
  // 6E1172, 6E 1172 and 1172 are one flight; AI1172 and 6E1172 are two.
  function sameFlight(a, b) {
    if (a === b) return true;
    const x = flightParts(a);
    const y = flightParts(b);
    return !!x && !!y && x[2] === y[2] && (!x[1] || !y[1] || x[1] === y[1]);
  }
  const same = (key, a, b) => !a || !b || a === b || (key === 'flightNo' && sameFlight(a, b));

  function groupPeople(people, keys, max) {
    const trips = [];
    for (const p of people) {
      let t = trips.find((x) => x.batchId === p.batchId && keys.every((k) => same(k, x.key[k], p[k])));
      if (!t) { t = { batchId: p.batchId, key: {}, list: [] }; trips.push(t); }
      for (const k of keys) if (!t.key[k] && p[k]) t.key[k] = p[k];
      t.list.push(p);
    }
    const out = [];
    for (const t of trips) for (let i = 0; i < t.list.length; i += max) out.push(t.list.slice(i, i + max));
    return out;
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { groupPeople };
  else root.groupPeople = groupPeople;
})(this);
