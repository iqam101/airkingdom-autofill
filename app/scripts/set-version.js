// Sets the same version on the desktop app and the extension:  npm run set-version 1.0.1
const fs = require('fs');
const path = require('path');

const version = process.argv[2];
if (!/^\d+\.\d+\.\d+$/.test(version || '')) {
  console.error('Usage: npm run set-version 1.2.3');
  process.exit(1);
}
for (const file of [path.join(__dirname, '..', 'package.json'), path.join(__dirname, '..', '..', 'extension', 'manifest.json')]) {
  const json = JSON.parse(fs.readFileSync(file, 'utf8'));
  json.version = version;
  fs.writeFileSync(file, JSON.stringify(json, null, 2) + '\n');
  console.log(`${path.basename(path.dirname(file))}/${path.basename(file)} -> ${version}`);
}
