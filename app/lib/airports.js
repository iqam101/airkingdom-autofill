// Airports people board from, as [code, name, city, country]. The name is what is typed into
// Air Suvidha, which takes any text there, so an airport that is not listed can be typed too.
const BOARDING_AIRPORTS = [
  ['CMB', 'Bandaranaike International Airport', 'Colombo', 'Sri Lanka'],
  ['JAF', 'Jaffna International Airport', 'Jaffna', 'Sri Lanka'],
  ['HRI', 'Mattala Rajapaksa International Airport', 'Hambantota', 'Sri Lanka'],
  ['RML', 'Colombo International Airport Ratmalana', 'Colombo', 'Sri Lanka'],
  ['AUH', 'Zayed International Airport', 'Abu Dhabi', 'United Arab Emirates'],
  ['BKK', 'Suvarnabhumi Airport', 'Bangkok', 'Thailand'],
  ['DMK', 'Don Mueang International Airport', 'Bangkok', 'Thailand'],
  ['BAH', 'Bahrain International Airport', 'Manama', 'Bahrain'],
  ['DMM', 'King Fahd International Airport', 'Dammam', 'Saudi Arabia'],
  ['DAC', 'Hazrat Shahjalal International Airport', 'Dhaka', 'Bangladesh'],
  ['DOH', 'Hamad International Airport', 'Doha', 'Qatar'],
  ['DXB', 'Dubai International Airport', 'Dubai', 'United Arab Emirates'],
  ['HKG', 'Hong Kong International Airport', 'Hong Kong', 'Hong Kong'],
  ['JED', 'King Abdulaziz International Airport', 'Jeddah', 'Saudi Arabia'],
  ['KTM', 'Tribhuvan International Airport', 'Kathmandu', 'Nepal'],
  ['KUL', 'Kuala Lumpur International Airport', 'Kuala Lumpur', 'Malaysia'],
  ['KWI', 'Kuwait International Airport', 'Kuwait City', 'Kuwait'],
  ['LHR', 'Heathrow Airport', 'London', 'United Kingdom'],
  ['MLE', 'Velana International Airport', 'Male', 'Maldives'],
  ['MCT', 'Muscat International Airport', 'Muscat', 'Oman'],
  ['RUH', 'King Khalid International Airport', 'Riyadh', 'Saudi Arabia'],
  ['SHJ', 'Sharjah International Airport', 'Sharjah', 'United Arab Emirates'],
  ['SIN', 'Singapore Changi Airport', 'Singapore', 'Singapore'],
];
const DEFAULT_BOARDING = BOARDING_AIRPORTS[0][1];

// Short and misspelled forms people use for Bandaranaike.
const BIA = /^(BIA|KATUNAYAKE|COLOMBO|BANDARANA(I|Y|IY)A?KE?A?)( INTERNATIONAL)?( AIRPORT)?$/;
const plain = (s) => String(s || '').toUpperCase().replace(/\(.*?\)/g, ' ').replace(/[^A-Z0-9]+/g, ' ').trim();
const short = (s) => plain(s).replace(/( INTERNATIONAL)?( AIRPORT)?$/, '');

// The listed name for what was typed, or the text itself when it is some other airport.
function toBoarding(v) {
  const s = String(v ?? '').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  const n = plain(s);
  if (BIA.test(n)) return DEFAULT_BOARDING;
  const hit = BOARDING_AIRPORTS.find(([code, name]) => n === code || n === plain(name) || short(s) === short(name));
  return hit ? hit[1] : s;
}

// A default airport only suits people who board in its country, or whose country is not filled in.
function boardingFits(airport, country) {
  const hit = BOARDING_AIRPORTS.find(([, name]) => name === airport);
  return !hit || !country || plain(hit[3]) === plain(country);
}

module.exports = { BOARDING_AIRPORTS, DEFAULT_BOARDING, toBoarding, boardingFits };
