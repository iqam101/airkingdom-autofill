// Sets the app version before a release:  npm run set-version 1.2.3
const fs = require('fs');
const path = require('path');

const version = process.argv[2];
if (!/^\d+\.\d+\.\d+$/.test(version || '')) {
  console.error('Usage: npm run set-version 1.2.3');
  process.exit(1);
}
const file = path.join(__dirname, '..', 'package.json');
const json = JSON.parse(fs.readFileSync(file, 'utf8'));
json.version = version;
fs.writeFileSync(file, JSON.stringify(json, null, 2) + '\n');
console.log(`app/package.json -> ${version}`);
