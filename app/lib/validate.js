// Cleans raw values into one canonical shape and checks a passenger before any form is opened.
const { FIELDS, AIRPORTS, STATES } = require('./fields');
const { toBoarding } = require('./airports');
const { COUNTRIES } = require('./countries');
const { matchDistrict, districtsOf } = require('./places');

// International dialling codes, used to split "+94 77 123 4567" into code and number.
const CALLING_CODES = new Set(('1 7 20 27 30 31 32 33 34 36 39 40 41 43 44 45 46 47 48 49 51 52 53 54 55 56 57 58 60 61 62 63 64 65 66 81 82 84 86 90 91 92 93 94 95 98 '
  + '211 212 213 216 218 220 221 222 223 224 225 226 227 228 229 230 231 232 233 234 235 236 237 238 239 240 241 242 243 244 245 246 248 249 250 251 252 253 254 255 256 257 258 260 261 262 263 264 265 266 267 268 269 '
  + '290 291 297 298 299 350 351 352 353 354 355 356 357 358 359 370 371 372 373 374 375 376 377 378 380 381 382 383 385 386 387 389 420 421 423 '
  + '500 501 502 503 504 505 506 507 508 509 590 591 592 593 594 595 596 597 598 599 670 672 673 674 675 676 677 678 679 680 681 682 683 685 686 687 688 689 690 691 692 '
  + '850 852 853 855 856 880 886 960 961 962 963 964 965 966 967 968 970 971 972 973 974 975 976 977 992 993 994 995 996 998').split(' '));

// A phone number typed with its country code, or with the local leading 0, is split so the
// code goes in the code box and the number alone in the number box.
// `hints` are codes the number is likely to carry (the passenger's own country). They are
// only used to recognise a code typed at the start of a long number without "+" or "00",
// which is what Excel leaves when it stores +94771234567 as a number.
function splitPhone(codeRaw, numRaw, hints = []) {
  const codeText = phoneText(codeRaw);
  let code = codeText.replace(/\D/g, '').replace(/^0+/, '') || codeOf(codeText);
  let raw = phoneText(numRaw);
  // Two numbers in one cell: the first one is used.
  const first = raw.split(/\s*(?:\/|,|;|\n|&|\||\bor\b|\band\b)\s*/i)[0];
  if (first !== raw && first.replace(/\D/g, '').length >= 7) raw = first;
  if (raw.replace(/\D/g, '').length > 15) raw = (/^\+?[\d-]{7,15}(?=\s)/.exec(raw) || [raw])[0];
  let num = raw.replace(/\D/g, '');
  if (!num) return { code, num };
  const intl = /^\D*\+/.test(raw) ? num : /^00/.test(num) ? num.slice(2) : '';
  if (intl) {
    const found = [3, 2, 1].map((n) => intl.slice(0, n)).find((c) => CALLING_CODES.has(c));
    if (code && intl.startsWith(code)) num = intl.slice(code.length);
    else if (found) { code = found; num = intl.slice(found.length); } // the number's own code wins
    else num = intl;
  } else if (code && num.startsWith(code) && num.length - code.length >= 9) {
    num = num.slice(code.length);
  } else if (!code && !num.startsWith('0') && num.length >= 11) {
    const hint = hints.find((h) => h && num.startsWith(h) && num.length - h.length >= 7);
    if (hint) { code = hint; num = num.slice(hint.length); }
  }
  if (!code) code = localCode(num, hints);
  if (code && code !== '39' && /^0\d{6,}$/.test(num)) num = num.slice(1);
  return { code, num };
}

// The country code of a number written the way it is dialled at home. Sri Lankan numbers
// have 9 digits after the 0 and Indian mobiles have 10 starting with 6 to 9, so the two
// cannot be mixed up. Anything else is only recognised by its leading 0.
function localCode(num, hints) {
  const home = hints[0] || '94'; // the office's own country when nothing else is known
  if ((hints.includes('94') || home === '94') && /^0?[1-9]\d{8}$/.test(num) && (home === '94' || /^0?7/.test(num))) return '94';
  if ((home === '94' || home === '91') && /^0?[6-9]\d{9}$/.test(num)) return '91';
  return hints[0] && home !== '94' && home !== '91' && /^0[1-9]\d{6,}$/.test(num) ? home : '';
}

// Excel can hand a number over as 94771234567.0 or 9.4771234567E+10.
function phoneText(v) {
  const s = String(v ?? '').trim();
  if (/^\d+\.0+$/.test(s)) return s.replace(/\.0+$/, '');
  if (/^\d(\.\d+)?E\+?\d+$/i.test(s)) return phoneLost(s) ? '' : Number(s).toFixed(0);
  return s;
}
// 9.47712E+10 has lost its last digits, so the real number cannot be known.
function phoneLost(v) {
  const m = /^\d(?:\.(\d+))?E\+?(\d+)$/i.exec(String(v ?? '').trim());
  return !!m && (m[1] || '').length < +m[2] - 1;
}

// Calling codes, to read a code written as a country name and for the hints above.
function codeOf(country) {
  if (!country) return '';
  const name = toCountry(country).value;
  const hit = COUNTRIES.find((c) => c[0] === name);
  return hit ? hit[1] : OTHER_NAMES[norm(name)] || '';
}
const OTHER_NAMES = { 'UNITED STATES OF AMERICA': '1', USA: '1', US: '1', UK: '44', UAE: '971' };
const phoneHints = (p) => [...new Set([p.nationality, p.boardingCountry].map(codeOf).filter(Boolean))];

const norm = (s) => String(s ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
const squash = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const pad = (n) => String(n).padStart(2, '0');
const MONTHS = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, SEPT: 9, OCT: 10, NOV: 11, DEC: 12 };

function validYmd(y, m, d) {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d ? `${y}-${pad(m)}-${pad(d)}` : null;
}

// Accepts Excel dates and day-first text (05/12/2026, 05-12-2026, 5 Dec 2026, 2026-12-05).
// Returns { value: 'YYYY-MM-DD' } or { value: '', bad: original }.
function toDate(v) {
  if (v === null || v === undefined || v === '') return { value: '' };
  if (v instanceof Date && !isNaN(v)) return { value: `${v.getUTCFullYear()}-${pad(v.getUTCMonth() + 1)}-${pad(v.getUTCDate())}` };
  if (typeof v === 'number' && v > 20000 && v < 80000) {
    const dt = new Date(Math.round((v - 25569) * 86400000));
    return { value: `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}` };
  }
  const s = squash(v);
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s);
  let out = m ? validYmd(+m[1], +m[2], +m[3]) : null;
  if (!out) { m = /^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4})$/.exec(s); if (m) out = validYmd(+m[3], +m[2], +m[1]); }
  if (!out) {
    m = /^(\d{1,2})[-/ ]?([A-Za-z]{3,9})[-/ ,]*(\d{4})$/.exec(s);
    const mon = m ? MONTHS[m[2].slice(0, 4).toUpperCase()] || MONTHS[m[2].slice(0, 3).toUpperCase()] : null;
    if (mon) out = validYmd(+m[3], mon, +m[1]);
  }
  return out ? { value: out } : { value: '', bad: s };
}

function toTime(v) {
  if (v === null || v === undefined || v === '') return { value: '' };
  if (v instanceof Date && !isNaN(v)) return { value: `${pad(v.getUTCHours())}:${pad(v.getUTCMinutes())}` };
  if (typeof v === 'number' && v >= 0 && v < 1) {
    const mins = Math.round(v * 1440);
    return { value: `${pad(Math.floor(mins / 60) % 24)}:${pad(mins % 60)}` };
  }
  const s = squash(v).toUpperCase();
  const m = /^(\d{1,2})[:.]?(\d{2})?\s*(AM|PM)?$/.exec(s.replace(/\s*HRS?$/, ''));
  if (!m) return { value: '', bad: s };
  let h = +m[1];
  const min = +(m[2] || 0);
  if (m[3] === 'PM' && h < 12) h += 12;
  if (m[3] === 'AM' && h === 12) h = 0;
  return h < 24 && min < 60 ? { value: `${pad(h)}:${pad(min)}` } : { value: '', bad: s };
}

function toAirport(v) {
  const s = squash(v);
  if (!s) return { value: '' };
  const n = norm(s);
  const code = (/\(([A-Za-z]{3})\)/.exec(s) || [])[1];
  const hit = AIRPORTS.find(([c, name]) => c === n || (code && c === code.toUpperCase()) || norm(name) === n)
    || AIRPORTS.find(([, name]) => n.startsWith(norm(name)) || norm(name).startsWith(n));
  return hit ? { value: hit[0] } : { value: '', bad: s };
}

function toEnum(v, options) {
  const s = squash(v);
  if (!s) return { value: '' };
  const n = norm(s);
  const tight = (x) => norm(x).replace(/ /g, '');
  const hit = options.find((o) => norm(o) === n) || options.find((o) => tight(o) === tight(s))
    || options.find((o) => norm(o).startsWith(n) || n.startsWith(norm(o)));
  return hit ? { value: hit } : { value: '', bad: s };
}

// Sheets often give the nationality as an adjective. The forms list countries.
const DEMONYMS = {
  'SRI LANKAN': 'Sri Lanka', SRILANKAN: 'Sri Lanka', INDIAN: 'India', MALDIVIAN: 'Maldives', BANGLADESHI: 'Bangladesh', PAKISTANI: 'Pakistan',
  NEPALESE: 'Nepal', NEPALI: 'Nepal', BRITISH: 'United Kingdom', AMERICAN: 'United States', AUSTRALIAN: 'Australia', CANADIAN: 'Canada',
  GERMAN: 'Germany', FRENCH: 'France', ITALIAN: 'Italy', SWISS: 'Switzerland', DUTCH: 'Netherlands', NORWEGIAN: 'Norway', SWEDISH: 'Sweden',
  DANISH: 'Denmark', MALAYSIAN: 'Malaysia', SINGAPOREAN: 'Singapore', CHINESE: 'China', JAPANESE: 'Japan', THAI: 'Thailand', EMIRATI: 'United Arab Emirates',
  'NEW ZEALANDER': 'New Zealand', 'SOUTH AFRICAN': 'South Africa', RUSSIAN: 'Russia', QATARI: 'Qatar', SAUDI: 'Saudi Arabia', KUWAITI: 'Kuwait', OMANI: 'Oman',
};

// Any usual way of writing a country becomes the name the lists use. Text that is not
// recognised is kept, so it can be seen and corrected.
const SRI_LANKA = /^(SL|LK|LKA|CEYLON|SRI? ?LANK?[AE]N?|SRI ?LANKAN? (MOOR|TAMIL|MUSLIM|SINHALA|SINHALESE)|SHRI ?LANKAN?|DEMOCRATIC SOCIALIST REPUBLIC OF SRI ?LANKA)$/;
function toCountry(v) {
  const s = squash(v);
  if (!s) return { value: '' };
  const n = norm(s.replace(/\(.*?\)/g, ' ')) || norm(s);
  if (SRI_LANKA.test(n)) return { value: 'Sri Lanka' };
  const hit = COUNTRIES.find(([name]) => norm(name) === norm(s)) || COUNTRIES.find(([name]) => norm(name) === n);
  return { value: hit ? hit[0] : DEMONYMS[n] || s };
}

// Sheets spell the purpose in many ways ("Piligrimage", "Hajj", "Tourism").
function toPurpose(v, options) {
  const n = norm(v);
  if (/^P[IE]+L.*[GJ]|HAJJ?\b|UMRAH?\b|ZIY?ARA|RELIGIOUS|TEMPLE/.test(n)) return { value: 'PILGRIMAGE' };
  if (/^(TOUR|TOURISM|TOURISTIC|HOLIDAYS?|VACATION|LEISURE|SIGHT ?SEEING)\b/.test(n)) return { value: 'TOURIST' };
  return toEnum(v, options);
}

// "None", "Nil" and the like all mean No. Anything else, such as country names, is kept.
function toYesNo(v) {
  const s = squash(v);
  if (/^(none|no|n|nil|n\/a|na|false|none of (the )?above)$/i.test(s)) return { value: 'No' };
  if (/^(yes|y|true)$/i.test(s)) return { value: 'Yes' };
  return { value: s };
}

const GENDER = { M: 'Male', MALE: 'Male', F: 'Female', FEMALE: 'Female', O: 'Other', OTHER: 'Other', X: 'Other' };

// Turns one raw record (from Excel or the edit form) into canonical values.
// Anything that could not be understood is kept in `_bad` so it is reported, never guessed.
function clean(raw) {
  const out = { _bad: {} };
  for (const f of FIELDS) {
    const v = raw[f.key];
    let r;
    if (f.type === 'date') r = toDate(v);
    else if (f.type === 'time') r = toTime(v);
    else if (f.type === 'airport') r = toAirport(v);
    else if (f.type === 'boarding') r = { value: toBoarding(v) };
    else if (f.key === 'gender') { const s = squash(v); r = !s ? { value: '' } : GENDER[norm(s)] ? { value: GENDER[norm(s)] } : { value: '', bad: s }; }
    else if (f.key === 'addrState') r = toEnum(String(v ?? '').replace(/pondicherry/i, 'Puducherry').replace(/orissa/i, 'Odisha'), STATES);
    else if (f.key === 'purpose') r = toPurpose(v, f.options);
    else if (f.type === 'country') r = toCountry(v);
    else if (f.type === 'enum') r = toEnum(v, f.options);
    else if (f.type === 'yesno') r = toYesNo(v);
    else r = { value: squash(v) };
    let val = r.value;
    if (f.upper) val = val.toUpperCase();
    if (f.key === 'passportNo' || f.key === 'flightNo' || f.key === 'seat') val = val.replace(/[^A-Z0-9]/g, '');
    if (['mobileCode', 'emergencyCode', 'addrPin'].includes(f.key)) val = val.replace(/\D/g, '');
    if (['mobile', 'emergency'].includes(f.key)) val = val.replace(/[^\d]/g, '');
    if (f.key === 'email') val = val.toLowerCase();
    out[f.key] = val;
    if (r.bad) out._bad[f.key] = r.bad;
  }
  for (const [c, n] of [['mobileCode', 'mobile'], ['emergencyCode', 'emergency']]) {
    const s = splitPhone(raw[c], raw[n], phoneHints(out));
    out[c] = s.code;
    out[n] = s.num;
    if (phoneLost(raw[n])) out._bad[n] = String(raw[n]).trim();
  }
  return tidy(out);
}

// Settles values that depend on each other once a record is complete: the phone code and
// number, and the district for the state. Safe to run again on stored passengers.
function tidy(p) {
  for (const [c, n] of [['mobileCode', 'mobile'], ['emergencyCode', 'emergency']]) {
    if (!p[n]) { if (p[c]) p[c] = String(p[c]).replace(/^0+/, ''); continue; }
    const s = splitPhone(p[c], p[n], phoneHints(p));
    p[c] = s.code;
    p[n] = s.num;
  }
  if (p.addrState && p.addrDistrict) p.addrDistrict = matchDistrict(p.addrState, p.addrDistrict) || p.addrDistrict;
  return p;
}

const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const addDays = (iso, n) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const show = (iso) => iso.split('-').reverse().join('/');

function ageOn(dob, onDate) {
  if (!dob || !onDate) return '';
  const [by, bm, bd] = dob.split('-').map(Number);
  const [y, m, d] = onDate.split('-').map(Number);
  let age = y - by;
  if (m < bm || (m === bm && d < bd)) age -= 1;
  return age >= 0 && age < 130 ? String(age) : '';
}

// Returns [{ field, level: 'error'|'warning', site, message }]
function validate(p, all = []) {
  const issues = [];
  const add = (field, level, message, site) => issues.push({ field, level, message, site: site || (FIELDS.find((f) => f.key === field) || {}).site || 'both' });
  const today = todayIso();

  for (const f of FIELDS) {
    const bad = p._bad && p._bad[f.key];
    if (bad) add(f.key, 'error', `"${bad}" is not a valid ${f.label.toLowerCase()}`);
    else if (f.required && !p[f.key]) add(f.key, 'error', `${f.label} is missing`);
    else if (f.declaration && !p[f.key]) add(f.key, 'warning', `${f.label} is empty, so it will be left for you to answer on the form`);
  }

  if (p.fullName && !/^[A-Z][A-Z .'-]*$/.test(p.fullName)) add('fullName', 'warning', 'Name has characters other than letters. Check it against the passport');
  if (p.fullName && p.fullName.split(' ').length < 2) add('fullName', 'warning', 'Name is a single word. Check it against the passport');
  if (p.passportNo && !/^[A-Z0-9]{6,12}$/.test(p.passportNo)) add('passportNo', 'error', 'Passport number should be 6 to 12 letters and digits');
  if (p.passportNo && all.filter((o) => o.passportNo === p.passportNo).length > 1) add('passportNo', 'warning', 'Another passenger in the list has the same passport number');

  if (p.dob) {
    if (p.dob > today) add('dob', 'error', 'Date of birth is in the future');
    else if (p.dob < '1900-01-01') add('dob', 'error', 'Date of birth is too far in the past');
  }
  if (p.passportExpiry) {
    const ref = p.arrivalDate && p.arrivalDate > today ? p.arrivalDate : today;
    if (p.passportExpiry < ref) add('passportExpiry', 'error', `Passport expires on ${show(p.passportExpiry)}, before the arrival`);
    else if (p.passportExpiry < addDays(ref, 180)) add('passportExpiry', 'warning', `Passport expires on ${show(p.passportExpiry)}, less than 6 months after arrival`);
  }
  if (p.arrivalDate) {
    if (p.arrivalDate < today) add('arrivalDate', 'error', 'Arrival date has already passed');
    else if (p.arrivalDate > addDays(today, 3)) add('arrivalDate', 'warning', `Air Suvidha only accepts forms within 72 hours of arrival. Fill it from ${show(addDays(p.arrivalDate, -3))}`, 'airsuvidha');
  }
  if (p.departureDate && p.arrivalDate) {
    if (p.departureDate > p.arrivalDate) add('departureDate', 'error', 'Departure date is after the arrival date');
    else if (p.departureDate < addDays(p.arrivalDate, -3)) add('departureDate', 'warning', 'Departure is more than 3 days before arrival. Check the dates');
  }
  if (p.arrivalTime && +p.arrivalTime.slice(3) % 15 !== 0) add('arrivalTime', 'warning', 'Air Suvidha lists arrival times in 15-minute steps. Choose the nearest one on the form');
  const from = p.stayFrom || p.arrivalDate;
  if (p.stayFrom && p.arrivalDate && p.stayFrom < p.arrivalDate) add('stayFrom', 'error', 'Stay starts before the arrival date');
  if (p.stayTo && from && p.stayTo < from) add('stayTo', 'error', 'Stay ends before it starts');

  if (p.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(p.email)) add('email', 'error', 'Email address is not valid');
  if (p.mobileCode && !/^\d{1,4}$/.test(p.mobileCode)) add('mobileCode', 'error', 'Country code should be 1 to 4 digits');
  if (p.mobile && !/^\d{6,15}$/.test(p.mobile)) add('mobile', 'error', 'Mobile number should be 6 to 15 digits');
  if (p.mobile && !p.mobileCode && p.mobile.length >= 11) add('mobile', 'warning', 'The mobile number looks as if it starts with a country code. Type it with a + in front (+94 77...) or put the code in Mobile Country Code');
  if (p.mobileCode === '91' && p.mobile && !/^[6-9]\d{9}$/.test(p.mobile)) add('mobile', 'error', 'Indian mobile numbers have 10 digits and start with 6, 7, 8 or 9');
  for (const [c, n] of [['mobileCode', 'mobile'], ['emergencyCode', 'emergency']]) {
    if (p[c] === '94' && p[n] && !/^[1-9]\d{8}$/.test(p[n])) add(n, 'warning', 'Sri Lankan numbers have 9 digits after +94. Check this number');
  }
  if (p.emergency && !/^\d{6,15}$/.test(p.emergency)) add('emergency', 'error', 'Emergency number should be 6 to 15 digits');
  if (p.addrState && p.addrDistrict && districtsOf(p.addrState).length && !matchDistrict(p.addrState, p.addrDistrict)) {
    add('addrDistrict', 'warning', `"${p.addrDistrict}" is not a district of ${p.addrState} on the forms. Choose one from the list, for example the district the town is in`);
  }
  if (p.addrPin && !/^[1-9]\d{5}$/.test(p.addrPin)) add('addrPin', 'error', 'Indian PIN codes have 6 digits');
  if (p.homeAddress && p.homeAddress.length < 10) add('homeAddress', 'error', 'Home address is too short. Air Suvidha needs at least 10 characters');
  if (p.seat && p.seat.length > 4) add('seat', 'error', 'Seat number is at most 4 characters');
  if (p.flightNo && !/^[A-Z0-9]{2}\d{1,4}[A-Z]?$/.test(p.flightNo)) add('flightNo', 'warning', 'Flight number looks unusual. Check it against the ticket');

  return issues;
}

// Reads the two machine-readable lines of a passport and checks their check digits.
function parseMrz(text) {
  const lines = String(text || '').toUpperCase().split(/\r?\n/).map((l) => l.replace(/\s+/g, '')).filter((l) => l.length >= 40);
  if (lines.length < 2) return { error: 'Paste both lines from the bottom of the passport page (44 characters each).' };
  const [l1, l2] = [lines[lines.length - 2].padEnd(44, '<'), lines[lines.length - 1].padEnd(44, '<')];
  const val = (c) => (c === '<' ? 0 : c >= '0' && c <= '9' ? +c : c.charCodeAt(0) - 55);
  const check = (s) => String([...s].reduce((sum, c, i) => sum + val(c) * [7, 3, 1][i % 3], 0) % 10);
  const [surname, given] = l1.slice(5).split('<<');
  const number = l2.slice(0, 9);
  const dob = l2.slice(13, 19);
  const failed = [];
  if (check(number) !== l2[9]) failed.push('passport number');
  if (check(dob) !== l2[19]) failed.push('date of birth');
  const yy = +dob.slice(0, 2);
  const year = yy > new Date().getFullYear() % 100 ? 1900 + yy : 2000 + yy;
  return {
    failed,
    surname: (surname || '').replace(/</g, ' ').trim(),
    given: (given || '').replace(/</g, ' ').trim(),
    passportNo: number.replace(/</g, ''),
    countryCode: l2.slice(10, 13).replace(/</g, ''),
    dob: validYmd(year, +dob.slice(2, 4), +dob.slice(4, 6)) || '',
    gender: { M: 'Male', F: 'Female' }[l2[20]] || 'Other',
  };
}

module.exports = { clean, tidy, splitPhone, validate, ageOn, parseMrz, norm, toDate, toTime, toAirport, todayIso };
