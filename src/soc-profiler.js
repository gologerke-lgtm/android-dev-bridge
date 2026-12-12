const { execFileSync } = require("child_process");

function readHardwareProp(serial, prop) {
  const args = serial ? ["-s", serial, "shell", "getprop", prop] : ["shell", "getprop", prop];
  return execFileSync("adb", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

function classifyHardware({ manufacturer, model, platform, hardware, abi }) {
  const mfg = (manufacturer || "Unknown").trim();
  const plat = (platform || "").toLowerCase();
  const hw = (hardware || "").toLowerCase();
  const combined = `${plat} ${hw}`;

  let socVendor = "Unknown / Generic";
  let recommendedProtocol = "Standard Fastboot (fastboot flash)";

  if (/^(msm|sdm|sm|qcom|kona|lahaina|taro|kalama|pineapple)/.test(plat) || hw.includes("qcom")) {
    socVendor = "Qualcomm Snapdragon";
    recommendedProtocol = "Fastboot / Qualcomm Firehose (EDL)";
  } else if (/^(mtd+|mediatek)/.test(plat) || hw.startsWith("mt")) {
    socVendor = "MediaTek (Dimensity / Helio)";
    recommendedProtocol = "Fastboot / MediaTek BROM (SP Flash Tool)";
  } else if (/^(exynos|universald+|s5e)/.test(plat) || hw.includes("exynos") || mfg.toLowerCase() === "samsung") {
    socVendor = mfg.toLowerCase() === "samsung" && !/^(msm|sm|mt)/.test(plat) ? "Samsung Exynos" : "Samsung (Qualcomm/MediaTek Variant)";
    recommendedProtocol = "Samsung Download Mode (Odin / Heimdall)";
  } else if (/^(gsd+|tensor|oriole|raven|cheetah|panther|husky|shiba)/.test(plat) || hw.includes("tensor")) {
    socVendor = "Google Tensor";
    recommendedProtocol = "Standard Google Fastboot (fastboot flash)";
  } else if (/^(ums|spd+|scd+|unisoc)/.test(plat) || hw.includes("unisoc") || hw.includes("spreadtrum")) {
    socVendor = "Unisoc (Spreadtrum)";
    recommendedProtocol = "Fastboot / Unisoc ResearchDownload (FDL)";
  }

  return {
    manufacturer: mfg,
    model: (model || "Unknown").trim(),
    platform: platform || "unknown",
    hardware: hardware || "unknown",
    cpuAbi: abi || "unknown",
    socVendor,
    recommendedProtocol
  };
}

function profileDeviceHardware(serial, propReader = readHardwareProp) {
  const manufacturer = propReader(serial, "ro.product.manufacturer");
  const model = propReader(serial, "ro.product.model");
  const platform = propReader(serial, "ro.board.platform");
  const hardware = propReader(serial, "ro.hardware");
  const abi = propReader(serial, "ro.product.cpu.abi");

  return {
    serial: serial || "default",
    ...classifyHardware({ manufacturer, model, platform, hardware, abi })
  };
}

module.exports = { classifyHardware, profileDeviceHardware };
