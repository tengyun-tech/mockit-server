#!/usr/bin/env node
import { startMockServer } from './server.js';

function printHelp() {
  console.log(`mockit-server — Zero-config OpenAPI 3.x Mock HTTP Server

Usage:
  mockit-server --spec <path-or-url> [options]

Options:
  -s, --spec <path|url>   OpenAPI 3.x YAML/JSON file path or URL (required)
  -p, --port <number>     Port to listen on (default: 3000)
  -H, --host <string>     Host to bind (default: 127.0.0.1)
  -d, --delay <ms>        Default response delay in ms (default: 0)
      --no-watch          Disable file watch hot-reload
  -h, --help              Show this help message
`);
}

function parseArgs(argv: string[]) {
  let spec = '';
  let port = 3000;
  let host = '127.0.0.1';
  let delayMs = 0;
  let watchSpec = true;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      printHelp();
      process.exit(0);
    } else if (arg === '-s' || arg === '--spec') {
      spec = argv[++i] ?? '';
    } else if (arg === '-p' || arg === '--port') {
      port = Number(argv[++i] ?? 3000);
    } else if (arg === '-H' || arg === '--host') {
      host = argv[++i] ?? '127.0.0.1';
    } else if (arg === '-d' || arg === '--delay') {
      delayMs = Number(argv[++i] ?? 0);
    } else if (arg === '--no-watch') {
      watchSpec = false;
    } else if (!arg.startsWith('-') && !spec) {
      spec = arg;
    }
  }
  return { spec, port, host, delayMs, watchSpec };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.spec) {
    printHelp();
    console.error('Error: --spec <path-or-url> is required.');
    process.exit(1);
  }

  const running = await startMockServer(opts);
  const spec = running.getSpec();
  console.log(`\n🚀 mockit-server ready at ${running.url}`);
  console.log(`   Spec:   ${spec.title} v${spec.version} (${spec.routes.length} routes)`);
  console.log(`   Routes: ${running.url}/__mockit/routes\n`);

  const shutdown = async () => {
    await running.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('[mockit-server] Fatal:', err instanceof Error ? err.message : err);
  process.exit(1);
});
