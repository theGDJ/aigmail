import { afterEach, describe, expect, it, vi } from 'vitest';
import { embedText, generateText, generateChat } from '../src/services/assistant/ollamaClient.js';

const jsonResponse = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
afterEach(() => vi.unstubAllGlobals());

describe('local assistant model client', () => {
  it('checks the local model and returns embeddings using loopback without redirects', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(jsonResponse({ model_info: {} })).mockResolvedValueOnce(jsonResponse({ embeddings: [[0.1, 0.2]] }));
    vi.stubGlobal('fetch', fetch);
    expect(await embedText('private sample')).toEqual([0.1, 0.2]);
    expect(fetch).toHaveBeenCalledTimes(2);
    for (const [target, options] of fetch.mock.calls) {
      expect(target).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/api\//);
      expect(options.redirect).toBe('error');
    }
    expect(JSON.parse(fetch.mock.calls[0][1].body)).not.toHaveProperty('input');
  });
  it('refuses a remote model before submitting private text', async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ remote_model: 'remote-model', remote_host: 'https://example.com' }));
    vi.stubGlobal('fetch', fetch);
    await expect(embedText('private sample')).rejects.toThrow('Remote Ollama models');
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][1].body).not.toContain('private sample');
  });
  it('rejects malformed embedding vectors', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(jsonResponse({})).mockResolvedValueOnce(jsonResponse({ embeddings: [[null]] })));
    await expect(embedText('test')).rejects.toThrow('invalid vector');
  });
  it('streams JSON fragments across chunk boundaries', async () => {
    const stream = new ReadableStream({ start(controller) {
      const enc = new TextEncoder();
      controller.enqueue(enc.encode('{"response":"Hel'));
      controller.enqueue(enc.encode('lo"}\n{"response":"!","done":true}\n'));
      controller.close();
    } });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(jsonResponse({})).mockResolvedValueOnce(new Response(stream)));
    const pieces = [];
    for await (const piece of generateText('test')) pieces.push(piece);
    expect(pieces).toEqual(['Hello', '!']);
  });
  it('reports unavailable local servers without logging input', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('connect failed')));
    await expect(embedText('private sample')).rejects.toThrow('Local Ollama is unavailable');
  });
  it('rejects a generation stream that ends without a done event', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(jsonResponse({})).mockResolvedValueOnce(new Response('{"response":"partial"}\n')));
    await expect(async () => { for await (const _ of generateText('test')) {} }).rejects.toThrow('ended unexpectedly');
  });
  it('streams chat messages from local Ollama without tools', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(jsonResponse({})).mockResolvedValueOnce(new Response('{"message":{"content":"Hello"},"done":false}\n{"message":{"content":"!"},"done":true}\n'));
    vi.stubGlobal('fetch', fetch);
    const output = [];
    for await (const piece of generateChat([{ role: 'system', content: 'Follow safety rules' }, { role: 'user', content: 'Hi' }])) output.push(piece);
    expect(output).toEqual(['Hello', '!']);
    const payload = JSON.parse(fetch.mock.calls[1][1].body);
    expect(fetch.mock.calls[1][0]).toContain('/api/chat');
    expect(payload).not.toHaveProperty('tools');
    expect(payload.messages[0].role).toBe('system');
  });
  it('does not submit chat contents to a remote model alias', async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ remote_host: 'https://example.com' }));
    vi.stubGlobal('fetch', fetch);
    await expect(async () => { for await (const _ of generateChat([{ role: 'user', content: 'private email' }])) {} }).rejects.toThrow('Remote Ollama models');
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][1].body).not.toContain('private email');
  });

});
