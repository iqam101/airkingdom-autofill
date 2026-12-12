// Districts as the e-Arrival Card lists them (read from the form in December 2026), and
// helpers to turn a typed district or city into the name the forms expect.
const DISTRICTS = require('./districts.json');

const norm = (s) => String(s ?? '').normalize('NFKD').toUpperCase().replace(/&/g, ' AND ').replace(/[^A-Z0-9]+/g, ' ').trim();

// App state name -> e-Arrival state name, where they differ.
const STATE_KEY = { PUDUCHERRY: 'PONDICHERRY' };

// Cities and old or local spellings -> the district on the list.
const CITY = {
  TRICHY: 'TIRUCHIRAPPALLI', TIRUCHY: 'TIRUCHIRAPPALLI', TIRUCHIRAPALLI: 'TIRUCHIRAPPALLI', SRIRANGAM: 'TIRUCHIRAPPALLI',
  MADRAS: 'CHENNAI', TAMBARAM: 'CHENGALPATTU', KOLATHUR: 'CHENNAI', 'T NAGAR': 'CHENNAI', EGMORE: 'CHENNAI', 'ANNA NAGAR': 'CHENNAI',
  KANYAKUMARI: 'KANNIYAKUMARI', NAGERCOIL: 'KANNIYAKUMARI', TUTICORIN: 'THOOTHUKKUDI', THOOTHUKUDI: 'THOOTHUKKUDI',
  OOTY: 'THE NILGIRIS', UDHAGAMANDALAM: 'THE NILGIRIS', NILGIRIS: 'THE NILGIRIS', VILLUPURAM: 'VILUPPURAM',
  KANCHIPURAM: 'KANCHEEPURAM', TIRUVALLUR: 'THIRUVALLUR', TIRUVARUR: 'THIRUVARUR', TANJORE: 'THANJAVUR', KUMBAKONAM: 'THANJAVUR',
  TIRUPUR: 'TIRUPPUR', TIRUPATTUR: 'TIRUPATHUR', SIVAGANGAI: 'SIVAGANGA', VELANKANNI: 'NAGAPATTINAM', RAMESWARAM: 'RAMANATHAPURAM',
  KODAIKANAL: 'DINDIGUL', PALANI: 'DINDIGUL', HOSUR: 'KRISHNAGIRI', CHIDAMBARAM: 'CUDDALORE', MAHABALIPURAM: 'CHENGALPATTU',
  POLLACHI: 'COIMBATORE', KARAIKUDI: 'SIVAGANGA', TIRUCHENDUR: 'THOOTHUKKUDI', PONDY: 'PONDICHERRY', PUDUCHERRY: 'PONDICHERRY',
  COCHIN: 'ERNAKULAM', KOCHI: 'ERNAKULAM', TRIVANDRUM: 'THIRUVANANTHAPURAM', CALICUT: 'KOZHIKODE', ALLEPPEY: 'ALAPPUZHA',
  QUILON: 'KOLLAM', TRICHUR: 'THRISSUR', PALGHAT: 'PALAKKAD', CANNANORE: 'KANNUR', GURUVAYUR: 'THRISSUR', MUNNAR: 'IDUKKI',
  BENGALURU: 'BENGALURU URBAN', MYSURU: 'MYSORE', MANGALORE: 'DAKSHINA KANNADA', MANGALURU: 'DAKSHINA KANNADA',
  BOMBAY: 'MUMBAI', 'NAVI MUMBAI': 'THANE', CALCUTTA: 'KOLKATA', GURGAON: 'GURUGRAM', NOIDA: 'GAUTAM BUDDHA NAGAR',
  VIZAG: 'VISAKHAPATNAM', SECUNDERABAD: 'HYDERABAD', ALLAHABAD: 'PRAYAGRAJ', BENARES: 'VARANASI', BANARAS: 'VARANASI', KASHI: 'VARANASI',
  VIJAYAWADA: 'NTR', TIRUPATHI: 'TIRUPATI', NELLORE: 'SPS NELLORE', DELHI: 'NEW DELHI', PANAJI: 'NORTH GOA', MARGAO: 'SOUTH GOA',
  'AMRITSAR CITY': 'AMRITSAR', BHUBANESHWAR: 'KHORDHA', BHUBANESWAR: 'KHORDHA', 'PURI JAGANNATH': 'PURI', 'GAYA JI': 'GAYA', 'BODH GAYA': 'GAYA',
};

const stateKey = (state) => { const n = norm(state); const k = STATE_KEY[n] || n; return DISTRICTS[k] ? k : ''; };
const districtsOf = (state) => DISTRICTS[stateKey(state)] || [];

function distance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return d[a.length][b.length];
}

// Returns the district on the e-Arrival list for this state, or '' when it cannot be told.
function matchDistrict(state, value) {
  const list = districtsOf(state);
  const n = norm(value).replace(/\s+(DISTRICT|DIST|CITY|URBAN AREA)$/, '');
  if (!list.length || !n) return '';
  const exact = list.find((d) => norm(d) === n);
  if (exact) return exact;
  const alias = CITY[n] && list.find((d) => d === CITY[n]);
  if (alias) return alias;
  const squeeze = (s) => norm(s).replace(/\s/g, '');
  const tight = list.filter((d) => squeeze(d) === n.replace(/\s/g, ''));
  if (tight.length === 1) return tight[0];
  const around = list.filter((d) => norm(d).startsWith(`${n} `) || norm(d).endsWith(` ${n}`));
  if (around.length === 1) return around[0];
  if (n.length >= 6) {
    const near = list.map((d) => ({ d, k: distance(norm(d), n) })).filter((x) => x.k <= 2).sort((a, b) => a.k - b.k);
    if (near.length && (near.length === 1 || near[0].k < near[1].k)) return near[0].d;
  }
  return '';
}

// Lists for the edit screens: the app's own state names, each with its districts.
function districtLists(states) {
  const out = {};
  for (const s of states) out[s] = districtsOf(s);
  return out;
}

module.exports = { matchDistrict, districtsOf, districtLists };
