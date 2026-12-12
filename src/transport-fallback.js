const { execFileSync } = require('child_process');

function runCli(bin, args) {
  return execFileSync(bin, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function parseAdbList(output) {
  if (!output) return [];
  return output
    .split('\n')
    .slice(1)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [serial, state] = line.split(/\s+/);
      return { serial, state };
    });
}

function parseFastbootList(output) {
  if (!output) return [];
  return output
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [serial, state] = line.split(/\s+/);
      return { serial, state: state || 'fastboot' };
    });
}

function connectWirelessAdb(endpoint, runner = runCli) {
  const target = (endpoint || '').trim();
  if (!/^[a-zA-Z0-9.-]+:\d{2,5}$/.test(target)) {
    throw new Error('Invalid wireless endpoint. Expected <ip-or-host>:<port> (e.g., 192.168.1.50:5555)');
  }

  const output = runner('adb', ['connect', target]);
  const connected = /connected to/i.test(output);

  return {
    endpoint: target,
    connected,
    rawOutput: output
  };
}

function resolveDeviceTransport({ wirelessEndpoint, isWsl = Boolean(process.env.WSL_DISTRO_NAME), runner = runCli } = {}) {
  let adbDevices = [];
  try {
    adbDevices = parseAdbList(runner('adb', ['devices']));
  } catch {
    adbDevices = [];
  }

  const onlineAdb = adbDevices.filter((d) => d.state === 'device');
  if (onlineAdb.length > 0) {
    return {
      transport: 'USB_ADB',
      ready: true,
      devices: onlineAdb,
      nextSteps: []
    };
  }

  let fastbootDevices = [];
  try {
    fastbootDevices = parseFastbootList(runner('fastboot', ['devices']));
  } catch {
    fastbootDevices = [];
  }

  if (fastbootDevices.length > 0) {
    return {
      transport: 'FASTBOOT_BOOTLOADER',
      ready: true,
      devices: fastbootDevices,
      nextSteps: [
        'Device is in Fastboot bootloader mode (ADB is unavailable until booted into Android OS).',
        'Use Option 2 (Fastboot Vars) or Option 6/fastboot getvar to inspect bootloader state.'
      ]
    };
  }

  if (wirelessEndpoint) {
    const wifiResult = connectWirelessAdb(wirelessEndpoint, runner);
    if (wifiResult.connected) {
      return {
        transport: 'WIRELESS_ADB_TCP',
        ready: true,
        devices: [{ serial: wifiResult.endpoint, state: 'device' }],
        nextSteps: []
      };
    }
  }

  const unauthorizedAdb = adbDevices.filter((d) => d.state === 'unauthorized' || d.state === 'offline');
  const nextSteps = [];

  if (unauthorizedAdb.length > 0) {
    nextSteps.push(`Device detected in '${unauthorizedAdb[0].state}' state: unlock phone screen and accept the RSA USB debugging prompt.`);
  } else {
    nextSteps.push('Enable Developer Options -> USB Debugging (or Wireless Debugging) on the device.');
    if (isWsl) {
      nextSteps.push('WSL2 detected: attach USB device from Windows PowerShell using `usbipd list` and `usbipd attach --wsl --busid <BUSID>`.');
    }
    nextSteps.push('Or provide a Wireless ADB <ip>:<port> endpoint to connect over Wi-Fi.');
  }

  return {
    transport: 'NONE',
    ready: false,
    devices: [],
    nextSteps
  };
}

module.exports = {
  parseAdbList,
  parseFastbootList,
  connectWirelessAdb,
  resolveDeviceTransport
};
