const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { parseBootHeader } = require('./boot-parser');

function runFastboot(args) {
  try {
    return execSync(`fastboot ${args}`, { stdio: ['pipe', 'pipe', 'pipe'] })
      .toString()
      .trim();
  } catch (err) {
    return err.stderr ? err.stderr.toString().trim() : null;
  }
}

function getFastbootDevices() {
  const raw = runFastboot('devices');
  if (!raw) return [];

  return raw
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [serial, mode] = line.trim().split(/\s+/);
      return { serial, mode };
    });
}

function inspectBootloaderVars(serial) {
  const prefix = serial ? `-s ${serial}` : '';
  const output = runFastboot(`${prefix} getvar all`);
  if (!output) return null;

  const vars = {};
  output.split('\n').forEach((line) => {
    const match = line.match(/\(bootloader\)\s+([^:]+):\s*(.+)/);
    if (match) {
      vars[match[1].trim()] = match[2].trim();
    }
  });

  return {
    product: vars['product'] || 'unknown',
    unlocked: vars['unlocked'] === 'yes',
    currentSlot: vars['current-slot'] || 'none',
    secure: vars['secure'] === 'yes',
    rawCount: Object.keys(vars).length
  };
}

function stageBootImage(imagePath, workDir = './workspace') {
  if (!fs.existsSync(imagePath)) {
    throw new Error(`Stock boot image not found at: ${imagePath}`);
  }

  const header = parseBootHeader(imagePath);
  if (!header.valid) {
    throw new Error(`Header validation failed: ${header.reason}`);
  }

  if (!fs.existsSync(workDir)) {
    fs.mkdirSync(workDir, { recursive: true });
  }

  const fileName = path.basename(imagePath);
  const stagedPath = path.join(workDir, `staged_${fileName}`);
  fs.copyFileSync(imagePath, stagedPath);

  return {
    stagedPath,
    sizeBytes: fs.statSync(stagedPath).size,
    header,
    readyForPatching: true
  };
}

module.exports = {
  getFastbootDevices,
  inspectBootloaderVars,
  stageBootImage
};
