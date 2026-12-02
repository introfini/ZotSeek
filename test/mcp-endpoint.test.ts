import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
// mcp-endpoint imports http-tools, which pulls in modules that touch the
// Zotero global at evaluation time. The stub import MUST stay first.
import './helpers/zotero-stub';
import { handleMcpRequest, ZotSeekMCPEndpoint } from '../src/server/mcp-endpoint';

// Issue #71. The Streamable HTTP transport lets a client open an SSE stream
// with GET; a server without one MUST answer 405. The MCP TypeScript SDK
// accepts 405 and moves on, and treats anything else as a failed stream,
// which Cursor reports as a broken connection.

describe('MCP endpoint: methods other than POST', () => {
  test('declares GET and DELETE so Zotero passes them to init', () => {
    // Zotero answers 400 "Endpoint does not support method" itself, before
    // init runs, for any method missing from supportedMethods.
    const methods = ZotSeekMCPEndpoint.prototype.supportedMethods;
    for (const m of ['POST', 'GET', 'DELETE']) {
      assert.ok(methods.includes(m), m);
    }
  });

  for (const method of ['GET', 'DELETE']) {
    test(`${method} gets 405 with Allow: POST`, async () => {
      const [status, headers] = await handleMcpRequest({
        method,
        headers: { accept: 'text/event-stream' },
        data: null,
      });
      assert.equal(status, 405);
      assert.equal(typeof headers, 'object');
      assert.equal((headers as any).Allow, 'POST');
    });
  }

  test('a non-local Origin is still refused before the method check', async () => {
    const [status] = await handleMcpRequest({
      method: 'GET',
      headers: { origin: 'https://evil.example' },
      data: null,
    });
    assert.equal(status, 403);
  });

  test('POST keeps working', async () => {
    const [status, , body] = await handleMcpRequest({
      method: 'POST',
      headers: {},
      data: { jsonrpc: '2.0', id: 1, method: 'ping' },
    });
    assert.equal(status, 200);
    assert.deepEqual(JSON.parse(body as string), { jsonrpc: '2.0', id: 1, result: {} });
  });
});
