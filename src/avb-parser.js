const fs = require('fs');

const AVB_MAGIC = 'AVB0';
const AVB_HEADER_SIZE = 256;

function parseVbmetaHeader(filePath) {
  const fd = fs.openSync(filePath, 'r');
  const buf = Buffer.alloc(AVB_HEADER_SIZE);
  try {
    const bytesRead = fs.readSync(fd, buf, 0, AVB_HEADER_SIZE, 0);
    if (bytesRead < AVB_HEADER_SIZE) {
      return { valid: false, reason: 'File smaller than 256-byte AVB header' };
    }
    const magic = buf.subarray(0, 4).toString('ascii');
    if (magic !== AVB_MAGIC) {
      return { valid: false, reason: 'Missing AVB0 magic header' };
    }
    const requiredLibavbMajor = buf.readUInt32BE(4);
    const requiredLibavbMinor = buf.readUInt32BE(8);
    const rollbackIndex = Number(buf.readBigUInt64BE(112));
    const flags = buf.readUInt32BE(120);
    const releaseString = buf.subarray(128, 176).toString('ascii').replace(/\0+$/, '');

    return {
      valid: true,
      magic,
      requiredLibavbVersion: `${requiredLibavbMajor}.${requiredLibavbMinor}`,
      rollbackIndex,
      flags,
      verificationDisabled: (flags & 2) !== 0,
      releaseString
    };
  } finally {
    fs.closeSync(fd);
  }
}

function createMockVbmetaImage(outPath, opts = {}) {
  const buf = Buffer.alloc(AVB_HEADER_SIZE);
  buf.write(opts.magic ?? AVB_MAGIC, 0, 'ascii');
  buf.writeUInt32BE(opts.major ?? 1, 4);
  buf.writeUInt32BE(opts.minor ?? 2, 8);
  buf.writeBigUInt64BE(BigInt(opts.rollbackIndex ?? 5), 112);
  buf.writeUInt32BE(opts.flags ?? 0, 120);
  buf.write(opts.releaseString ?? 'avbtool 1.2.0', 128, 'ascii');
  fs.writeFileSync(outPath, buf);
  return outPath;
}

module.exports = { parseVbmetaHeader, createMockVbmetaImage };
