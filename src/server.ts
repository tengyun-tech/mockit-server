import { watch, type FSWatcher } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { generateMockFromSchema } from './faker.js';
import { loadSpec, type LoadedSpec, type MockRoute } from './spec.js';

export interface MockServerOptions {
  spec: string;
  port?: number;
  host?: string;
  delayMs?: number;
  watchSpec?: boolean;
  quiet?: boolean;
}

export interface RunningMockServer {
  server: Server;
  url: string;
  getSpec: () => LoadedSpec;
  close: () => Promise<void>;
}

function sendJson(res: ServerResponse, status: number, data: unknown) {
  const body = data === undefined ? '' : JSON.stringify(data, null, 2);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': '*',
  });
  res.end(body);
}

function matchRoute(routes: MockRoute[], method: string, pathname: string) {
  for (const route of routes) {
    if (route.method !== method) continue;
    const m = pathname.match(route.regex);
    if (!m) continue;
    const params: Record<string, string> = {};
    route.paramNames.forEach((name, idx) => {
      params[name] = decodeURIComponent(m[idx + 1] ?? '');
    });
    return { route, params };
  }
  return null;
}

export async function startMockServer(options: MockServerOptions): Promise<RunningMockServer> {
  let loaded = await loadSpec(options.spec);
  const defaultDelay = options.delayMs ?? 0;
  const host = options.host ?? '127.0.0.1';
  const port = options.port ?? 3000;
  const quiet = options.quiet ?? false;

  let watcher: FSWatcher | null = null;
  if ((options.watchSpec ?? true) && !/^https?:\/\//i.test(options.spec)) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    watcher = watch(options.spec, () => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        try {
          loaded = await loadSpec(options.spec);
          if (!quiet) console.log(`[mockit] Reloaded ${loaded.routes.length} routes from ${options.spec}`);
        } catch (err) {
          if (!quiet) console.error(`[mockit] Reload failed:`, err instanceof Error ? err.message : err);
        }
      }, 150);
    });
  }

  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const start = Date.now();
    const method = (req.method || 'GET').toUpperCase();
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

    if (method === 'OPTIONS') {
      sendJson(res, 204, undefined);
      return;
    }

    if (method === 'GET' && url.pathname === '/__mockit/routes') {
      sendJson(res, 200, {
        title: loaded.title,
        version: loaded.version,
        routes: loaded.routes.map((r) => ({ method: r.method, path: r.path, summary: r.summary })),
      });
      return;
    }

    const matched = matchRoute(loaded.routes, method, url.pathname);
    if (!matched) {
      sendJson(res, 404, { error: 'Not Found', method, path: url.pathname });
      if (!quiet) console.log(`[404] ${method} ${url.pathname} (${Date.now() - start}ms)`);
      return;
    }

    const headerDelay = Number(req.headers['x-mock-delay']);
    const delay = Number.isFinite(headerDelay) && headerDelay > 0 ? headerDelay : defaultDelay;
    if (delay > 0) await new Promise((r) => setTimeout(r, delay));

    const wantedStatus = Number(req.headers['x-mock-status'] ?? url.searchParams.get('_status'));
    const chosen =
      (Number.isInteger(wantedStatus) && matched.route.responses.find((r) => r.status === wantedStatus)) ||
      matched.route.responses.find((r) => r.status >= 200 && r.status < 300) ||
      matched.route.responses[0];

    const status = Number.isInteger(wantedStatus) && wantedStatus >= 100 ? wantedStatus : (chosen?.status ?? 200);

    let payload: unknown;
    if (chosen?.example !== undefined) {
      payload = chosen.example;
    } else if (chosen?.schema) {
      payload = generateMockFromSchema(loaded.doc, chosen.schema);
    } else if (status >= 400) {
      payload = { error: `Mocked HTTP ${status}`, path: url.pathname };
    } else {
      payload = { ok: true, params: matched.params };
    }

    sendJson(res, status, status === 204 ? undefined : payload);
    if (!quiet) console.log(`[${status}] ${method} ${url.pathname} (${Date.now() - start}ms)`);
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => resolve());
  });

  const addr = server.address();
  const actualPort = addr && typeof addr === 'object' ? addr.port : port;
  const serverUrl = `http://${host}:${actualPort}`;

  return {
    server,
    url: serverUrl,
    getSpec: () => loaded,
    close: async () => {
      watcher?.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
