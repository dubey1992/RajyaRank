import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { claudeFailure, costUsd, createClaudeClient, describeClaudeError } from './claude-client';

/** The real SDK against a local server that fails a set number of times. */
async function askWith(replies: number[]) {
  let calls = 0;
  const server = http.createServer((_req, res) => {
    const status = replies[calls++] ?? replies.at(-1)!;
    res.writeHead(status, { 'content-type': 'application/json', 'retry-after-ms': '5' });
    res.end(JSON.stringify(status === 200 ? { content: [{ type: 'text', text: 'ok' }] } : { type: 'error', error: { type: 'x', message: 'x' } }));
  });
  await new Promise<void>((go) => server.listen(0, '127.0.0.1', go));
  process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    const client = createClaudeClient({ ANTHROPIC_API_KEY: 'k' } as never)!;
    const result = await client.messages.create({ model: 'm', max_tokens: 1, messages: [] }).catch((e: unknown) => e);
    return { calls, result };
  } finally {
    delete process.env.ANTHROPIC_BASE_URL;
    await new Promise((go) => server.close(go));
  }
}

describe('createClaudeClient', () => {
  it('has no client without a key', () => expect(createClaudeClient({ ANTHROPIC_API_KEY: '' } as never)).toBeNull());

  it('tries again after an overload or a rate limit, and answers', async () => {
    const { calls, result } = await askWith([529, 429, 200]);
    expect(calls).toBe(3);
    expect(result).toMatchObject({ content: [{ text: 'ok' }] });
  });

  it('gives up after 3 retries and calls it busy', async () => {
    const { calls, result } = await askWith([529]);
    expect(calls).toBe(4);
    expect(claudeFailure(result)).toBe('busy');
    expect(describeClaudeError(result)).toBe('error 529');
  });

  it('does not retry a rejected key', async () => {
    const { calls, result } = await askWith([401]);
    expect(calls).toBe(1);
    expect(claudeFailure(result)).toBe('unavailable');
  });

  it('leaves our own errors alone', () => {
    expect(claudeFailure(new Error('database'))).toBeNull();
    expect(describeClaudeError(new Error('private detail'))).toBe('unexpected error');
  });
});

describe('costUsd', () => {
  const usage = (input_tokens: number, output_tokens: number) => ({ input_tokens, output_tokens });
  it('uses the price of the model and the prompt size', () => {
    expect(costUsd('claude-haiku-5-5', usage(100_000, 1000))).toBeCloseTo(0.0105, 8);
    expect(costUsd('claude-haiku-5-5', usage(200_000, 1000))).toBeCloseTo(0.1025, 8);
  });
  it('adds one cent for each web search', () => {
    expect(costUsd('claude-haiku-5-5', { ...usage(1000, 0), server_tool_use: { web_search_requests: 2 } } as never)).toBeCloseTo(0.0201, 8);
    expect(costUsd('claude-haiku-5-5', { ...usage(1000, 0), server_tool_use: null } as never)).toBeCloseTo(0.0001, 8);
  });
  it('counts an unknown model at a high price', () => expect(costUsd('new-model', usage(1_000_000, 0))).toBe(10));

  describe('with prompt caching', () => {
    it('is unchanged when cache fields are absent', () => expect(costUsd('claude-haiku-5-5', usage(1000, 100))).toBeCloseTo(costUsd('claude-haiku-5-5', { ...usage(1000, 100), cache_creation_input_tokens: null, cache_read_input_tokens: null }), 10));

    it('charges a cache write at 1.25x the input price', () => {
      // 1000 cache-write tokens at 0.1 * 1.25 USD/million, nothing else.
      expect(costUsd('claude-haiku-5-5', { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 1000 })).toBeCloseTo((1000 * 0.1 * 1.25) / 1_000_000, 10);
    });

    it('charges a cache read at 0.1x the input price for a Haiku model', () => {
      expect(costUsd('claude-haiku-5-5', { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 1000 })).toBeCloseTo((1000 * 0.1 * 0.1) / 1_000_000, 10);
      expect(costUsd('claude-haiku-4-5', { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 1000 })).toBeCloseTo((1000 * 1 * 0.1) / 1_000_000, 10);
    });

    it('charges a cache read at 0.05x the input price for a Sonnet or Opus model', () => {
      expect(costUsd('claude-sonnet-5-6', { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 1000 })).toBeCloseTo((1000 * 2 * 0.05) / 1_000_000, 10);
      expect(costUsd('claude-opus-5-6', { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 1000 })).toBeCloseTo((1000 * 4 * 0.05) / 1_000_000, 10);
    });

    it('charges an unknown model’s cache read at the full input price, not a discount', () => {
      expect(costUsd('new-model', { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 1000 })).toBeCloseTo((1000 * 10) / 1_000_000, 10);
    });

    it('Haiku 5.5’s long-prompt price turns on from cache tokens too, not just uncached input', () => {
      // 60,000 uncached + 50,000 cache-read = 110,000 > 100,000: the long
      // (more expensive) input/output rate applies to all of it, same as if
      // all 110,000 had been ordinary uncached input.
      const withCache = costUsd('claude-haiku-5-5', { input_tokens: 60_000, output_tokens: 1000, cache_read_input_tokens: 50_000 });
      const expected = (60_000 * 0.5 + 50_000 * 0.5 * 0.1 + 1000 * 2.5) / 1_000_000;
      expect(withCache).toBeCloseTo(expected, 10);
      // Below the 100,000 boundary (no cache tokens pushing it over), the
      // same 60,000 uncached input is still priced at the short rate.
      expect(costUsd('claude-haiku-5-5', { input_tokens: 60_000, output_tokens: 1000 })).toBeCloseTo((60_000 * 0.1 + 1000 * 0.5) / 1_000_000, 10);
    });
  });
});
