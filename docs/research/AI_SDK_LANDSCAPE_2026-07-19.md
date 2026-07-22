# AI SDK Landscape — July 2026

**Last Updated:** 2026-07-19

**R1:** Vercel AI SDK v7, Reddit/X sentiment, alternatives comparison
**R2:** MCP commerce ecosystem validation, Salesforce/Shopify MCP, agentic commerce context

---

## Executive Summary

**Verdict:** Vercel AI SDK as thin streaming layer + custom `packages/ai-gateway` remains the right call. The R2 finding: **MCP (Model Context Protocol) has become the commerce standard faster than expected** — Shopify (4 servers), Salesforce (MCP Shopper Service), WooCommerce all ship it. WerOne's MCP Consumer Gateway should be accelerated to Phase 3.

**Three key recommendations:**
1. Stick with AI SDK Core (not Gateway/Workflows) to avoid Vercel lock-in
2. Build `packages/ai-gateway` custom (LiteLLM too heavy, Vercel AI Gateway = lock-in)
3. Accelerate MCP Consumer Gateway — design for both MCP and Google A2A protocols

---

## 1. Vercel AI SDK v7 (June 25, 2026)

**Stats:** ~16M weekly npm | 25,583 GitHub stars | 7,595 commits | Node 22+, ESM-only

### Why It's the Right Choice for WerOne

| Need | How AI SDK v7 Fills It | Lock-in Risk |
|------|------------------------|--------------|
| Streaming chat UI | `useChat()` hook — 20 lines instead of 100+ | None (UI-only) |
| Multi-provider | 100+ models, 16+ providers via single API | Low (swappable) |
| Structured output | `generateObject()` + Zod schemas | None |
| Tool calling | `tool()` + typed `execute` functions | None |
| MCP client | `@ai-sdk/mcp` native — connect to external MCP servers | None (open protocol) |
| Realtime voice | Experimental — speech input/output | Experimental |
| Agent primitives | `ToolLoopAgent`, `WorkflowAgent` (durable execution) | Low (ToolLoopAgent is simple enough) |

### Risks to Track

- **Migration velocity:** v6→v7 in 6 months. Expect v8 late 2026. Budget codemod runs every ~6 months.
- **Node 22 requirement:** Ensure infra (Docker images, pnpm) tracks this.
- **TS-only:** ML inference (Qwen2 embeddings, ONNX) stays Python — architecture doc calls this out correctly.
- **Vercel ecosystem pricing:** AI Gateway / Sandbox / Workflows can cause bills $20→$500. Avoid these — use custom gateway.

### Ecosystem Products (Avoid for lock-in reasons)

| Product | Use | Verdict |
|---------|-----|---------|
| AI Gateway | Hosted model routing | Skip — custom `packages/ai-gateway` |
| Workflow SDK | Durable execution | Monitor — could replace Temporal for simple flows |
| Sandbox | LLM code execution | Skip — not relevant |
| AI Elements | UI components | Evaluate for buyer-app if already on Vercel |
| eve | Agent framework | Monitor — OSS, built on AI SDK |

---

## 2. MCP Commerce Protocol — The New Layer (R2 Finding)

MCP has become the standard for AI agent→commerce platform connectivity faster than anticipated. This directly validates WerOne's planned MCP Consumer Gateway.

### Who Ships MCP Servers Today

| Platform | MCP Coverage | Relevance to WerOne |
|----------|-------------|---------------------|
| **Shopify** | 4 servers: Storefront, Customer Account, Checkout (preview), Dev | Storefront MCP does semantic product search + cart ops — reference design |
| **Salesforce B2C** | MCP Shopper Service. Supports Google A2A + MCP /tools + HTTP SSE | Full agentic shopping: search catalog → build cart → checkout link |
| **WooCommerce** | Community plugin | Self-hosted stores |
| **Stripe** | Payment status, refunds, subscriptions | Payment operations |
| **FastMoss** | TikTok Shop market data | Competitive intel |

### What This Means for WerOne

- **MCP Marketplaces** are "the new storefronts for AI agents" (Vistoya 2026). Brands without MCP-accessible catalogs become invisible to AI-mediated shopping.
- **84% of commerce media leaders** would invest in AI-generated answers and recommendations (Koddi 2026) — creates new ad format opportunity.
- **Design for both MCP and A2A.** Google's Agent-to-Agent protocol is gaining traction alongside MCP.
- **Don't defer to Phase 4.** This is a Phase 3 priority. If competitors launch MCP-first shopping earlier, AI agents will prefer them.

**Additional validation:** NIQ (Jun 2026) — "Agentic commerce is collapsing the traditional funnel." AI agents autonomously discover, evaluate, and purchase products.

---

## 3. Alternatives Comparison

| SDK | Best For | TS-Native | Agents | RAG | Streaming | Eval |
|-----|----------|-----------|--------|-----|-----------|------|
| **Vercel AI SDK** | Streaming UI + multi-provider | ✅ | WorkflowAgent (v7) | Basic (bring vector DB) | ✅ Best | BYO |
| **LangChain.js** | Complex RAG + LangGraph | Partial (Python-first) | LangGraph GA | ✅ 600+ integrations | Manual | LangSmith |
| **Mastra** | TS-native agents + eval | ✅ | `.then().branch().parallel()` | Basic | Via AI SDK | ✅ Built-in |
| **LlamaIndex.TS** | Document-first RAG | ✅ | Agents | ✅ Deep | Manual | LlamaCloud |
| **OpenAI Agents SDK** | OpenAI-only agent workflows | ✅ | Handoffs + sandbox | Basic | Manual | Tracing |
| **FutureAGI** | Eval + tracing on any SDK | ✅ | No | No | No | ✅ Best |

**Verdict:** Vercel AI SDK for streaming/chat. For the Shopping Assistant state graph (Phase 5), evaluate LangGraphJS or Mastra — complexity may justify the upgrade.

---

## 4. Community Sentiment

### Reddit

| Theme | Signal |
|-------|--------|
| "useChat reduces streaming chat from 100+ lines to ~20" | Consistently praised |
| TypeScript DX + Zod best-in-class | Universal agreement |
| Provider swapping with 1-line change | Real win |
| v6→v7 migration churn | "Two major versions in a year" — real friction |
| Node 22+ / ESM-only | Upgrade pain |
| Vercel bills $20→$500 | Real concern — avoid ecosystem products |

### X/Twitter

- **@vercel:** "AI SDK 7 sets the foundation for agents and AI platforms in production"
- **Dax Raad (OpenCode CEO):** "OpenCode uses AI SDK."
- Consensus: SDK is default for TS/React teams; debate is around Vercel ecosystem lock-in

### GitHub

- **q-commerce repos found:** 7 repos (0 stars each — niche/early). Topics: delivery time prediction, demand analysis, dark-store optimization, pricing tracking across Blinkit/Zepto/Instamart. Signal: interest exists but no dominant OSS solution yet.
- **MCP ecosystem repos:** Shopify, Salesforce, Stripe MCP servers all active.

---

## 5. Recommendations for WerOne

### Stack

| Layer | Choice | Rationale |
|-------|--------|-----------|
| Streaming | Vercel AI SDK Core (useChat, streamText) | Not Vercel AI Gateway/Gateway products |
| LLM Gateway | `packages/ai-gateway` (custom, ~200 LOC) | LiteLLM too heavy, Vercel lock-in too risky |
| Local LLM | Ollama + Qwen3-8B | CPU-friendly, tool-calling reliable |
| Cloud LLM | GPT-4o-mini (cheap) / Claude Sonnet (complex) | Industry standard |
| Agents | Start: ToolLoopAgent. Upgrade: LangGraphJS/Mastra | Don't over-invest in multi-agent graphs early |
| Observability | Langfuse (self-hosted) or OpenSearch logs | Already have OpenSearch |
| Vector | pgvector | Already on PostgreSQL |
| Cache | Redis (cosine > 0.95) | Already deployed |
| MCP | `@ai-sdk/mcp` + custom server | Standard protocol — build for both MCP and A2A |

### Risk Mitigation

| Risk | Mitigation |
|------|------------|
| AI SDK v8 migration (late 2026) | Budget 2-3 day codemod. Pin to v7 during Phase A. |
| Vercel ecosystem pricing creep | Custom gateway. No Vercel AI Gateway/Workflows/Sandbox. |
| Node 22 requirement | Pin Docker base images, migrate pnpm. |
| TS-only limitation | Python for Qwen2/ONNX inference. Vercel AI SDK for streaming only. |

### New R2 Recommendations

1. **Accelerate MCP Consumer Gateway to Phase 3.** Shopify + Salesforce + WooCommerce all ship MCP. This is no longer speculative.
2. **Design all APIs for machine-readability** from day one. JSON-LD + schema.org. AI agents will query catalog, cart, checkout.
3. **Monitor agentic commerce measurement.** Koddi: 84% of commerce media leaders investing in AI-generated answer placement. New ad format opportunity for WerOne's retail media platform.

---

## Sources

**Round 1:** vercel/ai (GitHub, 25.6k stars), vercel.com/blog/ai-sdk-7, futureagi.com comparison, tooldirectory.ai review, reddit.com/r/nextjs, reddit.com/r/sideprojects, reddit.com/r/vercel, yage.ai Vercel AI Cloud survey, chatforest.com production stack guide

**Round 2:** shopify.dev/docs/apps/build/storefront-mcp, developer.salesforce.com MCP Shopper Service guide, fastmoss.com MCP for ecommerce, vistoya.com MCP Marketplaces, commercetools.com 7 AI Trends, invisibletech.ai agentic commerce, nielseniq.com New Rules of Commerce, Koddi State of Agentic Commerce, github.com/topics/quick-commerce (15+ repos)
