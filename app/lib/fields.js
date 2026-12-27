// One definition of every passenger field. Used by the Excel import, the template,
// validation and the edit form, so they can never disagree.

const PURPOSES = ['PILGRIMAGE', 'TOURIST', 'BUSINESS', 'MEDICAL', 'AYUSH', 'CONFERENCE', 'RESEARCH', 'STUDY', 'EMPLOYMENT', 'OFFICIAL/DIPLOMATIC', 'OTHER'];

const VISA_TYPES = ['Tourist Visa', 'Medical Visa', 'Medical Attendant Visa', 'Business Visa', 'Employment Visa', 'Student Visa',
  'Research Visa', 'Conference Visa', 'Journalist Visa', 'Diplomat Visa / UN Diplomat Visa / Official', 'Miscellaneous Visa', 'Transit Visa', 'Others'];

const STAY_TYPES = ['Hotel', 'Hostel', 'Guest House / Lodge', 'Service Apartment', 'Hospital / Medical Facility',
  "Relative's / Friend's Residence", 'Embassy / Consulate Compound', 'Other'];

const STATES = ['Andaman and Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chandigarh', 'Chhattisgarh',
  'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir', 'Jharkhand',
  'Karnataka', 'Kerala', 'Ladakh', 'Lakshadweep', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha',
  'Puducherry', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttarakhand', 'Uttar Pradesh', 'West Bengal'];

// International arrival airports offered by Air Suvidha.
const AIRPORTS = [
  ['AMD', 'Ahmedabad'], ['ATQ', 'Amritsar'], ['IXB', 'Bagdogra'], ['BLR', 'Bangalore'], ['BBI', 'Bhubaneswar'], ['CCJ', 'Calicut'],
  ['IXC', 'Chandigarh'], ['MAA', 'Chennai'], ['COK', 'Cochin'], ['CJB', 'Coimbatore'], ['DEL', 'Delhi'], ['GAY', 'Gaya'],
  ['GOI', 'Goa - Dabolim'], ['GOX', 'Goa - Mopa'], ['GAU', 'Guwahati'], ['HYD', 'Hyderabad'], ['IDR', 'Indore'], ['JAI', 'Jaipur'],
  ['CNN', 'Kannur'], ['CCU', 'Kolkata'], ['LKO', 'Lucknow'], ['IXM', 'Madurai'], ['IXE', 'Mangaluru'], ['BOM', 'Mumbai'], ['NAG', 'Nagpur'],
  ['NMI', 'Navi Mumbai'], ['IXZ', 'Port Blair'], ['PNQ', 'Pune'], ['SXR', 'Srinagar'], ['STV', 'Surat'], ['TRZ', 'Tiruchirapalli'],
  ['TRV', 'Trivandrum'], ['VNS', 'Varanasi'], ['VGA', 'Vijayawada'], ['VTZ', 'Visakhapatnam'],
];

// site: which form needs the field. required: must be present before that form can be filled.
// Countries Air Suvidha asks about by name.
const EBOLA_COUNTRIES = ['DR Congo (DRC)', 'Uganda', 'South Sudan', 'Kenya'];

const FIELDS = [
  { key: 'fullName', label: 'Full Name', group: 'Passport', site: 'both', required: true, upper: true, aliases: ['name', 'passenger name', 'name as in passport', 'customer name'], hint: 'Exactly as printed in the passport' },
  { key: 'passportNo', label: 'Passport Number', group: 'Passport', site: 'both', required: true, upper: true, aliases: ['passport', 'passport no', 'pp no'] },
  { key: 'nationality', label: 'Nationality', group: 'Passport', site: 'both', required: true, type: 'country', aliases: ['country', 'citizenship'], hint: 'Country name, for example Sri Lanka' },
  { key: 'gender', label: 'Gender', group: 'Passport', site: 'airsuvidha', required: true, type: 'enum', options: ['Male', 'Female', 'Other'], aliases: ['sex'] },
  { key: 'dob', label: 'Date of Birth', group: 'Passport', site: 'airsuvidha', required: true, type: 'date', aliases: ['dob', 'birth date', 'birthday'], hint: 'Used to work out the age' },
  { key: 'passportExpiry', label: 'Passport Expiry', group: 'Passport', site: 'both', type: 'date', aliases: ['expiry', 'expiry date', 'date of expiry'], hint: 'Not typed into the forms. Checked against the arrival date' },

  { key: 'purpose', label: 'Purpose of Visit', group: 'Trip', site: 'both', required: true, type: 'enum', options: PURPOSES, upper: true, aliases: ['purpose'] },
  { key: 'visaType', label: 'Visa Type', group: 'Trip', site: 'airsuvidha', type: 'enum', options: VISA_TYPES, aliases: ['visa'], hint: 'Leave empty to follow the purpose of visit' },
  { key: 'arrivalDate', label: 'Arrival Date', group: 'Trip', site: 'both', required: true, type: 'date', aliases: ['date of arrival', 'arrival'] },
  { key: 'arrivalTime', label: 'Arrival Time (IST)', group: 'Trip', site: 'airsuvidha', required: true, type: 'time', aliases: ['arrival time', 'time of arrival', 'eta'] },
  { key: 'departureDate', label: 'Departure Date', group: 'Trip', site: 'airsuvidha', required: true, type: 'date', aliases: ['date of departure', 'departure', 'date of departure from boarding country'] },
  { key: 'boardingCountry', label: 'Boarding Country', group: 'Trip', site: 'airsuvidha', required: true, type: 'country', aliases: ['first country of boarding', 'departure country', 'from country'] },
  { key: 'boardingAirport', label: 'Boarding Airport', group: 'Trip', site: 'airsuvidha', required: true, type: 'boarding', aliases: ['airport of first boarding', 'departure airport', 'from airport'], hint: 'When empty, the default from Settings is used' },
  { key: 'arrivalAirport', label: 'Arrival Airport', group: 'Trip', site: 'airsuvidha', required: true, type: 'airport', aliases: ['arrival airport india', 'airport of arrival', 'first international airport of arrival in india', 'to airport', 'destination'], hint: 'Airport code, for example MAA' },
  { key: 'airline', label: 'Airline', group: 'Trip', site: 'airsuvidha', required: true, aliases: ['airline name', 'carrier'] },
  { key: 'flightNo', label: 'Flight Number', group: 'Trip', site: 'airsuvidha', required: true, upper: true, aliases: ['flight', 'flight no', 'flight number arriving to india'] },
  { key: 'group', label: 'Family / Group', group: 'Trip', site: 'both', aliases: ['family', 'family group', 'group no', 'group number', 'family no', 'family number', 'group name'], hint: 'Optional, for your own reference. It does not change who goes on which form' },
  { key: 'seat', label: 'Seat', group: 'Trip', site: 'airsuvidha', upper: true, aliases: ['seat number', 'seat no'] },

  { key: 'addrLine1', label: 'Stay Name or House No', group: 'Stay in India', site: 'both', required: true, aliases: ['address in india', 'address', 'hotel', 'hotel name', 'address line 1', 'india address'], hint: 'Hotel, hospital or house' },
  { key: 'addrLine2', label: 'Street and Area', group: 'Stay in India', site: 'both', aliases: ['street', 'area', 'address line 2'] },
  { key: 'addrState', label: 'State', group: 'Stay in India', site: 'both', required: true, type: 'enum', options: STATES },
  { key: 'addrDistrict', label: 'District', group: 'Stay in India', site: 'both', required: true, aliases: ['city', 'district city'] },
  { key: 'addrPin', label: 'PIN Code', group: 'Stay in India', site: 'airsuvidha', required: true, aliases: ['pin', 'pincode', 'postal code', 'zip'] },
  { key: 'stayType', label: 'Stay Type', group: 'Stay in India', site: 'airsuvidha', required: true, type: 'enum', options: STAY_TYPES },
  { key: 'stayFrom', label: 'Stay From', group: 'Stay in India', site: 'airsuvidha', type: 'date', aliases: ['visit from', 'date from'], hint: 'Only asked when an Ebola-affected country is declared' },
  { key: 'stayTo', label: 'Stay Until', group: 'Stay in India', site: 'airsuvidha', type: 'date', aliases: ['stay to', 'visit to', 'date to', 'return date', 'leaving india'], hint: 'Only asked when an Ebola-affected country is declared' },

  { key: 'email', label: 'Email', group: 'Contact', site: 'both', required: true, aliases: ['email id', 'email address', 'e mail'] },
  { key: 'mobileCode', label: 'Mobile Country Code', group: 'Contact', site: 'both', required: true, type: 'code', aliases: ['isd', 'isd code', 'country code', 'mobile code'], hint: 'Digits only, for example 94' },
  { key: 'mobile', label: 'Mobile Number', group: 'Contact', site: 'both', required: true, codeKey: 'mobileCode', aliases: ['mobile', 'phone', 'contact number', 'telephone', 'mobile no', 'phone no', 'phone number', 'contact no', 'contact', 'tel', 'tel no', 'telephone no', 'telephone number', 'cell', 'cell no', 'whatsapp', 'whatsapp no', 'whatsapp number', 'mobile phone', 'mobile 1', 'phone 1'] },
  { key: 'emergencyCode', label: 'Emergency Country Code', group: 'Contact', site: 'earrival', required: true, type: 'code', aliases: ['emergency code', 'emergency isd'] },
  { key: 'emergency', label: 'Emergency Number', group: 'Contact', site: 'earrival', required: true, codeKey: 'emergencyCode', aliases: ['emergency contact', 'emergency contact number', 'emergency no', 'emergency contact no', 'emergency phone', 'emergency phone number', 'emergency mobile', 'mobile 2', 'phone 2', 'phone number 2', 'mobile number 2', 'second phone number', 'alternate number', 'alternative number'] },
  { key: 'homeAddress', label: 'Home Address', group: 'Contact', site: 'airsuvidha', required: true, aliases: ['permanent address', 'permanent home address', 'address abroad', 'home country address'], hint: 'Permanent address in the home country' },

  { key: 'countriesVisited', label: 'Countries Visited (Last 6 Days)', group: 'Declarations', site: 'earrival', declaration: true, type: 'yesno', details: 'countries', aliases: ['countries visited', 'countries visited in last six days'], hint: 'No, or the country names' },
  { key: 'ebolaCountries', label: 'Ebola Countries (Last 21 Days)', group: 'Declarations', site: 'airsuvidha', declaration: true, type: 'yesno', details: EBOLA_COUNTRIES, aliases: ['ebola', 'ebola countries'], hint: 'No, or the country names' },
  { key: 'exposure', label: 'Exposure History', group: 'Declarations', site: 'airsuvidha', declaration: true, type: 'yesno', aliases: ['contact exposure history', 'exposure'], hint: 'Yes is answered by hand on the form' },
  { key: 'symptoms', label: 'Symptoms', group: 'Declarations', site: 'airsuvidha', declaration: true, type: 'yesno', aliases: ['current symptoms'], hint: 'Yes is answered by hand on the form' },
];

const ADDRESS_KEYS = ['addrLine1', 'addrLine2', 'addrState', 'addrDistrict', 'addrPin', 'stayType'];
const CONTACT_DEFAULT_KEYS = ['email', 'mobileCode', 'mobile', 'emergencyCode', 'emergency'];

module.exports = { FIELDS, PURPOSES, VISA_TYPES, STAY_TYPES, STATES, AIRPORTS, ADDRESS_KEYS, CONTACT_DEFAULT_KEYS };
