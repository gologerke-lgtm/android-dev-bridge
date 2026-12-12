const { execFileSync } = require('child_process');

function runAdbProp(serial, prop) {
  const args = serial ? ['-s', serial, 'shell', 'getprop', prop] : ['shell', 'getprop', prop];
  return execFileSync('adb', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function evaluateSlotHealth({ currentSlot, slotAUnbootable, slotBUnbootable, slotASuccessful, slotBSuccessful, dynamicPartitions }) {
  const normalizedSlot = (currentSlot || '').replace(/^_/, '').toLowerCase() || 'non-ab';
  const isAB = normalizedSlot === 'a' || normalizedSlot === 'b';

  const slots = isAB
    ? {
        a: {
          unbootable: slotAUnbootable === '1' || slotAUnbootable === 'yes',
          successful: slotASuccessful === '1' || slotASuccessful === 'yes'
        },
        b: {
          unbootable: slotBUnbootable === '1' || slotBUnbootable === 'yes',
          successful: slotBSuccessful === '1' || slotBSuccessful === 'yes'
        }
      }
    : null;

  let status = 'HEALTHY';
  const warnings = [];

  if (isAB && slots) {
    const active = slots[normalizedSlot];
    const inactiveKey = normalizedSlot === 'a' ? 'b' : 'a';
    const inactive = slots[inactiveKey];

    if (active.unbootable) {
      status = 'CRITICAL';
      warnings.push(`Active slot _${normalizedSlot} is marked unbootable`);
    } else if (!active.successful) {
      status = 'DEGRADED';
      warnings.push(`Active slot _${normalizedSlot} has not completed a verified successful boot`);
    }

    if (inactive.unbootable) {
      if (status === 'HEALTHY') status = 'DEGRADED';
      warnings.push(`Fallback slot _${inactiveKey} is unbootable (no OTA rollback safety net)`);
    }
  }

  return {
    partitionScheme: isAB ? 'A/B (Seamless)' : 'Legacy Non-A/B',
    activeSlot: isAB ? `_${normalizedSlot}` : 'N/A',
    dynamicPartitions: dynamicPartitions === 'true',
    status,
    slots,
    warnings
  };
}

function inspectSlotHealth(serial, propReader = runAdbProp) {
  const currentSlot = propReader(serial, 'ro.boot.slot_suffix');
  const slotAUnbootable = propReader(serial, 'ro.boot.slot_a.unbootable');
  const slotBUnbootable = propReader(serial, 'ro.boot.slot_b.unbootable');
  const slotASuccessful = propReader(serial, 'ro.boot.slot_a.successful');
  const slotBSuccessful = propReader(serial, 'ro.boot.slot_b.successful');
  const dynamicPartitions = propReader(serial, 'ro.boot.dynamic_partitions');

  const health = evaluateSlotHealth({
    currentSlot,
    slotAUnbootable,
    slotBUnbootable,
    slotASuccessful,
    slotBSuccessful,
    dynamicPartitions
  });

  return {
    serial: serial || 'default',
    ...health
  };
}

module.exports = {
  evaluateSlotHealth,
  inspectSlotHealth
};
