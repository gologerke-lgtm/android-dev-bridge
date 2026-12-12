const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { parseBootHeader, createValidMockBootImage } = require('../src/boot-parser');
const { stageBootImage } = require('../src/fastboot');

test('rejects zeroed or invalid boot image headers', () => {
  const result = parseBootHeader('./mock_boot.img');
  assert.strictEqual(result.valid, false);
  assert.match(result.reason, /Missing ANDROID! boot magic/);
});

test('parses valid ANDROID! v2 boot image metadata', () => {
  const validPath = createValidMockBootImage('./test_valid_boot.img');
  const result = parseBootHeader(validPath);

  assert.strictEqual(result.valid, true);
  assert.strictEqual(result.magic, 'ANDROID!');
  assert.strictEqual(result.headerVersion, 2);
  assert.strictEqual(result.pageSize, 4096);

  fs.unlinkSync(validPath);
});

test('blocks invalid images during staging and stages valid ones', () => {
  assert.throws(() => {
    stageBootImage('./mock_boot.img', './test_workspace');
  }, /Header validation failed/);

  const validPath = createValidMockBootImage('./test_stage_boot.img');
  const staged = stageBootImage(validPath, './test_workspace');

  assert.strictEqual(staged.readyForPatching, true);
  assert.ok(fs.existsSync(staged.stagedPath));

  fs.rmSync('./test_workspace', { recursive: true, force: true });
  fs.unlinkSync(validPath);
});
