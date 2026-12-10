const fs = require('fs');
const path = require('path');
const cards = require('./cards/build.cjs').buildCards();
const body = fs.readFileSync(path.join(__dirname, 'body.js'), 'utf8').replace('// __CARD_RUNTIME__', cards.runtime);
const css = fs.readFileSync(path.join(__dirname, 'panel.css'), 'utf8') + '\n' + cards.css;
if (!body.includes('__CSS__')) { console.error('no placeholder'); process.exit(1); }
const BS = String.fromCharCode(92); // backslash
const safe = css
  .split(BS).join(BS + BS)
  .split('`').join(BS + '`')
  .split('${').join(BS + '${');
// 产物跟随检出的换行（Windows autocrlf 下是 CRLF），否则与 lib/client.js 只差换行也会判不一致
const eol = body.includes('\r\n') ? '\r\n' : '\n';
const out = body.replace('__CSS__', safe).replace(/\r?\n/g, eol);
fs.writeFileSync(path.join(__dirname, 'client.new.js'), out, 'utf8');
console.log('assembled bytes:', out.length);
