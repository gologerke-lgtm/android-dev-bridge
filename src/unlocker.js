const { execSync } = require('child_process');
const { getFastbootDevices, inspectBootloaderVars } = require('./fastboot');

const REQUIRED_CONFIRM_TOKEN = 'WIPE_AND_UNLOCK';

function buildUnlockCommand(serial, legacyOem = false) {
  const prefix = serial ? `-s ${serial} ` : '';
  const subcommand = legacyOem ? 'oem unlock' : 'flashing unlock';
  return `fastboot ${prefix}${subcommand}`;
}

function executeBootloaderUnlock({
  serial,
  confirmToken = '',
  dryRun = true,
  legacyOem = false,
  mockVars = null
} = {}) {
  if (confirmToken !== REQUIRED_CONFIRM_TOKEN) {
    throw new Error(
      `Safety gate blocked unlock: confirmToken must strictly equal "${REQUIRED_CONFIRM_TOKEN}".`
    );
  }

  const command = buildUnlockCommand(serial, legacyOem);

  if (dryRun) {
    return {
      status: 'DRY_RUN_READY',
      command,
      serial: serial || 'default-device',
      warning: 'Dry-run mode active. No fastboot command was sent to hardware.'
    };
  }

  const devices = getFastbootDevices();
  const target = serial
    ? devices.find((d) => d.serial === serial)
    : devices[0];

  if (!target) {
    throw new Error('No target device detected in Fastboot mode.');
  }

  const vars = mockVars || inspectBootloaderVars(target.serial);
  if (vars && vars.unlocked) {
    return {
      status: 'ALREADY_UNLOCKED',
      serial: target.serial,
      command
    };
  }

  try {
    const output = execSync(command, { stdio: ['pipe', 'pipe', 'pipe'] })
      .toString()
      .trim();

    return {
      status: 'EXECUTED',
      serial: target.serial,
      command,
      output
    };
  } catch (err) {
    const stderr = err.stderr ? err.stderr.toString().trim() : err.message;
    throw new Error(`Fastboot unlock failed: ${stderr}`);
  }
}

module.exports = {
  REQUIRED_CONFIRM_TOKEN,
  buildUnlockCommand,
  executeBootloaderUnlock
};
