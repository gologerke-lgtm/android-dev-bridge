const readline = require('readline');
const { verifyEnvironment } = require('./src/env');
const { getConnectedDevices, getBootloaderStatus } = require('./src/inspector');
const { getFastbootDevices, inspectBootloaderVars, stageBootImage } = require('./src/fastboot');

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

function prompt(question) {
  return new Promise((resolve) => rl.question(question, resolve));
}

function printBanner() {
  console.clear();
  console.log('=== Android Dev Bridge & Bootloader CLI ===');
  const env = verifyEnvironment();
  console.log(`[Host] WSL: ${env.isWSL} | ADB: ${env.tools.adb.installed ? 'OK' : 'MISSING'} | Fastboot: ${env.tools.fastboot.installed ? 'OK' : 'MISSING'}\n`);
}

async function handleAdbScan() {
  const devices = getConnectedDevices();
  if (devices.length === 0) {
    console.log('\n[ADB] No active devices detected. Check USB debugging or usbipd passthrough.');
    return;
  }

  devices.forEach((dev) => {
    console.log(`\n[ADB Device] ${dev.serial} (${dev.state})`);
    const status = getBootloaderStatus(dev.serial);
    console.log(`  -> Bootloader Locked: ${status.isLocked ? 'YES' : 'NO'}`);
    console.log(`  -> OEM Unlock Allowed: ${status.oemUnlockAllowed ? 'YES' : 'NO'}`);
    console.log(`  -> Active Slot: ${status.activeSlot}`);
    console.log(`  -> Verified Boot: ${status.verifiedBootState}`);
  });
}

async function handleFastbootScan() {
  const devices = getFastbootDevices();
  if (devices.length === 0) {
    console.log('\n[Fastboot] No devices in bootloader mode.');
    return;
  }

  devices.forEach((dev) => {
    console.log(`\n[Fastboot Device] ${dev.serial} (${dev.mode})`);
    const vars = inspectBootloaderVars(dev.serial);
    if (vars) {
      console.log(`  -> Product: ${vars.product}`);
      console.log(`  -> Unlocked: ${vars.unlocked ? 'YES' : 'NO'}`);
      console.log(`  -> Current Slot: ${vars.currentSlot}`);
      console.log(`  -> Secure Boot: ${vars.secure ? 'YES' : 'NO'} (${vars.rawCount} vars read)`);
    }
  });
}

async function handleBootStage() {
  const imgPath = await prompt('\nEnter path to stock boot.img (e.g., ./boot.img): ');
  try {
    const result = stageBootImage(imgPath.trim());
    console.log(`[Success] Staged boot image at ${result.stagedPath} (${result.sizeBytes} bytes)`);
  } catch (err) {
    console.log(`[Error] ${err.message}`);
  }
}

async function mainMenu() {
  printBanner();

  while (true) {
    console.log('\nSelect an action:');
    console.log('  1. Scan ADB Devices & Bootloader Props');
    console.log('  2. Scan Fastboot Devices & Read Vars');
    console.log('  3. Stage Stock Boot Image for Patching');
    console.log('  4. Exit');

    const choice = await prompt('\n> ');

    if (choice.trim() === '1') {
      await handleAdbScan();
    } else if (choice.trim() === '2') {
      await handleFastbootScan();
    } else if (choice.trim() === '3') {
      await handleBootStage();
    } else if (choice.trim() === '4') {
      console.log('Exiting Android Dev Bridge.');
      rl.close();
      break;
    } else {
      console.log('Invalid selection. Choose 1–4.');
    }
  }
}

mainMenu();
