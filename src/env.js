const { execSync } = require('child_process');

function checkBinary(binaryName) {
  try {
    const path = execSync(`which ${binaryName}`, { stdio: ['pipe', 'pipe', 'ignore'] })
      .toString()
      .trim();
    return { installed: true, path };
  } catch {
    return { installed: false, path: null };
  }
}

function verifyEnvironment() {
  const adb = checkBinary('adb');
  const fastboot = checkBinary('fastboot');
  const isWSL = process.platform === 'linux' && Boolean(process.env.WSL_DISTRO_NAME);

  return {
    platform: process.platform,
    isWSL,
    tools: { adb, fastboot },
    ready: adb.installed && fastboot.installed
  };
}

module.exports = { checkBinary, verifyEnvironment };
