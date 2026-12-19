import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { startMockServer } from '../src/server.js';

test('loads example OpenAPI spec, generates mock JSON, and honors x-mock-status', async () => {
  const running = await startMockServer({
    spec: join(process.cwd(), 'examples/openapi.yaml'),
    port: 0,
    watchSpec: false,
    quiet: true,
  });

  try {
    const routesRes = await fetch(`${running.url}/__mockit/routes`);
    assert.equal(routesRes.status, 200);
    const routesBody = (await routesRes.json()) as { routes: unknown[] };
    assert.equal(routesBody.routes.length, 2);

    const usersRes = await fetch(`${running.url}/api/users`);
    assert.equal(usersRes.status, 200);
    const usersBody = (await usersRes.json()) as { total: number; records: { email: string }[] };
    assert.equal(usersBody.total, 42);
    assert.ok(Array.isArray(usersBody.records));
    assert.equal(usersBody.records[0]?.email, 'demo@tengyun.tech');

    const notFoundRes = await fetch(`${running.url}/api/users/123`, {
      headers: { 'x-mock-status': '404' },
    });
    assert.equal(notFoundRes.status, 404);
    const notFoundBody = (await notFoundRes.json()) as { error: string };
    assert.equal(notFoundBody.error, 'User not found');
  } finally {
    await running.close();
  }
});
