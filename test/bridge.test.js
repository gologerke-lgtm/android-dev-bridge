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

const {
  REQUIRED_CONFIRM_TOKEN,
  executeBootloaderUnlock
} = require('../src/unlocker');

test('blocks bootloader unlock without exact confirmation token', () => {
  assert.throws(() => {
    executeBootloaderUnlock({
      serial: 'ABC12345',
      confirmToken: 'UNLOCK',
      dryRun: true
    });
  }, /token|confirm|WIPE_AND_UNLOCK/i);
});

test('builds dry-run fastboot unlock command with valid token', () => {
  const result = executeBootloaderUnlock({
    serial: 'ABC12345',
    confirmToken: REQUIRED_CONFIRM_TOKEN,
    dryRun: true
  });

  assert.strictEqual(result.status, 'DRY_RUN_READY');
  assert.strictEqual(result.command, 'fastboot -s ABC12345 flashing unlock');
});

const {
  parseDevicePolicyDump,
  inspectMdmStatus
} = require('../src/mdm-diagnostics');

test('parses Device Owner and Profile Owner from dumpsys device_policy', () => {
  const sampleDump = `
Current Device Policy Manager state:
  Device Owner:
    admin=com.example.mdm/.DeviceAdminReceiver
  Profile Owner (User 10):
    admin=com.work.profile/.WorkAdminReceiver
`;
  const parsed = parseDevicePolicyDump(sampleDump);

  assert.strictEqual(parsed.isManaged, true);
  assert.strictEqual(parsed.deviceOwner, 'com.example.mdm/.DeviceAdminReceiver');
  assert.deepStrictEqual(parsed.profileOwners, [
    { userId: 10, admin: 'com.work.profile/.WorkAdminReceiver' }
  ]);
});

test('reports unmanaged status when no Device or Profile Owner exists', () => {
  const report = inspectMdmStatus('TEST123', () => 'Current Device Policy Manager state:\n');

  assert.strictEqual(report.serial, 'TEST123');
  assert.strictEqual(report.isManaged, false);
  assert.strictEqual(report.deviceOwner, null);
  assert.deepStrictEqual(report.profileOwners, []);
});
