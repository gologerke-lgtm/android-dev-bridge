const readline = require('readline');
const { getConnectedDevices, getBootloaderStatus } = require('./src/inspector');
const { getFastbootDevices, inspectBootloaderVars, stageBootImage } = require('./src/fastboot');
const { executeBootloaderUnlock } = require('./src/unlocker');
const { inspectMdmStatus } = require('./src/mdm-diagnostics');
const { inspectSlotHealth } = require('./src/slot-health');
const { resolveDeviceTransport } = require('./src/transport-fallback');
const { collectUnifiedDiagnostics, exportDiagnosticReport } = require('./src/report-generator');

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

function prompt(question) {
  return new Promise((resolve) => rl.question(question, resolve));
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

async function handleStageBootImage() {
  const imgPath = await prompt('\nEnter path to stock boot.img (e.g., ./boot.img): ');
  try {
    const staged = stageBootImage(imgPath.trim(), './workspace');
    console.log(`[Success] Staged boot image at ${staged.stagedPath} (${staged.size} bytes)`);
    console.log(`  -> Magic: ${staged.header.magic} | Header v${staged.header.headerVersion} | Page Size: ${staged.header.pageSize}`);
  } catch (err) {
    console.log(`\n[Error] ${err.message}`);
  }
}

async function handleSafeUnlock() {
  console.log('\n[WARNING] Unlocking a bootloader performs a full factory data wipe.');
  const serial = await prompt('Enter target device serial (or leave blank for single connected device): ');
  const modeInput = await prompt('Run in Dry-Run mode? (Y/n): ');
  const dryRun = modeInput.trim().toLowerCase() !== 'n';
  const token = await prompt('Type WIPE_AND_UNLOCK to authorize command: ');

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

async function handleMdmDiagnostics() {
  const serial = await prompt('\nEnter target ADB device serial (or leave blank for default): ');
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

async function handleSlotHealth() {
  const serial = await prompt('\nEnter target ADB device serial (or leave blank for default): ');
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

async function handleTransportFallback() {
  const endpoint = await prompt('\nOptional Wireless ADB <ip>:<port> (leave blank to auto-detect USB/Fastboot): ');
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

async function handleUnifiedReport() {
  const serial = await prompt('\nEnter target device serial (or leave blank to auto-detect): ');
  const endpoint = await prompt('Optional Wireless ADB <ip>:<port> (leave blank to skip): ');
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

async function mainMenu() {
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
    console.log('9. Exit');

    const choice = await prompt('\n> ');
    const trimmed = choice.trim();

    if (trimmed === '1') {
      await handleAdbScan();
    } else if (trimmed === '2') {
      await handleFastbootScan();
    } else if (trimmed === '3') {
      await handleStageBootImage();
    } else if (trimmed === '4') {
      await handleSafeUnlock();
    } else if (trimmed === '5') {
      await handleMdmDiagnostics();
    } else if (trimmed === '6') {
      await handleSlotHealth();
    } else if (trimmed === '7') {
      await handleTransportFallback();
    } else if (trimmed === '8') {
      await handleUnifiedReport();
    } else if (trimmed === '9') {
      console.log('Exiting Android Dev Bridge.');
      rl.close();
      break;
    } else {
      console.log('Invalid selection. Choose 1-9.');
    }
  }
}

mainMenu();
