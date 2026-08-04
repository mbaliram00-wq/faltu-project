/**
 * MCP Consumer Gateway — read-only tools (Roadmap Phase 4, pulled forward).
 * Each tool proxies to the WerOne monolith HTTP API with a service token.
 * http is injectable for tests (global fetch default).
 */

export interface McpTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  run: (args: Record<string, unknown>) => Promise<unknown>;
}

export interface GatewayConfig {
  baseUrl: string;
  token: string;
  http?: (url: string, init: RequestInit) => Promise<Response>;
}

export function jsonRpcError(code: number, message: string) {
  return { isError: true, content: [{ type: 'text', text: message }] as const };
}

export function createTools(cfg: GatewayConfig): McpTool[] {
  const http = cfg.http ?? ((url, init) => fetch(url, init));

  async function api<T>(path: string, query?: Record<string, string>): Promise<T> {
    const q = new URLSearchParams(query ?? {}).toString();
    const res = await http(`${cfg.baseUrl}${path}${q ? `?${q}` : ''}`, {
      headers: { Authorization: `Bearer ${cfg.token}` },
    });
    if (!res.ok) {
      throw new Error(`API ${res.status}: ${await res.text().catch(() => '')}`);
    }
    return (await res.json()) as T;
  }

  return [
    {
      name: 'search_products',
      description:
        'Search the product catalog of a store by free text. Returns name, price (paisa), availability, category.',
      inputSchema: {
        type: 'object',
        properties: {
          storeId: { type: 'string', description: 'UUID of the store' },
          q: { type: 'string', description: 'search text' },
          category: { type: 'string' },
          limit: { type: 'number' },
        },
        required: ['storeId'],
      },
      run: async (args) => {
        const limit = Number(args.limit ?? 20);
        const res = await api<{ items?: unknown[] }>('/catalog/search', {
          storeId: String(args.storeId),
          ...(args.q ? { q: String(args.q) } : {}),
          ...(args.category ? { category: String(args.category) } : {}),
          ...(limit > 0 ? { limit: String(limit) } : {}),
        });
        return (res.items ?? []).slice(0, 50);
      },
    },
    {
      name: 'get_product',
      description:
        'Look up a single product by id within a store. Returns pricing, availability, category.',
      inputSchema: {
        type: 'object',
        properties: {
          storeId: { type: 'string' },
          productId: { type: 'string' },
        },
        required: ['storeId', 'productId'],
      },
      run: async (args) => {
        const res = await api<{ items?: unknown[] }>('/catalog/search', {
          storeId: String(args.storeId),
          productId: String(args.productId),
        });
        const items = res.items ?? [];
        if (items.length === 0) {
          return jsonRpcError(-32602, `Product ${String(args.productId)} not found in store`);
        }
        return items[0];
      },
    },
    {
      name: 'get_order_status',
      description:
        'Get the current status and item lines of an order (buyer order id). Read-only.',
      inputSchema: {
        type: 'object',
        properties: { orderId: { type: 'string' } },
        required: ['orderId'],
      },
      run: async (args) => {
        const o = await api<{
          id: string;
          status: string;
          totalPaisa?: number;
          items?: { productId: string; quantity: number }[];
        }>(`/orders/${encodeURIComponent(String(args.orderId))}`);
        return {
          orderId: o.id,
          status: o.status,
          totalPaisa: o.totalPaisa,
          items: o.items?.map((i) => ({ productId: i.productId, quantity: i.quantity })),
        };
      },
    },
  ];
}
