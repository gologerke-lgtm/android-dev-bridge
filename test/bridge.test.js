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

const {
  evaluateSlotHealth,
  inspectSlotHealth
} = require('../src/slot-health');

test('reports HEALTHY status for A/B device with verified active and fallback slots', () => {
  const report = evaluateSlotHealth({
    currentSlot: '_a',
    slotAUnbootable: '0',
    slotBUnbootable: '0',
    slotASuccessful: '1',
    slotBSuccessful: '1',
    dynamicPartitions: 'true'
  });

  assert.strictEqual(report.partitionScheme, 'A/B (Seamless)');
  assert.strictEqual(report.activeSlot, '_a');
  assert.strictEqual(report.dynamicPartitions, true);
  assert.strictEqual(report.status, 'HEALTHY');
  assert.deepStrictEqual(report.warnings, []);
});

test('flags DEGRADED status when fallback slot is unbootable', () => {
  const mockProps = {
    'ro.boot.slot_suffix': '_b',
    'ro.boot.slot_a.unbootable': '1',
    'ro.boot.slot_b.unbootable': '0',
    'ro.boot.slot_a.successful': '0',
    'ro.boot.slot_b.successful': '1',
    'ro.boot.dynamic_partitions': 'true'
  };

  const report = inspectSlotHealth('SLOTDEV1', (_serial, prop) => mockProps[prop] || '');

  assert.strictEqual(report.serial, 'SLOTDEV1');
  assert.strictEqual(report.status, 'DEGRADED');
  assert.ok(report.warnings[0].includes('Fallback slot _a is unbootable'));
});

const {
  resolveDeviceTransport
} = require('../src/transport-fallback');

test('falls back to FASTBOOT_BOOTLOADER when ADB has no devices', () => {
  const result = resolveDeviceTransport({
    isWsl: false,
    runner: (bin) => {
      if (bin === 'adb') return 'List of devices attached\n';
      if (bin === 'fastboot') return 'FB998877\tfastboot\n';
      return '';
    }
  });

  assert.strictEqual(result.transport, 'FASTBOOT_BOOTLOADER');
  assert.strictEqual(result.ready, true);
  assert.deepStrictEqual(result.devices, [{ serial: 'FB998877', state: 'fastboot' }]);
});

test('connects over WIRELESS_ADB_TCP when USB and Fastboot are unavailable', () => {
  const result = resolveDeviceTransport({
    wirelessEndpoint: '192.168.1.42:5555',
    isWsl: false,
    runner: (bin, args) => {
      if (bin === 'adb' && args[0] === 'devices') return 'List of devices attached\n';
      if (bin === 'fastboot') return '';
      if (bin === 'adb' && args[0] === 'connect') return 'connected to 192.168.1.42:5555';
      return '';
    }
  });

  assert.strictEqual(result.transport, 'WIRELESS_ADB_TCP');
  assert.strictEqual(result.ready, true);
  assert.strictEqual(result.devices[0].serial, '192.168.1.42:5555');
});

test('provides WSL2 usbipd guidance when all transports are unavailable', () => {
  const result = resolveDeviceTransport({
    isWsl: true,
    runner: (bin) => (bin === 'adb' ? 'List of devices attached\n' : '')
  });

  assert.strictEqual(result.transport, 'NONE');
  assert.strictEqual(result.ready, false);
  assert.ok(result.nextSteps.some((step) => step.includes('usbipd attach --wsl')));
});

const {
  collectUnifiedDiagnostics,
  formatMarkdownReport,
  exportDiagnosticReport
} = require('../src/report-generator');

test('aggregates and exports unified JSON and Markdown diagnostic reports', () => {
  const report = collectUnifiedDiagnostics({
    deps: {
      resolveDeviceTransport: () => ({
        transport: 'USB_ADB',
        ready: true,
        devices: [{ serial: 'RPT12345', state: 'device' }],
        nextSteps: []
      }),
      getBootloaderStatus: () => ({ locked: '0', verifiedBootState: 'orange' }),
      inspectMdmStatus: () => ({ isManaged: false, deviceOwner: null, profileOwners: [], activeAdmins: [] }),
      inspectSlotHealth: () => ({
        partitionScheme: 'A/B (Seamless)',
        activeSlot: '_a',
        dynamicPartitions: true,
        status: 'HEALTHY',
        warnings: []
      })
    }
  });

  assert.strictEqual(report.targetSerial, 'RPT12345');
  assert.strictEqual(report.bootloader.ok, true);
  assert.strictEqual(report.slotHealth.data.status, 'HEALTHY');

  const { jsonPath, mdPath } = exportDiagnosticReport(report, './test_reports');
  assert.ok(fs.existsSync(jsonPath));
  assert.ok(fs.existsSync(mdPath));

  const mdContent = fs.readFileSync(mdPath, 'utf8');
  assert.ok(mdContent.includes('# Android Dev Bridge — Unified Diagnostic Report'));
  assert.ok(mdContent.includes('`RPT12345`'));

  fs.rmSync('./test_reports', { recursive: true, force: true });
});

test('exports offline fallback diagnostic report cleanly when no device is attached', () => {
  const report = collectUnifiedDiagnostics({
    deps: {
      resolveDeviceTransport: () => ({
        transport: 'NONE',
        ready: false,
        devices: [],
        nextSteps: ['Attach USB device']
      })
    }
  });

  assert.strictEqual(report.targetSerial, 'unassigned');
  assert.strictEqual(report.bootloader.ok, false);
  assert.strictEqual(report.mdm.ok, false);
  assert.strictEqual(report.slotHealth.ok, false);
});

const {
  parseCliArgs,
  getCliHelpText
} = require('../src/cli-args');

test('parses non-interactive CLI flags for report and wireless target', () => {
  const opts = parseCliArgs(['--report', '--serial', 'DEV99', '--wireless', '192.168.1.10:5555', '--out', './custom_out', '--json']);

  assert.strictEqual(opts.mode, 'report');
  assert.strictEqual(opts.serial, 'DEV99');
  assert.strictEqual(opts.wireless, '192.168.1.10:5555');
  assert.strictEqual(opts.outDir, './custom_out');
  assert.strictEqual(opts.json, true);
  assert.ok(getCliHelpText().includes('--report'));
});

test('rejects unknown CLI flags and missing --stage paths', () => {
  assert.throws(() => parseCliArgs(['--unknown-flag']), /Unknown CLI flag/);
  assert.throws(() => parseCliArgs(['--stage']), /Missing boot image path/);
});

const { evaluateOemReadiness, checkOemUnlockReadiness } = require("../src/oem-readiness");

test("reports BLOCKED when OEM unlocking toggle is disabled on device", () => {
  const res = evaluateOemReadiness({
    oemUnlockSupported: "1",
    oemUnlockAllowed: "0",
    verifiedBootState: "green"
  });
  assert.strictEqual(res.status, "BLOCKED");
  assert.strictEqual(res.allowed, false);
});

test("reports READY_TO_UNLOCK when sys.oem_unlock_allowed is 1", () => {
  const mockProps = {
    "ro.oem_unlock_supported": "1",
    "sys.oem_unlock_allowed": "1",
    "ro.boot.verifiedbootstate": "green"
  };
  const res = checkOemUnlockReadiness("OEMDEV1", (_s, p) => mockProps[p] || "");
  assert.strictEqual(res.serial, "OEMDEV1");
  assert.strictEqual(res.status, "READY_TO_UNLOCK");
});

const { classifyHardware, profileDeviceHardware } = require("../src/soc-profiler");

test("classifies Qualcomm Snapdragon hardware and EDL/Fastboot protocol", () => {
  const res = classifyHardware({
    manufacturer: "Xiaomi",
    model: "2201123G",
    platform: "taro",
    hardware: "qcom",
    abi: "arm64-v8a"
  });
  assert.strictEqual(res.socVendor, "Qualcomm Snapdragon");
  assert.ok(res.recommendedProtocol.includes("Qualcomm Firehose"));
});

test("classifies MediaTek hardware and BROM/Fastboot protocol", () => {
  const mockProps = {
    "ro.product.manufacturer": "TECNO",
    "ro.product.model": "TECNO KJ6",
    "ro.board.platform": "mt6789",
    "ro.hardware": "mt6789",
    "ro.product.cpu.abi": "arm64-v8a"
  };
  const res = profileDeviceHardware("MTKDEV1", (_s, p) => mockProps[p] || "");
  assert.strictEqual(res.serial, "MTKDEV1");
  assert.strictEqual(res.socVendor, "MediaTek (Dimensity / Helio)");
  assert.ok(res.recommendedProtocol.includes("MediaTek BROM"));
});

test("includes SoC hardware profile and OEM unlock readiness in unified report", () => {
  const report = collectUnifiedDiagnostics({
    deps: {
      resolveDeviceTransport: () => ({
        transport: "USB_ADB",
        ready: true,
        devices: [{ serial: "SOCOEM1", state: "device" }],
        nextSteps: []
      }),
      profileDeviceHardware: () => ({
        manufacturer: "Google",
        model: "Pixel 7",
        platform: "gs201",
        hardware: "cheetah",
        cpuAbi: "arm64-v8a",
        socVendor: "Google Tensor",
        recommendedProtocol: "Standard Google Fastboot (fastboot flash)"
      }),
      checkOemUnlockReadiness: () => ({
        supported: true,
        allowed: true,
        alreadyUnlocked: false,
        status: "READY_TO_UNLOCK",
        guidance: "OEM unlocking is enabled."
      }),
      getBootloaderStatus: () => ({ locked: "1" }),
      inspectMdmStatus: () => ({ isManaged: false, deviceOwner: null, profileOwners: [], activeAdmins: [] }),
      inspectSlotHealth: () => ({
        partitionScheme: "A/B (Seamless)",
        activeSlot: "_a",
        dynamicPartitions: true,
        status: "HEALTHY",
        warnings: []
      })
    }
  });

  assert.strictEqual(report.soc.data.socVendor, "Google Tensor");
  assert.strictEqual(report.oemReadiness.data.status, "READY_TO_UNLOCK");

  const md = formatMarkdownReport(report);
  assert.ok(md.includes("## 2. SoC & Hardware Architecture"));
  assert.ok(md.includes("Google Tensor"));
  assert.ok(md.includes("## 3. OEM Unlock Readiness"));
  assert.ok(md.includes("READY_TO_UNLOCK"));
});

const { runFleetAudit, formatFleetCsv, exportFleetAudit } = require("../src/fleet-scanner");

test("audits multiple ADB devices and exports CSV + JSON fleet reports", () => {
  const audit = runFleetAudit({
    deps: {
      getConnectedDevices: () => [
        { serial: "DEV001", state: "device" },
        { serial: "DEV002", state: "unauthorized" }
      ],
      profileDeviceHardware: () => ({ manufacturer: "Samsung", model: "SM-A546E", socVendor: "Samsung Exynos" }),
      checkOemUnlockReadiness: () => ({ status: "READY_TO_UNLOCK" }),
      inspectMdmStatus: () => ({ isManaged: false }),
      inspectSlotHealth: () => ({ status: "HEALTHY" })
    }
  });

  assert.strictEqual(audit.totalDevices, 2);
  assert.strictEqual(audit.onlineDevices, 1);
  assert.strictEqual(audit.devices[0].socVendor, "Samsung Exynos");
  assert.strictEqual(audit.devices[1].oemStatus, "UNAVAILABLE");

  const csv = formatFleetCsv(audit);
  assert.ok(csv.includes("serial,state,manufacturer,model,socVendor,oemStatus,mdmEnrolled,slotHealth"));
  assert.ok(csv.includes("\"DEV001\",\"device\",\"Samsung\""));

  const files = exportFleetAudit(audit, "./test_fleet");
  assert.ok(fs.existsSync(files.jsonPath));
  assert.ok(fs.existsSync(files.csvPath));
  fs.rmSync("./test_fleet", { recursive: true, force: true });
});
