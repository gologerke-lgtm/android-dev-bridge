const { execFileSync } = require('child_process');

function runAdbCommand(serial, args) {
  const fullArgs = serial ? ['-s', serial, ...args] : args;
  return execFileSync('adb', fullArgs, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function parseDevicePolicyDump(rawOutput) {
  if (!rawOutput || typeof rawOutput !== 'string') {
    return {
      isManaged: false,
      deviceOwner: null,
      profileOwners: [],
      activeAdmins: []
    };
  }

  const deviceOwnerMatch = rawOutput.match(/Device Owner:\s*\n\s*admin=([^\s\n]+)/i);
  const deviceOwner = deviceOwnerMatch ? deviceOwnerMatch[1].trim() : null;

  const profileOwners = [];
  const profileRegex = /Profile Owner \(User (\d+)\):\s*\n\s*admin=([^\s\n]+)/gi;
  let profileMatch;
  while ((profileMatch = profileRegex.exec(rawOutput)) !== null) {
    profileOwners.push({
      userId: Number(profileMatch[1]),
      admin: profileMatch[2].trim()
    });
  }

  const activeAdmins = [];
  const adminRegex = /([a-zA-Z0-9_.]+\/[a-zA-Z0-9_.$]+):/g;
  let adminMatch;
  while ((adminMatch = adminRegex.exec(rawOutput)) !== null) {
    const component = adminMatch[1].trim();
    if (!activeAdmins.includes(component)) {
      activeAdmins.push(component);
    }
  }

  return {
    isManaged: Boolean(deviceOwner || profileOwners.length > 0),
    deviceOwner,
    profileOwners,
    activeAdmins
  };
}

function inspectMdmStatus(serial, runner = runAdbCommand) {
  const rawDump = runner(serial, ['shell', 'dumpsys', 'device_policy']);
  const parsed = parseDevicePolicyDump(rawDump);

  return {
    serial: serial || 'default',
    ...parsed
  };
}

module.exports = {
  parseDevicePolicyDump,
  inspectMdmStatus
};
