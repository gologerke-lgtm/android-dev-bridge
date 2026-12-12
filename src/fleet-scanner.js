const fs = require("fs");
const path = require("path");
const { getConnectedDevices } = require("./inspector");
const { profileDeviceHardware } = require("./soc-profiler");
const { checkOemUnlockReadiness } = require("./oem-readiness");
const { inspectMdmStatus } = require("./mdm-diagnostics");
const { inspectSlotHealth } = require("./slot-health");

function safeProbe(fn, fallback) {
  try {
    return fn();
  } catch {
    return fallback;
  }
}

function runFleetAudit({ deps = {} } = {}) {
  const listFn = deps.getConnectedDevices || getConnectedDevices;
  const socFn = deps.profileDeviceHardware || profileDeviceHardware;
  const oemFn = deps.checkOemUnlockReadiness || checkOemUnlockReadiness;
  const mdmFn = deps.inspectMdmStatus || inspectMdmStatus;
  const slotFn = deps.inspectSlotHealth || inspectSlotHealth;

  const rawDevices = listFn();
  const entries = rawDevices.map((dev) => {
    if (dev.state !== "device") {
      return {
        serial: dev.serial,
        state: dev.state,
        manufacturer: "Unknown",
        model: "Unknown",
        socVendor: "Unavailable",
        oemStatus: "UNAVAILABLE",
        mdmEnrolled: "UNKNOWN",
        slotHealth: "UNAVAILABLE"
      };
    }

    const soc = safeProbe(() => socFn(dev.serial), { manufacturer: "Unknown", model: "Unknown", socVendor: "Unknown" });
    const oem = safeProbe(() => oemFn(dev.serial), { status: "UNKNOWN" });
    const mdm = safeProbe(() => mdmFn(dev.serial), { isManaged: false });
    const slot = safeProbe(() => slotFn(dev.serial), { status: "UNKNOWN" });

    return {
      serial: dev.serial,
      state: dev.state,
      manufacturer: soc.manufacturer,
      model: soc.model,
      socVendor: soc.socVendor,
      oemStatus: oem.status,
      mdmEnrolled: mdm.isManaged ? "ENROLLED" : "UNMANAGED",
      slotHealth: slot.status
    };
  });

  return {
    auditedAt: new Date().toISOString(),
    totalDevices: entries.length,
    onlineDevices: entries.filter((e) => e.state === "device").length,
    devices: entries
  };
}

function formatFleetCsv(audit) {
  const headers = ["serial", "state", "manufacturer", "model", "socVendor", "oemStatus", "mdmEnrolled", "slotHealth"];
  const escapeCell = (val) => `"${String(val ?? "").replace(/"/g, "\"\"")}"`;
  const rows = audit.devices.map((d) => headers.map((h) => escapeCell(d[h])).join(","));
  return [headers.join(","), ...rows].join("\n") + "\n";
}

function exportFleetAudit(audit, outDir = "./reports") {
  fs.mkdirSync(outDir, { recursive: true });
  const stamp = audit.auditedAt.replace(/[:.]/g, "-");
  const jsonPath = path.join(outDir, `fleet_${stamp}.json`);
  const csvPath = path.join(outDir, `fleet_${stamp}.csv`);

  fs.writeFileSync(jsonPath, JSON.stringify(audit, null, 2), "utf8");
  fs.writeFileSync(csvPath, formatFleetCsv(audit), "utf8");

  return { jsonPath, csvPath };
}

module.exports = { runFleetAudit, formatFleetCsv, exportFleetAudit };
