function parseCliArgs(argv = process.argv.slice(2)) {
  const options = {
    mode: 'interactive',
    serial: undefined,
    wireless: undefined,
    image: undefined,
    outDir: './reports',
    json: false
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];

    if (arg === '--help' || arg === '-h') {
      options.mode = 'help';
    } else if (arg === '--check' || arg === '-c') {
      options.mode = 'check';
    } else if (arg === '--report' || arg === '-r') {
      options.mode = 'report';
    } else if (arg === '--mdm') {
      options.mode = 'mdm';
    } else if (arg === '--slots') {
      options.mode = 'slots';
    } else if (arg === '--oem') {
      options.mode = 'oem';
    } else if (arg === '--soc') {
      options.mode = 'soc';
    } else if (arg === '--fleet') {
      options.mode = 'fleet';
    } else if (arg === '--stage') {
      options.mode = 'stage';
      options.image = argv[++i];
    } else if (arg === '--vbmeta') {
      options.mode = 'vbmeta';
      options.image = argv[++i];
    } else if (arg === '--serial' || arg === '-s') {
      options.serial = argv[++i];
    } else if (arg === '--wireless' || arg === '-w') {
      options.wireless = argv[++i];
    } else if (arg === '--out' || arg === '-o') {
      options.outDir = argv[++i] || './reports';
    } else if (arg === '--json') {
      options.json = true;
    } else if (arg.startsWith('--')) {
      throw new Error(`Unknown CLI flag: ${arg}. Run with --help for usage.`);
    }
  }

  if (options.mode === 'stage' && !options.image) {
    throw new Error('Missing boot image path for --stage (e.g., --stage ./valid_boot.img)');
  }
  if (options.mode === 'vbmeta' && !options.image) {
    throw new Error('Missing vbmeta image path for --vbmeta (e.g., --vbmeta ./vbmeta.img)');
  }

  return options;
}

function getCliHelpText() {
  return [
    'Android Dev Bridge CLI - Usage:',
    '  node index.js                      Launch interactive 9-option menu',
    '  node index.js --check              Auto-resolve USB ADB / Fastboot / Wireless transport',
    '  node index.js --report             Generate & export unified JSON + Markdown report',
    '  node index.js --mdm                Inspect read-only Enterprise MDM policy status',
    '  node index.js --slots              Check A/B boot slot & dynamic partition health',
    '  node index.js --stage <boot.img>   Validate header and stage boot image to ./workspace',
    '  node index.js --vbmeta <vbmeta>    Inspect AVB0 header, rollback index & flags',
    '',
    'Options:',
    '  -s, --serial <serial>              Target specific ADB/Fastboot serial',
    '  -w, --wireless <ip:port>           Attempt Wireless ADB TCP/IP fallback',
    '  -o, --out <dir>                    Output directory for --report (default: ./reports)',
    '  --json                             Print machine-readable JSON output to stdout',
    '  -h, --help                         Show this help message'
  ].join('\n');
}

module.exports = {
  parseCliArgs,
  getCliHelpText
};
