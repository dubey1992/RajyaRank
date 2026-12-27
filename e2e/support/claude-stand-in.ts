import http from 'node:http';

/** One recorded request body, exactly as the Anthropic SDK sent it (Messages
 *  API shape: model, system, messages, tools, output_config, ...). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type ClaudeCall = any;

/** What one request gets back. `content` is wrapped in a normal Anthropic
 *  message envelope; pass `body`/`status` instead to answer with something
 *  that isn't a well-formed message at all (a provider error, or truncated
 *  JSON, to see how the caller copes). */
export interface AnswerSpec {
  content?: object[];
  stopReason?: string;
  model?: string;
  status?: number;
  body?: string;
  delayMs?: number;
}

export type ClaudeHandler = (body: ClaudeCall, calls: ClaudeCall[]) => AnswerSpec | Promise<AnswerSpec>;

const chatAnswer: AnswerSpec = { content: [{ type: 'text', text: 'Hello from the ordinary tutor chat.' }] };

/** One small HTTP server standing in for the real Claude API, shared by every
 *  e2e spec that needs one. Nothing ever leaves the machine: point the API at
 *  it with ANTHROPIC_API_KEY=local ANTHROPIC_BASE_URL=http://127.0.0.1:<port>.
 *
 *  A spec doesn't get one fixed scenario — it gets `respond()`, to plug in
 *  whatever shape of answer this call needs (plain chat text, a structured
 *  JSON answer for `output_config.format`, a `tool_use` round, a web-search
 *  citation, a deliberate failure or timeout). The `text`/`json`/`toolUse`/
 *  `webSearch`/`citedText` helpers below build the content blocks the real
 *  agent code (apps/api/src/agent/*) expects. */
export class ClaudeStandIn {
  /** Every request body received so far, in the order Claude was called. */
  calls: ClaudeCall[] = [];
  private handler: ClaudeHandler = () => chatAnswer;
  private server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (d) => (raw += d));
    req.on('end', () => {
      void (async () => {
        const body = JSON.parse(raw);
        this.calls.push(body);
        const spec = await this.handler(body, this.calls);
        const send = () => {
          res.statusCode = spec.status ?? 200;
          res.setHeader('content-type', 'application/json');
          if (spec.body !== undefined) return res.end(spec.body);
          res.end(JSON.stringify({
            id: 'msg_1',
            type: 'message',
            role: 'assistant',
            model: spec.model ?? 'fake',
            stop_reason: spec.stopReason ?? 'end_turn',
            usage: { input_tokens: 10, output_tokens: 10 },
            content: spec.content ?? [],
          }));
        };
        if (spec.delayMs) setTimeout(send, spec.delayMs);
        else send();
      })();
    });
  });

  /** Replace what the stand-in answers with. Call again whenever a test needs
   *  different behaviour — there is always exactly one handler in effect. */
  respond(handler: ClaudeHandler): void {
    this.handler = handler;
  }

  /** Clears recorded calls — nothing else. Call from test.beforeEach so one
   *  test's calls never leak into the next; the handler set with `respond()`
   *  is left alone, since most specs set it once for the whole file and read
   *  their own mutable flags (fail, lang, ...) from inside it on every call.
   *  Truncates `calls` in place (not a fresh array) so a spec that
   *  destructured `const { calls } = claude` keeps seeing the same array. */
  reset(): void {
    this.calls.length = 0;
  }

  listen(port = 4556): Promise<void> {
    return new Promise((ok, no) => this.server.once('error', no).listen(port, '127.0.0.1', ok));
  }

  close(): Promise<void> {
    return new Promise((done) => this.server.close(() => done()));
  }
}

export function createClaudeStandIn(): ClaudeStandIn {
  return new ClaudeStandIn();
}

// ── Content-block builders, matching what apps/api/src/agent/* sends back to
//    the browser today. Kept as plain functions, not a DSL, so a spec can mix
//    them with its own one-off blocks when a scenario needs something odd. ──

/** An ordinary assistant text reply. */
export const text = (t: string): object => ({ type: 'text', text: t });

/** The single text block a structured (`output_config.format`) call expects:
 *  its JSON-schema answer, serialized. See topic-session.spec.ts /
 *  tutor-syllabus.spec.ts for the shapes AgentService/SyllabusDraftService
 *  actually ask for. */
export const json = (answer: unknown): object => text(JSON.stringify(answer));

/** One `tool_use` block, for a turn where Claude calls one of the agent's own
 *  tools (e.g. draft_syllabus, build_study_plan) instead of answering yet. */
export const toolUse = (id: string, name: string, input: object): object => ({ type: 'tool_use', id, name, input });

/** The `server_tool_use` + `web_search_tool_result` pair for one web search,
 *  with its hit(s). */
export const webSearch = (id: string, query: string, results: { url: string; title: string }[]): object[] => [
  { type: 'server_tool_use', id, name: 'web_search', input: { query } },
  { type: 'web_search_tool_result', tool_use_id: id, content: results.map((r) => ({ type: 'web_search_result', ...r, encrypted_content: 'x' })) },
];

/** A text block with one citation back to a web-search hit, as `tutor-
 *  accuracy`'s "Check this" / exam-fact answers carry. */
export const citedText = (t: string, cite: { url: string; title: string; cited_text: string }): object => ({
  type: 'text',
  text: t,
  citations: [{ type: 'web_search_result_location', encrypted_index: 'x', ...cite }],
});

/** True for a structured call (`output_config.format` set) — syllabus
 *  drafting, topic lessons/practice/check, study plans. False for an
 *  ordinary chat turn or a tool round. */
export const isStructured = (body: ClaudeCall): boolean => !!body.output_config?.format;

/** The JSON-schema property names a structured call's answer must have. */
export const wantsFields = (body: ClaudeCall): string[] => Object.keys(body.output_config?.format?.schema?.properties ?? {});

/** True when the system prompt is the Hindi (Devanagari) one. */
export const isHindi = (body: ClaudeCall): boolean => !!body.system?.includes?.('Devanagari');

/** True once the API has sent a tool's result back — i.e. this call is the
 *  round AFTER a `tool_use`, not the one asking for it. */
export const hasToolResult = (body: ClaudeCall): boolean => JSON.stringify(body.messages?.at(-1)).includes('tool_result');
