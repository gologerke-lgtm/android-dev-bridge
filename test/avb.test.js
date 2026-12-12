const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { parseVbmetaHeader, createMockVbmetaImage } = require('../src/avb-parser');

test('parseVbmetaHeader parses valid AVB0 metadata and rollback index', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'avb-'));
  const img = createMockVbmetaImage(path.join(tmp, 'vbmeta.img'), {
    rollbackIndex: 12,
    flags: 2,
    releaseString: 'avbtool 1.2.0'
  });
  const res = parseVbmetaHeader(img);
  assert.equal(res.valid, true);
  assert.equal(res.magic, 'AVB0');
  assert.equal(res.requiredLibavbVersion, '1.2');
  assert.equal(res.rollbackIndex, 12);
  assert.equal(res.verificationDisabled, true);
  assert.equal(res.releaseString, 'avbtool 1.2.0');
});

test('parseVbmetaHeader rejects non-AVB files', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'avb-bad-'));
  const bad = path.join(tmp, 'bad.img');
  fs.writeFileSync(bad, Buffer.alloc(256));
  const res = parseVbmetaHeader(bad);
  assert.equal(res.valid, false);
  assert.match(res.reason, /Missing AVB0/);
});

const { execFileSync } = require('node:child_process');

test('CLI --vbmeta --json outputs parsed AVB metadata', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'avb-cli-'));
  const img = createMockVbmetaImage(path.join(tmp, 'vbmeta.img'), { rollbackIndex: 9 });
  const out = execFileSync(process.execPath, ['index.js', '--vbmeta', img, '--json'], { encoding: 'utf8' });
  const parsed = JSON.parse(out);
  assert.equal(parsed.valid, true);
  assert.equal(parsed.rollbackIndex, 9);
});
