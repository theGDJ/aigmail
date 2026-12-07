// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { streamAssistant } from './assistantStream.js';
afterEach(() => vi.unstubAllGlobals());

describe('streaming assistant client', () => {
  it('reads split NDJSON events and includes cookies and CSRF', async () => {
    vi.stubGlobal('document', { cookie: 'ams_csrf=test-token' });
    const body = new ReadableStream({ start(controller) {
      const enc = new TextEncoder();
      controller.enqueue(enc.encode('{"type":"delta","text":"Hel'));
      controller.enqueue(enc.encode('lo"}\n{"type":"done"}\n')); controller.close();
    } });
    const fetchMock = vi.fn().mockResolvedValue(new Response(body)); vi.stubGlobal('fetch', fetchMock);
    const events = []; for await (const event of streamAssistant('hi', [], new AbortController().signal)) events.push(event);
    expect(events).toEqual([{ type: 'delta', text: 'Hello' }, { type: 'done' }]);
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ credentials: 'include', headers: { 'X-CSRF-Token': 'test-token' } });
  });
  it('surfaces errors sent as stream events', async () => {
    vi.stubGlobal('document', { cookie: '' });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{"type":"error","code":"MODEL_UNAVAILABLE","message":"Start Ollama"}\n')));
    await expect(async () => { for await (const _ of streamAssistant('hi', [], new AbortController().signal)) {} }).rejects.toMatchObject({ code: 'MODEL_UNAVAILABLE', message: 'Start Ollama' });
  });
  it('rejects truncated responses', async () => {
    vi.stubGlobal('document', { cookie: '' });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{"type":"delta","text":"partial"}\n')));
    await expect(async () => { for await (const _ of streamAssistant('hi', [], new AbortController().signal)) {} }).rejects.toThrow('ended unexpectedly');
  });
});
