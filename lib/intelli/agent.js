// PocketPad Intelli — LLM agent loop
//
// Runs the assistant turn: stream the model's reply, execute any editor tools
// it asks for, feed the results back, and repeat until the model stops
// calling tools. Kept out of index.html so it can be unit tested and so the
// app script stays manageable.

import { TOOLS, executeTool, describeTool } from './tools.js';

const DEFAULT_MAX_ROUNDS = 8;
const MAX_TOOL_CALLS = 40;
const RESULT_LIMIT = 12000;
const COMPACT_LIMIT = 400;
const COMPACT_KEEP = 4;

// Read-only calls are safe to run in parallel — big latency win on mobile.
const PARALLEL_TOOLS = new Set([
  'list_tabs', 'read_file', 'get_selection', 'list_symbols',
  'find_definition', 'find_references', 'get_diagnostics', 'search_files',
]);

/** Compact, model-friendly rendering of a tool result. */
export function formatToolResult(res, maxChars = RESULT_LIMIT) {
  if (!res || typeof res !== 'object') return String(res ?? '');
  if (res.ok === false) return 'ERROR: ' + (res.error || 'unknown error');
  const { ok, ...rest } = res;
  let text;
  try { text = JSON.stringify(rest); }
  catch { text = String(rest); }
  return text.length > maxChars
    ? text.slice(0, maxChars) + `… (truncated, ${text.length} chars total)`
    : text;
}

/** Shrink old tool results so the payload stays small across rounds. */
function compactTurns(turns) {
  let seen = 0;
  for (let i = turns.length - 1; i >= 0; i--) {
    const t = turns[i];
    if (t.role !== 'tool' || typeof t.result !== 'string') continue;
    seen++;
    if (seen > COMPACT_KEEP && t.result.length > COMPACT_LIMIT) {
      t.result = t.result.slice(0, COMPACT_LIMIT) + '… (compacted)';
    }
  }
}

/**
 * Run one assistant turn.
 *
 * @param {object}   o
 * @param {object}   o.mod        the llm.js module
 * @param {object}   o.cfg        LLM configuration
 * @param {Array}    o.turns      conversation turns (mutated in place)
 * @param {Array}   [o.tools]     tool definitions to expose
 * @param {boolean} [o.useTools]  false → the model gets no tools at all
 * @param {Function}[o.onText]    (allText, roundText) => void
 * @param {Function}[o.onToolStart] (call, label) => void
 * @param {Function}[o.onToolEnd] (call, result) => void
 * @param {AbortSignal}[o.signal]
 * @returns {Promise<{text: string, turns: Array, toolCalls: Array}>}
 */
export async function runAgentTurn({
  mod,
  cfg,
  turns,
  tools = TOOLS,
  useTools = true,
  onText,
  onToolStart,
  onToolEnd,
  signal,
  maxRounds = DEFAULT_MAX_ROUNDS,
}) {
  let text = '';
  const allToolCalls = [];

  // The extra final round has tools disabled so the user always gets a
  // summary instead of "empty response" when the round cap is reached.
  for (let round = 0; round <= maxRounds; round++) {
    const finalRound = round === maxRounds;
    const stream = mod.streamCompletion(cfg, {
      turns,
      tools: useTools && !finalRound ? tools : null,
      signal,
    });

    let roundText = '';
    let calls = [];

    for await (const ev of stream) {
      if (ev.type === 'text') {
        roundText += ev.text;
        text += ev.text;
        if (onText) onText(text, roundText);
      } else if (ev.type === 'tool_calls') {
        calls = ev.calls || [];
      }
    }

    // No tool calls → the model is done talking.
    if (!calls.length || finalRound) break;

    if (allToolCalls.length + calls.length > MAX_TOOL_CALLS) {
      calls = calls.slice(0, Math.max(0, MAX_TOOL_CALLS - allToolCalls.length));
      turns.push({ role: 'user', text: 'Tool call limit reached. Stop calling tools and give your final answer now.' });
      if (!calls.length) continue;
    }

    // Record what the model asked for, then run it.
    turns.push({ role: 'assistant', text: roundText, toolCalls: calls });
    allToolCalls.push(...calls);

    const parallel = calls.length > 1 && calls.every(c => PARALLEL_TOOLS.has(c.name));
    if (parallel) {
      calls.forEach(c => { if (onToolStart) onToolStart(c, describeTool(c.name, c.arguments)); });
      const results = await Promise.all(calls.map(async (c) => {
        try { return await executeTool(c.name, c.arguments); }
        catch (e) { return { ok: false, error: e?.message || String(e) }; }
      }));
      results.forEach((res, i) => {
        if (onToolEnd) onToolEnd(calls[i], res);
        turns.push({
          role: 'tool',
          toolCallId: calls[i].id,
          name: calls[i].name,
          result: formatToolResult(res),
        });
      });
    } else {
      for (const call of calls) {
        if (onToolStart) onToolStart(call, describeTool(call.name, call.arguments));
        let res;
        try {
          res = await executeTool(call.name, call.arguments);
        } catch (e) {
          res = { ok: false, error: e?.message || String(e) };
        }
        if (onToolEnd) onToolEnd(call, res);
        turns.push({
          role: 'tool',
          toolCallId: call.id,
          name: call.name,
          result: formatToolResult(res),
        });
      }
    }

    compactTurns(turns);
    if (round === maxRounds - 1) {
      turns.push({ role: 'user', text: 'Final round: stop calling tools and give a concise summary of what you did.' });
    }
  }

  return { text, turns, toolCalls: allToolCalls };
}

export { TOOLS, executeTool, describeTool };
export default { runAgentTurn, formatToolResult, TOOLS, executeTool, describeTool };
