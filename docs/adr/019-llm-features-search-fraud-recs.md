# ADR-019: LLM-Powered Features Across Search, Fraud, and Recommendations

**Status:** Accepted **Date:** 2026-07-17

## Context

Q-commerce search, fraud detection, and recommendations have traditionally used separate ML models and rule-based systems. LLMs now enable a unified semantic understanding layer that improves all three domains simultaneously.

## Decision

Incorporate LLMs (self-hosted via vLLM/TGI) across three tiers:

1. **Search & Discovery:** Qwen2 two-tower model for query-document embeddings. Query classification via Llama 3-8B (Zepto QCL pattern). Hybrid search fusion (BM25 + vector ANN via RRF).
2. **Fraud & Safety:** LLM-augmented anomaly detection over transaction sequences. GPS spoofing detection combining rule-based filters + LLM reasoning.
3. **Recommendations:** Transformer-centered GenRec model (PyTorch v2, Uber Eats pattern). Mixture of Experts ranking with learned gating per user cohort.

## Consequences

- **Gain:** Single semantic model serves multi-vertical search (food, groceries, B2B). LLM reasoning improves fraud detection accuracy beyond rule-based systems. Generative recommendations capture nuance that CF misses.
- **Lose:** LLM inference adds latency (mitigated by pre-computation + caching). Self-hosting requires GPU infrastructure. Model update frequency requires MLOps pipeline.
- **Infrastructure:** Self-hosted vLLM/TGI for inference. Feast feature store for training data. Biweekly model retraining with automated quality gates.
