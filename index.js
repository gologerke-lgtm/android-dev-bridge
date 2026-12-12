#!/usr/bin/env node
const { parseVbmetaHeader } = require('./src/avb-parser');
const readline = require('readline');
const { getConnectedDevices, getBootloaderStatus } = require('./src/inspector');
const { getFastbootDevices, inspectBootloaderVars, stageBootImage } = require('./src/fastboot');
const { executeBootloaderUnlock } = require('./src/unlocker');
const { inspectMdmStatus } = require('./src/mdm-diagnostics');
const { inspectSlotHealth } = require('./src/slot-health');
const { checkOemUnlockReadiness } = require('./src/oem-readiness');
const { resolveDeviceTransport } = require('./src/transport-fallback');
const { collectUnifiedDiagnostics, exportDiagnosticReport } = require('./src/report-generator');
const { parseCliArgs, getCliHelpText } = require('./src/cli-args');

function createPrompt() {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });
  return {
    ask: (question) => new Promise((resolve) => rl.question(question, resolve)),
    close: () => rl.close()
  };
}

async function handleAdbScan() {
  const devices = getConnectedDevices();
  if (!devices.length) {
    console.log('\nNo ADB devices detected. Try Option 7 for Fastboot / Wireless ADB fallback.');
    return;
  }

  for (const dev of devices) {
    console.log(`\n[ADB] ${dev.serial} (${dev.state})`);
    if (dev.state === 'device') {
      const props = getBootloaderStatus(dev.serial);
      console.log('  Bootloader Props:', props);
    }
  }
}

async function handleFastbootScan() {
  const devices = getFastbootDevices();
  if (!devices.length) {
    console.log('\nNo Fastboot devices detected.');
    return;
  }

  for (const dev of devices) {
    console.log(`\n[Fastboot] ${dev.serial} (${dev.state})`);
    const vars = inspectBootloaderVars(dev.serial);
    console.log('  Fastboot Vars:', vars);
  }
}

async function handleStageBootImage(ask) {
  const imgPath = await ask('\nEnter path to stock boot.img (e.g., ./boot.img): ');
  try {
    const staged = stageBootImage(imgPath.trim(), './workspace');
    console.log(`[Success] Staged boot image at ${staged.stagedPath} (${staged.size} bytes)`);
    console.log(`  -> Magic: ${staged.header.magic} | Header v${staged.header.headerVersion} | Page Size: ${staged.header.pageSize}`);
  } catch (err) {
    console.log(`\n[Error] ${err.message}`);
  }
}

async function handleSafeUnlock(ask) {
console.log('\n[WARNING] Unlocking a bootloader performs a full factory data wipe.');
const serial = await ask('Enter target device serial (or leave blank for single connected device): ');
const trimmedSerial = serial.trim() || undefined;
try {
  const oem = checkOemUnlockReadiness(trimmedSerial);
  console.log(`[Pre-Flight OEM Check] Status: ${oem.status} — ${oem.guidance}`);
} catch {
  console.log('[Pre-Flight OEM Check] Skipped (device not in ADB OS mode; proceeding to Fastboot check).');
}
  const modeInput = await ask('Run in Dry-Run mode? (Y/n): ');
  const dryRun = modeInput.trim().toLowerCase() !== 'n';
  const token = await ask('Type WIPE_AND_UNLOCK to authorize command: ');

  try {
    const result = executeBootloaderUnlock({
      serial: serial.trim() || undefined,
      confirmToken: token.trim(),
      dryRun
    });

    console.log(`\n[Result] Status: ${result.status}`);
    console.log(`  -> Command: ${result.command}`);
    if (result.warning) console.log(`  -> Note: ${result.warning}`);
  } catch (err) {
    console.log(`\n[Blocked] ${err.message}`);
  }
}

async function handleMdmDiagnostics(ask) {
  const serial = await ask('\nEnter target ADB device serial (or leave blank for default): ');
  try {
    const report = inspectMdmStatus(serial.trim() || undefined);
    console.log(`\n[MDM Diagnostics] Device: ${report.serial}`);
    console.log(`  Managed Status : ${report.isManaged ? 'ENROLLED' : 'UNMANAGED'}`);
    console.log(`  Device Owner   : ${report.deviceOwner || 'None'}`);
    console.log(`  Profile Owners : ${report.profileOwners.length ? JSON.stringify(report.profileOwners) : 'None'}`);
    console.log(`  Active Admins  : ${report.activeAdmins.length ? report.activeAdmins.join(', ') : 'None'}`);
  } catch (err) {
    console.log(`\n[Error] ${err.message}`);
  }
}

async function handleSlotHealth(ask) {
  const serial = await ask('\nEnter target ADB device serial (or leave blank for default): ');
  try {
    const report = inspectSlotHealth(serial.trim() || undefined);
    console.log(`\n[Slot Health] Device: ${report.serial}`);
    console.log(`  Scheme             : ${report.partitionScheme}`);
    console.log(`  Active Slot        : ${report.activeSlot}`);
    console.log(`  Dynamic Partitions : ${report.dynamicPartitions ? 'Yes (super)' : 'No'}`);
    console.log(`  Health Status      : ${report.status}`);
    if (report.warnings.length) {
      console.log(`  Warnings           : ${report.warnings.join('; ')}`);
    }
  } catch (err) {
    console.log(`\n[Error] ${err.message}`);
  }
}

async function handleTransportFallback(ask) {
  const endpoint = await ask('\nOptional Wireless ADB <ip>:<port> (leave blank to auto-detect USB/Fastboot): ');
  try {
    const status = resolveDeviceTransport({
      wirelessEndpoint: endpoint.trim() || undefined
    });
    console.log(`\n[Transport Resolver] Active Channel: ${status.transport} (${status.ready ? 'READY' : 'UNAVAILABLE'})`);
    if (status.devices.length) {
      console.log('  Detected Targets:', status.devices);
    }
    if (status.nextSteps.length) {
      console.log('  Guidance:');
      for (const step of status.nextSteps) {
        console.log(`   - ${step}`);
      }
    }
  } catch (err) {
    console.log(`\n[Error] ${err.message}`);
  }
}

async function handleSocProfile(ask) {
  const serial = await ask("\nEnter target ADB device serial (or leave blank for default): ");
  try {
    const hw = profileDeviceHardware(serial.trim() || undefined);
    console.log(`\n[SoC Profiler] Device: ${hw.serial} (${hw.manufacturer} ${hw.model})`);
    console.log(`  SoC Family         : ${hw.socVendor}`);
    console.log(`  Board / Hardware   : ${hw.platform} / ${hw.hardware} (${hw.cpuAbi})`);
    console.log(`  Flashing Protocol  : ${hw.recommendedProtocol}`);
  } catch (err) {
    console.log(`\n[Error] ${err.message}`);
  }
}

async function handleFleetAudit() {
  try {
    const audit = runFleetAudit();
    const files = exportFleetAudit(audit, "./reports");
    console.log(`\n[Fleet Audit] Total: ${audit.totalDevices} | Online: ${audit.onlineDevices}`);
    if (audit.devices.length) console.table(audit.devices);
    console.log(`  -> JSON Fleet Report : ${files.jsonPath}`);
    console.log(`  -> CSV Fleet Report  : ${files.csvPath}`);
  } catch (err) {
    console.log(`\n[Error] ${err.message}`);
  }
}

async function handleUnifiedReport(ask) {
  const serial = await ask('\nEnter target device serial (or leave blank to auto-detect): ');
  const endpoint = await ask('Optional Wireless ADB <ip>:<port> (leave blank to skip): ');
  try {
    const report = collectUnifiedDiagnostics({
      serial: serial.trim() || undefined,
      wirelessEndpoint: endpoint.trim() || undefined
    });
    const files = exportDiagnosticReport(report, './reports');
    console.log(`\n[Report Exported] Transport: ${report.transport.transport}`);
    console.log(`  -> JSON Report     : ${files.jsonPath}`);
    console.log(`  -> Markdown Report : ${files.mdPath}`);
  } catch (err) {
    console.log(`\n[Error] ${err.message}`);
  }
}

function runNonInteractive(opts) {
  if (opts.mode === 'vbmeta') {
  const res = parseVbmetaHeader(opts.image);
  if (!res.valid) throw new Error(res.reason);
  if (opts.json) return console.log(JSON.stringify(res, null, 2));
  console.log(`[AVB] ${res.magic} | libavb v${res.requiredLibavbVersion} | Rollback Index: ${res.rollbackIndex} | Disabled: ${res.verificationDisabled}`);
  return;
}

  if (opts.mode === 'help') {
    console.log(getCliHelpText());
    return;
  }

  if (opts.mode === 'check') {
    const status = resolveDeviceTransport({ wirelessEndpoint: opts.wireless });
    if (opts.json) return console.log(JSON.stringify(status, null, 2));
    console.log(`[Transport] ${status.transport} (${status.ready ? 'READY' : 'UNAVAILABLE'})`);
    for (const step of status.nextSteps) console.log(`  - ${step}`);
    return;
  }

  if (opts.mode === 'report') {
    const report = collectUnifiedDiagnostics({ serial: opts.serial, wirelessEndpoint: opts.wireless });
    const files = exportDiagnosticReport(report, opts.outDir);
    if (opts.json) return console.log(JSON.stringify({ ...files, report }, null, 2));
    console.log(`[Report Exported] ${files.jsonPath} | ${files.mdPath}`);
    return;
  }

  if (opts.mode === 'mdm') {
    const report = inspectMdmStatus(opts.serial);
    if (opts.json) return console.log(JSON.stringify(report, null, 2));
    console.log(`[MDM] ${report.serial}: ${report.isManaged ? 'ENROLLED' : 'UNMANAGED'} (Device Owner: ${report.deviceOwner || 'None'})`);
    return;
  }

  if (opts.mode === 'slots') {
  const report = inspectSlotHealth(opts.serial);
  if (opts.json) return console.log(JSON.stringify(report, null, 2));
  console.log(`[Slots] ${report.serial}: ${report.partitionScheme} | Active ${report.activeSlot} | ${report.status}`);
  return;
}

if (opts.mode === 'oem') {
  const report = checkOemUnlockReadiness(opts.serial);
  if (opts.json) return console.log(JSON.stringify(report, null, 2));
  console.log(`[OEM Readiness] ${report.serial}: ${report.status} — ${report.guidance}`);
  return;
}

  if (opts.mode === 'stage') {
    const staged = stageBootImage(opts.image, './workspace');
    if (opts.json) return console.log(JSON.stringify(staged, null, 2));
    console.log(`[Staged] ${staged.stagedPath} (${staged.size} bytes, Header v${staged.header.headerVersion})`);
  }
}

async function mainMenu() {
  const prompt = createPrompt();
  console.log('=== Android Dev Bridge CLI ===');
  while (true) {
    console.log('\nSelect an action:');
    console.log('1. Scan ADB Devices & Bootloader Props');
    console.log('2. Scan Fastboot Devices & Read Vars');
    console.log('3. Stage Stock Boot Image for Patching');
    console.log('4. Safe Bootloader Unlock (Dry-Run / Live)');
    console.log('5. Inspect Enterprise MDM & Device Policy Status');
    console.log('6. Check A/B Partition & Boot Slot Health');
    console.log('7. Auto-Resolve Connection (Fastboot / Wireless ADB / WSL2 Fallback)');
    console.log('8. Export Unified JSON & Markdown Diagnostic Report');
    console.log('9. Profile SoC & Hardware Architecture');
    console.log('10. Run Multi-Device Fleet Audit (CSV + JSON Export)');
    console.log('11. Exit');

    const choice = await prompt.ask('\n> ');
    const trimmed = choice.trim();

    if (trimmed === '1') {
      await handleAdbScan();
    } else if (trimmed === '2') {
      await handleFastbootScan();
    } else if (trimmed === '3') {
      await handleStageBootImage(prompt.ask);
    } else if (trimmed === '4') {
      await handleSafeUnlock(prompt.ask);
    } else if (trimmed === '5') {
      await handleMdmDiagnostics(prompt.ask);
    } else if (trimmed === '6') {
      await handleSlotHealth(prompt.ask);
    } else if (trimmed === '7') {
      await handleTransportFallback(prompt.ask);
    } else if (trimmed === '8') {
      await handleUnifiedReport(prompt.ask);
    } else if (trimmed === '9') {
      await handleSocProfile(prompt.ask);
    } else if (trimmed === '10') {
      await handleFleetAudit();
    } else if (trimmed === '11') {
      console.log('Exiting Android Dev Bridge.');
      prompt.close();
      break;
    } else {
      console.log('Invalid selection. Choose 1-11.');
    }
  }
}

try {
  const cliOptions = parseCliArgs();
  if (cliOptions.mode === 'interactive') {
    mainMenu();
  } else {
    runNonInteractive(cliOptions);
  }
} catch (err) {
  console.error(`[CLI Error] ${err.message}`);
  process.exit(1);
}
