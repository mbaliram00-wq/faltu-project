/**
 * MCP stdio server — JSON-RPC 2.0 over stdin/stdout (Roadmap Phase 4).
 * Read-only subset: initialize, tools/list, tools/call. Notifications ignored.
 * Run: MCP_MONOLITH_URL=http://localhost:3000 MCP_TOKEN=<jwt> node dist/server.js
 */
import { createTools, type McpTool, jsonRpcError } from './tools.js';
import { createInterface } from 'node:readline';

const baseUrl = process.env.MCP_MONOLITH_URL ?? 'http://localhost:3000';
const token = process.env.MCP_TOKEN ?? '';

const tools: McpTool[] = createTools({ baseUrl, token });

function reply(id: unknown, result: unknown) {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n');
}

function error(id: unknown, code: number, message: string) {
  process.stdout.write(
    JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } }) + '\n',
  );
}

async function handle(msg: { id?: unknown; method: string; params?: Record<string, unknown> }) {
  switch (msg.method) {
    case 'initialize':
      reply(msg.id, {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'werone-mcp', version: '0.1.0' },
      });
      break;
    case 'notifications/initialized':
      break;
    case 'tools/list':
      reply(msg.id, {
        tools: tools.map((t) => ({
          name: t.name,
          description: t.description,
          inputSchema: t.inputSchema,
        })),
      });
      break;
    case 'tools/call': {
      const p = (msg.params ?? {}) as { name?: unknown; arguments?: Record<string, unknown> };
      const tool = tools.find((t) => t.name === p.name);
      if (!tool) {
        error(msg.id, -32602, `Unknown tool: ${String(p.name)}`);
        break;
      }
      try {
        const out = await tool.run((p.arguments ?? {}) as Record<string, unknown>);
        if (out && typeof out === 'object' && 'isError' in out && (out as { isError: boolean }).isError) {
          reply(msg.id, out);
        } else {
          reply(msg.id, { content: [{ type: 'text', text: JSON.stringify(out, null, 2) }] });
        }
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        reply(msg.id, jsonRpcError(-32000, message));
      }
      break;
    }
    default:
      error(msg.id, -32601, `Method not found: ${msg.method}`);
  }
}

const rl = createInterface({ input: process.stdin, terminal: false });
for await (const line of rl) {
  if (!line.trim()) continue;
  try {
    const msg = JSON.parse(line) as { id?: unknown; method: string; params?: Record<string, unknown> };
    void handle(msg);
  } catch {
    // malformed line — skip, keep the stream alive
  }
}
