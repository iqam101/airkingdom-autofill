// Files the two sites hand out after a form is submitted (the e-Arrival card and the Air
// Suvidha acknowledgment, one PDF per person). Works out whose file it is, names it after
// that person and puts it in the folder chosen in Settings.
const fs = require('fs');
const path = require('path');

const NAME_BY = ['both', 'name', 'passport'];
const SITE_LABEL = { earrival: 'e-Arrival Card', airsuvidha: 'Air Suvidha' };

const squash = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

// Windows does not allow some characters in a file name.
function safeName(s) {
  const out = String(s || '').replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120).replace(/[. ]+$/, '');
  return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(out) ? `${out}_` : out;
}

async function pdfText(file) {
  try {
    const { extractText } = await import('unpdf');
    const { text } = await extractText(new Uint8Array(fs.readFileSync(file)), { mergePages: true });
    return text || '';
  } catch { return ''; }
}

const byPassport = (people, text) => people.filter((p) => squash(p.passportNo).length >= 6 && text.includes(squash(p.passportNo)));
const byName = (people, text) => people.filter((p) => squash(p.fullName).length >= 6 && text.includes(squash(p.fullName)));

// people: everyone on the form. others: every passenger in the app, for a card fetched again
// by passport number. rows: the name and registration number table of the Air Suvidha page.
// Returns the people the file belongs to, or an empty list when that is not certain.
function whose({ text, original, people, others, rows }) {
  const t = squash(text);
  const file = squash(original.replace(/\.[^.]*$/, ''));
  const row = (rows || []).find((r) => squash(r.reg).length >= 4 && squash(r.reg) === file);
  if (row) {
    const hit = people.filter((p) => squash(p.fullName) === squash(row.name));
    if (hit.length === 1) return hit;
  }
  for (const list of [people, others || []]) {
    const hit = byPassport(list, `${t} ${file}`);
    // The same customer can be in two lists.
    const numbers = new Set(hit.map((p) => squash(p.passportNo)));
    if (numbers.size === 1) return [hit[0]];
    if (numbers.size > 1 && list === people) return hit;
  }
  const named = byName(people, t);
  if (named.length === 1) return named;
  return people.length === 1 ? people : [];
}

function baseName({ owners, people, site, by, original }) {
  const plain = safeName(original.replace(/\.[^.]*$/, '')) || 'File';
  const label = SITE_LABEL[site];
  const one = owners[0] || people[0];
  if (!one) return label ? `${label} - ${plain}` : plain;
  const name = safeName(one.fullName);
  const passport = safeName(one.passportNo);
  let who = by === 'name' ? name || passport : by === 'passport' ? passport || name : [name, passport].filter(Boolean).join(' - ');
  const more = (owners.length || people.length) - 1;
  if (more > 0) who += ` +${more}`;
  // Not certain whose it is: say so and keep the site's own number in the name.
  return safeName([who, label, owners.length ? '' : `check name ${plain}`].filter(Boolean).join(' - '));
}

// Moves the file in without ever replacing one that is already there.
function place(tmp, folder, base, ext) {
  fs.mkdirSync(folder, { recursive: true });
  for (let n = 1; n < 1000; n += 1) {
    const to = path.join(folder, `${base}${n > 1 ? ` (${n})` : ''}${ext}`);
    try {
      fs.copyFileSync(tmp, to, fs.constants.COPYFILE_EXCL);
      try { fs.unlinkSync(tmp); } catch { /* left behind, harmless */ }
      return to;
    } catch (e) { if (e.code !== 'EEXIST') throw e; }
  }
  throw new Error('Too many files with the same name.');
}

// folders: the chosen folder first, then the one to use when it cannot be reached.
async function saveFile({ tmp, original, site, people, others, rows, by, folders }) {
  const ext = (path.extname(original) || '.pdf').replace(/[^.\w]/g, '');
  const text = ext.toLowerCase() === '.pdf' ? await pdfText(tmp) : '';
  const owners = whose({ text, original, people, others, rows });
  const base = baseName({ owners, people, site, by: NAME_BY.includes(by) ? by : 'both', original });
  let error;
  for (const [i, folder] of folders.entries()) {
    try { return { file: place(tmp, folder, base, ext), sure: owners.length > 0, moved: i > 0, owners: owners.map((p) => p.id) }; } catch (e) { error = e; }
  }
  return { error: `Could not save ${base}${ext} (${error.message}). It is kept at ${tmp}`, sure: false };
}

function canWrite(folder) {
  const probe = path.join(folder, `.airkingdom-${process.pid}.tmp`);
  try { fs.mkdirSync(folder, { recursive: true }); fs.writeFileSync(probe, ''); fs.unlinkSync(probe); return true; } catch { return false; }
}

module.exports = { saveFile, whose, baseName, safeName, canWrite, NAME_BY };
