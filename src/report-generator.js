const fs = require("fs");
const path = require("path");
const { getBootloaderStatus } = require("./inspector");
const { inspectMdmStatus } = require("./mdm-diagnostics");
const { inspectSlotHealth } = require("./slot-health");
const { resolveDeviceTransport } = require("./transport-fallback");
const { checkOemUnlockReadiness } = require("./oem-readiness");
const { profileDeviceHardware } = require("./soc-profiler");

function safeCollect(fn, fallback) {
  try {
    return { ok: true, data: fn() };
  } catch (err) {
    return { ok: false, error: err.message, data: fallback };
  }
}

function collectUnifiedDiagnostics({ serial, wirelessEndpoint, deps = {} } = {}) {
  const transportFn = deps.resolveDeviceTransport || resolveDeviceTransport;
  const bootloaderFn = deps.getBootloaderStatus || getBootloaderStatus;
  const mdmFn = deps.inspectMdmStatus || inspectMdmStatus;
  const slotFn = deps.inspectSlotHealth || inspectSlotHealth;
  const oemFn = deps.checkOemUnlockReadiness || checkOemUnlockReadiness;
  const socFn = deps.profileDeviceHardware || profileDeviceHardware;

  const transport = transportFn({ wirelessEndpoint });
  const targetSerial = serial || (transport.devices[0] && transport.devices[0].serial) || undefined;
  const hasAdbSession = transport.transport === "USB_ADB" || transport.transport === "WIRELESS_ADB_TCP";

  const bootloader = hasAdbSession
    ? safeCollect(() => bootloaderFn(targetSerial), null)
    : { ok: false, error: "Skipped (no active ADB session)", data: null };

  const soc = hasAdbSession
    ? safeCollect(() => socFn(targetSerial), null)
    : { ok: false, error: "Skipped (no active ADB session)", data: null };

  const oemReadiness = hasAdbSession
    ? safeCollect(() => oemFn(targetSerial), null)
    : { ok: false, error: "Skipped (no active ADB session)", data: null };

  const mdm = hasAdbSession
    ? safeCollect(() => mdmFn(targetSerial), null)
    : { ok: false, error: "Skipped (no active ADB session)", data: null };

  const slotHealth = hasAdbSession
    ? safeCollect(() => slotFn(targetSerial), null)
    : { ok: false, error: "Skipped (no active ADB session)", data: null };

  return {
    generatedAt: new Date().toISOString(),
    targetSerial: targetSerial || "unassigned",
    transport,
    soc,
    oemReadiness,
    bootloader,
    mdm,
    slotHealth
  };
}

function formatMarkdownReport(report) {
  const lines = [
    "# Android Dev Bridge — Unified Diagnostic Report",
    "",
    `- **Generated At:** ${report.generatedAt}`,
    `- **Target Serial:** \`${report.targetSerial}\``,
    `- **Active Transport:** ${report.transport.transport} (${report.transport.ready ? "READY" : "UNAVAILABLE"})`,
    "",
    "## 1. Transport & Connectivity",
    report.transport.devices.length
      ? `- **Detected Devices:** ${report.transport.devices.map((d) => `\`${d.serial}\` (${d.state})`).join(", ")}`
      : "- **Detected Devices:** None",
    ...(report.transport.nextSteps.length
      ? ["- **Recommended Steps:**", ...report.transport.nextSteps.map((s) => `  - ${s}`)]
      : []),
    "",
    "## 2. SoC & Hardware Architecture",
    report.soc && report.soc.ok && report.soc.data
      ? [
          `- **Device:** ${report.soc.data.manufacturer} ${report.soc.data.model}`,
          `- **SoC Family:** ${report.soc.data.socVendor}`,
          `- **Board / ABI:** \`${report.soc.data.platform}\` / \`${report.soc.data.cpuAbi}\``,
          `- **Recommended Flashing Protocol:** ${report.soc.data.recommendedProtocol}`
        ].join("\n")
      : `- *Unavailable:* ${(report.soc && report.soc.error) || "Skipped"}`,
    "",
    "## 3. OEM Unlock Readiness",
    report.oemReadiness && report.oemReadiness.ok && report.oemReadiness.data
      ? [
          `- **Status:** **${report.oemReadiness.data.status}**`,
          `- **Supported / Allowed:** ${report.oemReadiness.data.supported ? "Yes" : "No"} / ${report.oemReadiness.data.allowed ? "Yes" : "No"}`,
          `- **Guidance:** ${report.oemReadiness.data.guidance}`
        ].join("\n")
      : `- *Unavailable:* ${(report.oemReadiness && report.oemReadiness.error) || "Skipped"}`,
    "",
    "## 4. Bootloader & Build Properties",
    report.bootloader.ok && report.bootloader.data
      ? "```json\n" + JSON.stringify(report.bootloader.data, null, 2) + "\n```"
      : `- *Unavailable:* ${report.bootloader.error}`,
    "",
    "## 5. Enterprise MDM & Policy Status",
    report.mdm.ok && report.mdm.data
      ? [
          `- **Enrollment State:** ${report.mdm.data.isManaged ? "ENROLLED" : "UNMANAGED"}`,
          `- **Device Owner:** ${report.mdm.data.deviceOwner || "None"}`,
          `- **Profile Owners:** ${report.mdm.data.profileOwners.length ? JSON.stringify(report.mdm.data.profileOwners) : "None"}`
        ].join("\n")
      : `- *Unavailable:* ${report.mdm.error}`,
    "",
    "## 6. A/B Partition & Slot Health",
    report.slotHealth.ok && report.slotHealth.data
      ? [
          `- **Partition Scheme:** ${report.slotHealth.data.partitionScheme}`,
          `- **Active Slot:** \`${report.slotHealth.data.activeSlot}\``,
          `- **Dynamic Partitions:** ${report.slotHealth.data.dynamicPartitions ? "Yes" : "No"}`,
          `- **Health Status:** **${report.slotHealth.data.status}**`,
          ...(report.slotHealth.data.warnings.length
            ? [`- **Warnings:** ${report.slotHealth.data.warnings.join("; ")}`]
            : [])
        ].join("\n")
      : `- *Unavailable:* ${report.slotHealth.error}`,
    ""
  ];

  return lines.join("\n");
}

function exportDiagnosticReport(report, outDir = "./reports") {
  fs.mkdirSync(outDir, { recursive: true });
  const safeSerial = (report.targetSerial || "unassigned").replace(/[^a-zA-Z0-9_-]/g, "_");
  const stamp = report.generatedAt.replace(/[:.]/g, "-");
  const baseName = `diag_${safeSerial}_${stamp}`;

  const jsonPath = path.join(outDir, `${baseName}.json`);
  const mdPath = path.join(outDir, `${baseName}.md`);

  fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2), "utf8");
  fs.writeFileSync(mdPath, formatMarkdownReport(report), "utf8");

  return { jsonPath, mdPath };
}

module.exports = {
  collectUnifiedDiagnostics,
  formatMarkdownReport,
  exportDiagnosticReport
};
