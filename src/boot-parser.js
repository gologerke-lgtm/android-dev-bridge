const fs = require('fs');

const ANDROID_BOOT_MAGIC = 'ANDROID!';

function parseBootHeader(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`File not found: ${filePath}`);
  }

  const fd = fs.openSync(filePath, 'r');
  const headerBuf = Buffer.alloc(64);
  fs.readSync(fd, headerBuf, 0, 64, 0);
  fs.closeSync(fd);

  const magic = headerBuf.subarray(0, 8).toString('ascii');
  const isValidMagic = magic === ANDROID_BOOT_MAGIC;

  if (!isValidMagic) {
    return {
      valid: false,
      magicDetected: magic.replace(/[^\x20-\x7E]/g, '.'),
      reason: 'Missing ANDROID! boot magic header'
    };
  }

  const kernelSize = headerBuf.readUInt32LE(8);
  const kernelAddr = '0x' + headerBuf.readUInt32LE(12).toString(16);
  const ramdiskSize = headerBuf.readUInt32LE(16);
  const ramdiskAddr = '0x' + headerBuf.readUInt32LE(20).toString(16);
  const pageSize = headerBuf.readUInt32LE(36);
  const headerVersion = headerBuf.readUInt32LE(40);

  return {
    valid: true,
    magic,
    headerVersion,
    pageSize,
    kernelSize,
    kernelAddr,
    ramdiskSize,
    ramdiskAddr
  };
}

function createValidMockBootImage(outputPath = './valid_boot.img') {
  const buf = Buffer.alloc(4096);
  buf.write(ANDROID_BOOT_MAGIC, 0, 'ascii');
  buf.writeUInt32LE(16777216, 8);   // 16 MB kernel size
  buf.writeUInt32LE(0x00008000, 12); // Kernel load addr
  buf.writeUInt32LE(4194304, 16);  // 4 MB ramdisk size
  buf.writeUInt32LE(0x01000000, 20); // Ramdisk load addr
  buf.writeUInt32LE(4096, 36);       // Page size (4096 bytes)
  buf.writeUInt32LE(2, 40);          // Boot header v2

  fs.writeFileSync(outputPath, buf);
  return outputPath;
}

module.exports = { parseBootHeader, createValidMockBootImage };
