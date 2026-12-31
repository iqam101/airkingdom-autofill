// Reads a customer workbook into raw records and writes the blank template.
const ExcelJS = require('exceljs');
const { FIELDS } = require('./fields');
const { norm } = require('./validate');

function cellValue(cell) {
  // A title, total or note merged across the sheet belongs to its first column only. Cells
  // merged downwards, such as one hotel for a whole family, count for every row.
  if (cell.isMerged && cell.master.col !== cell.col) return '';
  let v = cell.value;
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    if ('result' in v) v = v.result;                                   // formula
    else if (v.richText) v = v.richText.map((t) => t.text).join('');   // styled text
    else if (v.text !== undefined) v = v.text;                         // hyperlink
    else if (v.error) v = '';
  }
  return v === null || v === undefined ? '' : v;
}

function headerMap(row) {
  const lookup = new Map();
  for (const f of FIELDS) for (const name of [f.label, f.key, ...(f.aliases || [])]) lookup.set(norm(name), f.key);
  // Passport sheets give the name in parts and the gender as a title; these are combined on import.
  for (const n of ['surname', 'sur name', 'last name', 'family name']) lookup.set(norm(n), '_surname');
  for (const n of ['other name', 'other names', 'given name', 'given names', 'first name', 'first names']) lookup.set(norm(n), '_otherName');
  for (const n of ['first name and middle name', 'first and middle name', 'first and middle names', 'first middle name', 'forename', 'forenames']) lookup.set(norm(n), '_otherName');
  for (const n of ['middle name', 'middle names']) lookup.set(norm(n), '_middleName');
  // Where a sheet has both, the name as printed in the passport is the one used.
  for (const n of ['passport last name', 'passport surname']) lookup.set(norm(n), '_ppSurname');
  for (const n of ['passport first name', 'passport given name', 'passport given names', 'passport other names']) lookup.set(norm(n), '_ppOtherName');
  for (const n of ['title', 'salutation']) lookup.set(norm(n), '_title');
  const skip = /^(SOURCE FILE|FILE|S NO|SL NO|NO|PASSPORT VALID|PASSPORT EXPIRED)/;
  const map = {};
  const unknown = [];
  row.eachCell((cell, col) => {
    const text = String(cellValue(cell)).replace(/\*/g, '');
    const n = norm(text.replace(/\(.*?\)/g, '')) || norm(text);
    const short = n.replace(/^(PASSPORT|PASSENGER|CUSTOMER|PAX) /, '').replace(/ AS (IN|PER)( THE)? PASSPORT$/, '');
    const key = lookup.get(norm(text)) || lookup.get(n) || lookup.get(short);
    if (key && !Object.values(map).includes(key)) map[col] = key;
    else if (n && !skip.test(norm(text))) unknown.push(text.trim());
  });
  return { map, unknown };
}

async function readWorkbook(filePath) {
  const wb = new ExcelJS.Workbook();
  if (/\.csv$/i.test(filePath)) await wb.csv.readFile(filePath);
  else await wb.xlsx.readFile(filePath);

  // Use the first sheet whose first rows contain a recognisable header.
  for (const ws of wb.worksheets) {
    for (let r = 1; r <= Math.min(ws.rowCount, 10); r++) {
      const { map, unknown } = headerMap(ws.getRow(r));
      const keys = Object.values(map);
      if (!keys.includes('passportNo') && !keys.includes('fullName')) continue;
      if (['_surname', '_otherName', '_ppSurname', '_ppOtherName'].some((k) => keys.includes(k))) keys.push('fullName');
      if (keys.includes('_title')) keys.push('gender');
      const rows = [];
      for (let i = r + 1; i <= ws.rowCount; i++) {
        const row = ws.getRow(i);
        const rec = {};
        let any = false;
        for (const [col, key] of Object.entries(map)) {
          const v = cellValue(row.getCell(+col));
          if (v !== '' && String(v).trim() !== '') any = true;
          rec[key] = v;
        }
        if (any) rows.push({ rowNumber: i, rec });
      }
      return { sheet: ws.name, rows, unknown, missing: FIELDS.filter((f) => f.required && !keys.includes(f.key)).map((f) => f.label) };
    }
  }
  throw new Error('No header row found. The sheet needs a row with column names such as Full Name and Passport Number. Use the template.');
}

async function writeTemplate(filePath, sample) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Customers', { views: [{ state: 'frozen', ySplit: 1, xSplit: 2 }] });
  ws.columns = FIELDS.map((f) => ({ header: f.label + (f.required ? ' *' : ''), key: f.key, width: Math.max(16, f.label.length + 5) }));
  const head = ws.getRow(1);
  head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  head.alignment = { vertical: 'middle', wrapText: true };
  head.height = 32;
  head.eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF16325C' } }; });
  if (sample) ws.addRow(sample);

  FIELDS.forEach((f, i) => {
    const col = ws.getColumn(i + 1);
    if (f.type === 'date') col.numFmt = 'dd/mm/yyyy';
    if (f.type === 'time') col.numFmt = 'hh:mm';
    if (['passportNo', 'mobileCode', 'mobile', 'emergencyCode', 'emergency', 'addrPin', 'flightNo', 'seat'].includes(f.key)) col.numFmt = '@';
    // A pick list, but country names can still be typed instead of Yes.
    if (f.type === 'yesno') {
      for (let r = 2; r <= 500; r++) ws.getCell(r, i + 1).dataValidation = { type: 'list', allowBlank: true, showErrorMessage: false, formulae: ['"No,Yes"'] };
    }
    if (f.type === 'enum' && f.options.join(',').length < 250) {
      for (let r = 2; r <= 500; r++) {
        ws.getCell(r, i + 1).dataValidation = { type: 'list', allowBlank: true, formulae: [`"${f.options.join(',')}"`] };
      }
    }
  });

  const help = wb.addWorksheet('How to fill');
  help.columns = [{ header: 'Column', width: 34 }, { header: 'Needed for', width: 22 }, { header: 'Notes', width: 90 }];
  help.getRow(1).font = { bold: true };
  const where = { both: 'Both forms', earrival: 'e-Arrival Card', airsuvidha: 'Air Suvidha' };
  for (const f of FIELDS) {
    const notes = [f.hint, f.type === 'date' ? 'Date as DD/MM/YYYY' : '', f.type === 'time' ? '24-hour time, for example 04:30' : '',
      f.type === 'enum' && f.options.length <= 12 ? `One of: ${f.options.join(', ')}` : '', f.required ? 'Required' : 'Optional'].filter(Boolean).join('. ');
    help.addRow([f.label, where[f.site], notes]);
  }
  help.addRow([]);
  help.addRow(['Shared details', '', 'Leave the stay address or the contact columns empty to use the default saved in the app. Useful when many customers stay at the same address.']);
  help.addRow(['Declarations', '', 'The four declaration columns are never guessed. Leave one empty and that question is left for you to answer on the form.']);
  await wb.xlsx.writeFile(filePath);
}

module.exports = { readWorkbook, writeTemplate };
