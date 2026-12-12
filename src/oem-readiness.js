const { execFileSync } = require("child_process");

function readProp(serial, prop) {
  const args = serial ? ["-s", serial, "shell", "getprop", prop] : ["shell", "getprop", prop];
  return execFileSync("adb", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

function evaluateOemReadiness({ oemUnlockSupported, oemUnlockAllowed, verifiedBootState }) {
  const supported = oemUnlockSupported === "1";
  const allowed = oemUnlockAllowed === "1";
  const alreadyUnlocked = verifiedBootState === "orange";

  let status = "BLOCKED";
  let guidance = "Enable Developer Options -> OEM unlocking on the device screen first.";

  if (alreadyUnlocked) {
    status = "ALREADY_UNLOCKED";
    guidance = "Bootloader is already unlocked (verifiedBootState=orange).";
  } else if (!supported) {
    status = "UNSUPPORTED";
    guidance = "Device reports ro.oem_unlock_supported=0 (bootloader unlocking not supported by hardware/carrier).";
  } else if (allowed) {
    status = "READY_TO_UNLOCK";
    guidance = "OEM unlocking is enabled. Safe to reboot to bootloader and run Option 4.";
  }

  return { supported, allowed, alreadyUnlocked, status, guidance };
}

function checkOemUnlockReadiness(serial, propReader = readProp) {
  const oemUnlockSupported = propReader(serial, "ro.oem_unlock_supported");
  const oemUnlockAllowed = propReader(serial, "sys.oem_unlock_allowed");
  const verifiedBootState = propReader(serial, "ro.boot.verifiedbootstate");

  return {
    serial: serial || "default",
    ...evaluateOemReadiness({ oemUnlockSupported, oemUnlockAllowed, verifiedBootState })
  };
}

module.exports = { evaluateOemReadiness, checkOemUnlockReadiness };
