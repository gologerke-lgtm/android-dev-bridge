const { execSync } = require('child_process');

function runCommand(cmd) {
  try {
    return execSync(cmd, { stdio: ['pipe', 'pipe', 'pipe'] }).toString().trim();
  } catch (err) {
    return null;
  }
}

function getConnectedDevices() {
  const raw = runCommand('adb devices -l');
  if (!raw) return [];

  return raw
    .split('\n')
    .slice(1)
    .filter((line) => line.trim() && !line.includes('offline'))
    .map((line) => {
      const parts = line.trim().split(/\s+/);
      return {
        serial: parts[0],
        state: parts[1],
        details: parts.slice(2).join(' ')
      };
    });
}

function getBootloaderStatus(serial) {
  const prefix = serial ? `adb -s ${serial}` : 'adb';
  const lockState = runCommand(`${prefix} shell getprop ro.boot.flash.locked`);
  const oemAllowed = runCommand(`${prefix} shell getprop sys.oem_unlock_allowed`);
  const activeSlot = runCommand(`${prefix} shell getprop ro.boot.slot_suffix`);
  const verifiedBoot = runCommand(`${prefix} shell getprop ro.boot.verifiedbootstate`);

  return {
    isLocked: lockState === '1',
    oemUnlockAllowed: oemAllowed === '1',
    activeSlot: activeSlot || 'non-A/B',
    verifiedBootState: verifiedBoot || 'unknown'
  };
}

module.exports = { getConnectedDevices, getBootloaderStatus };
