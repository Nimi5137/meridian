# Meridian open-model inference foundation

Status: implementation foundation and model recommendations, 15 December 2026.

## Decision

Meridian should use a model-independent inference boundary and a specialist open-weight stack. A model change should normally require deployment configuration and a model-registry entry, not changes to product workflows.

Recommended candidates (not yet proven on Meridian's private evaluation data):

| Workload | First candidate | Comparator / rationale |
|---|---|---|
| Career Agent and general text generation | `Qwen/Qwen4-35B-A3B` | Main Qwen4 general-purpose open-weight candidate. |
| CV/job extraction | `Qwen/Qwen4-35B-A3B` | Structured JSON generation followed by Zod validation and evidence review. |
| Job/profile embeddings | `Qwen/Qwen3-Embedding-4B` | Multilingual embedding model; compare 8B for retrieval quality. |
| Job shortlist reranking | `Qwen/Qwen3-Reranker-4B` | Dedicated reranker; compare 8B when quality justifies its cost. |
| Complex reasoning baseline | `openai/gpt-oss-20b` | Apache-2.0 open-weight comparison with structured-output/tool-use support. |

The Qwen3 embedding series supports more than 100 languages and publishes dedicated embedding and reranking variants. The 8B embedding model has strong multilingual benchmark results; 4B is the initial quality/latency compromise. gpt-oss-20b is an independent open-weight baseline, not a dependency on the OpenAI API.

Official references:
- Qwen4 release/model card: https://huggingface.co/blog/qwen4 and https://huggingface.co/Qwen/Qwen4-35B-A3B
- Qwen3 embedding/reranker model cards: https://huggingface.co/Qwen/Qwen3-Embedding-4B, https://huggingface.co/Qwen/Qwen3-Embedding-8B, https://huggingface.co/Qwen/Qwen3-Reranker-4B
- GPT-OSS announcement/model card: https://openai.com/index/introducing-gpt-oss/ and https://huggingface.co/openai/gpt-oss-20b
- vLLM OpenAI-compatible server docs: https://docs.vllm.ai/en/latest/serving/openai_compatible_server.html

## Important evaluation caveat

No Meridian-specific model benchmark was executed as part of this infrastructure change. The models above are recommended starting points, not winners certified by private production data. Before switching real candidate data to them, assemble a labelled test set and compare checkpoints using the same prompts, schemas and examples.

Minimum evaluation set:
- CV extraction: varied PDF/DOCX layouts, non-English CVs, date ambiguities, overlapping roles, noisy text, empty fields and deliberately absent information.
- Truthfulness: every generated experience/qualification claim must trace to candidate-confirmed profile evidence. Reject invented claims; do not allow an LLM score to promote unreviewed facts.
- European-language quality: English, Hungarian, German, French, Spanish and other launch-market languages.
- Job retrieval: human-labelled relevant/irrelevant jobs; measure Recall@50, NDCG@10 and precision@10 by role family and language.
- Reranking: compare NDCG@10 and pairwise ordering against human labels.
- Reliability: structured-schema pass rate, index ordering, missing-token-usage behaviour, prompt-injection resilience and malformed provider response handling.
- Operations: p50/p95 latency, throughput under realistic concurrency, memory/GPU requirements, failure rates and fully loaded cost per 1,000 tasks.

Suggested release gates:
- 100% of returned structured objects pass runtime schemas (otherwise retry/fail closed).
- Zero unsupported qualifications or experience claims in the gold-set outputs.
- No material regression in each supported language versus the current baseline.
- Retrieval/reranking beats the current deterministic baseline on the labelled validation set before being wired into user-facing ranking.
- Missing model pricing, missing usage metering, provider failure or quota failure blocks paid/user-data operations.
- Canary a single task family first; keep the prior model and endpoint ready for immediate rollback.

## Provider abstraction

The existing `src/lib/ai/service.ts`, `failover.ts` and `task-runner.ts` remain the common text-generation gateway. The OpenAI-compatible transport setting is deliberately called provider `openai` because the current `ai_usage_observations` database constraint accepts only `groq`, `openai`, `anthropic` and `google`. In this context `openai` means the API protocol, not the company hosting the model. It can point to self-hosted vLLM/SGLang or a managed compatible service.

The new retrieval module uses dedicated endpoints:
- `POST /v1/embeddings`
- `POST /v1/rerank`

It validates vector lengths/indices, normalises embedding vectors, verifies reranker indices, requires reported token usage, logs usage under the existing `matching` task and runs through the same billing/spend-cap gate. It returns vectors/results only; it does not write to a vector database or change ranking in the opportunity feed.

## Configuration

Text generation through an OpenAI-compatible server:

```dotenv
AI_DEFAULT_PROVIDER=openai
AI_DEFAULT_MODEL=Qwen/Qwen4-35B-A3B
OPENAI_API_KEY=your-inference-secret
OPENAI_BASE_URL=https://your-private-inference-host.example/v1
OPENAI_STRUCTURED_OUTPUT_MODE=json_schema
```

Per-task overrides use the existing `AI_CAREER_PROVIDER`, `AI_CAREER_MODEL`, `AI_EXTRACTION_PROVIDER`, `AI_EXTRACTION_MODEL`, etc. Optional `AI_<TASK>_BASE_URL` overrides are supported for tasks routed to the selected provider. The high/mid/budget chain also accepts `AI_HIGH_MODEL`, `AI_MID_MODEL`, `AI_BUDGET_MODEL` and matching `_BASE_URL` values, so separate checkpoints or servers can be used at each failover tier—even when every tier uses the same OpenAI-compatible transport. Explicit tier-level model/endpoint values take precedence over task/provider defaults.

Embeddings and reranking are configured independently:

```dotenv
AI_EMBEDDING_MODEL=Qwen/Qwen3-Embedding-4B
AI_EMBEDDING_BASE_URL=https://your-vllm-host.example/v1
AI_EMBEDDING_API_KEY=your-inference-secret

AI_RERANKER_MODEL=Qwen/Qwen3-Reranker-4B
AI_RERANKER_BASE_URL=https://your-vllm-host.example/v1
AI_RERANKER_API_KEY=your-inference-secret
```

The retrieval endpoints intentionally require an explicit base URL. This avoids accidentally sending candidate CV/profile data to an implicit third-party endpoint when the model ID is changed to an open-weight checkpoint.

All configured models must have an active exact provider/model row in `active_ai_models` with explicit input/output pricing. The gateway fails closed when pricing is absent. For self-hosted inference, set an internal cost allocation based on GPU capacity/utilisation; do not use zero pricing simply because the model weights have no per-token royalty. These are configuration changes for an administrator; this change does not add or apply database migrations or write production secrets.

If using a private internal service URL, keep it on a private network. Public production endpoints must use HTTPS. Credentials must remain server-side.

## How to change models later

1. Deploy or select an inference server that implements the OpenAI-compatible endpoint required by the task.
2. Add the exact model ID and endpoint to deployment secrets/environment.
3. Register explicit pricing for the same provider/model pair in `ai_model_configs`.
4. Run the model's evaluation suite and a controlled canary.
5. For a text model, update the task's model environment variable. For embeddings/reranking, update the dedicated model ID and endpoint after checking output compatibility.
6. Roll back by restoring the previous model ID and endpoint.

Embedding dimension changes require a full vector re-embedding/reindex operation before mixing old and new vectors. Model changes can also change query/document instruction conventions; version these with the index.

## Product safety boundaries

The model is never authoritative for job eligibility, candidate verification, profile provenance, application approval or submission. Deterministic business rules and candidate-confirmed evidence remain authoritative. Generated documents remain subject to factual validation and candidate review. External applications are still submitted manually by the candidate; no autonomous submission is enabled here.
