import { createConsumerAgent, TOOL_SCHEMAS } from './consumer-tools.js';
import type { AgentImpls, AgentTier, AgentCallResult, ToolName } from './consumer-tools.js';

/** C.4 — MCP JSON-RPC 2.0 envelope over the consumer agent (headless core;
 *  Streamable-HTTP transport is the external seam). Google A2A protocol is a
 *  future adapter over the same tool layer. */

export const MCP_VERSION = '2025-03-26';

export interface McpRequest {
  jsonrpc: '2.0';
  /** absent = notification (JSON-RPC 2.0: no response sent) */
  id?: number | string;
  method: string;
  params?: Record<string, unknown>;
}

export interface McpResponse {
  jsonrpc: '2.0';
  id: number | string | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

export interface McpSession {
  tier: AgentTier;
  call: (req: McpRequest) => Promise<McpResponse | undefined>;
  auditLog: () => unknown[];
}

const TOOL_DESCRIPTIONS: Record<ToolName, string> = {
  search_products: 'Search the catalog by natural-language query.',
  create_cart: 'Create an empty cart for a store.',
  add_line_item: 'Add a product to a cart.',
  calculate_totals: 'Compute cart totals in paisa.',
  authorize_payment: 'Authorize payment for a cart.',
  complete_checkout: 'Complete checkout, producing an order.',
  reorder_from_history: 'Pick the best past order to reorder (recency + stock + typical hour).',
  voice_order: 'Parse a voice utterance into intent + item list; fallback escalates to human.',
};

export function createMcpSession(opts: { tier: AgentTier; impls: AgentImpls }): McpSession {
  const agent = createConsumerAgent({ tier: opts.tier, impls: opts.impls });
  const jsonSchemaFor = (rules: Record<string, { max?: number; min?: number; required?: boolean }>) => {
    const required: string[] = [];
    const properties: Record<string, unknown> = {};
    for (const [field, rule] of Object.entries(rules)) {
      if (rule.required) required.push(field);
      properties[field] =
        rule.min !== undefined
          ? { type: 'integer', minimum: rule.min, maximum: rule.max }
          : { type: 'string', maxLength: rule.max };
    }
    return { type: 'object', properties, required };
  };
  const tools = (Object.keys(TOOL_SCHEMAS) as ToolName[]).map((name) => ({
    name,
    description: TOOL_DESCRIPTIONS[name],
    inputSchema: jsonSchemaFor(TOOL_SCHEMAS[name]),
  }));

  return {
    tier: opts.tier,
    auditLog: agent.auditLog,
    async call(req) {
      const id = req?.id ?? null;
      if (id === null) return undefined; // notification: no response per JSON-RPC 2.0
      if (req?.method === 'initialize') {
        return { jsonrpc: '2.0', id, result: { protocolVersion: MCP_VERSION, capabilities: { tools: true } } };
      }
      if (req?.method === 'tools/list') {
        return { jsonrpc: '2.0', id, result: { tools } };
      }
      if (req?.method === 'tools/call') {
        const params = req.params;
        const name = params?.name as ToolName | undefined;
        const args = params?.arguments as Record<string, unknown> | undefined;
        if (typeof name !== 'string' || !Object.hasOwn(TOOL_SCHEMAS, name) || typeof args !== 'object' || args === null) {
          return { jsonrpc: '2.0', id, error: { code: -32602, message: 'Invalid params: name + arguments required' } };
        }
        const res: AgentCallResult = await agent.call({ tool: name, params: args });
        if (!res.ok) {
          return { jsonrpc: '2.0', id, error: { code: -32000, message: 'tool failed', data: { code: res.code } } };
        }
        return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(res.data) }] } };
      }
      return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${req?.method ?? '(none)'}` } };
    },
  };
}

export async function handleJsonRpc(session: McpSession, req: McpRequest): Promise<McpResponse | undefined> {
  return session.call(req);
}
