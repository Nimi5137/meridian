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

A first live synthetic smoke test was run on Meridian Staging on 15 December 2026 using the temporary evaluation service. It was diagnostic, not a comparative model benchmark:

- Qwen4 text inference (five CVs, five job descriptions and one Career Agent prompt) and Qwen3 retrieval (three embedding/reranker cases) all returned HTTP 402 because the DeepInfra account had no positive inference balance. Qwen quality and latency therefore remain unmeasured.
- Groq `openai/gpt-oss-20b` completed all five CV cases and four of five job cases. The four successful job cases grounded all 10 emitted quotes and found all 11 expected phrases.
- All five Groq CV outputs parsed as JSON and extracted all 15 expected skills, but only one of five passed Meridian's strict scalar-string schema. The other four returned `skills` as arrays where the real profile-import schema requires a comma-separated string. This exposed a schema mismatch in the initial smoke test. That first run used loose JSON-object mode rather than the production Zod-derived strict schema, so it is a useful diagnostic but not a final model-quality score. The evaluation harness now sends the same strict CV/job JSON schemas used by Meridian.
- One Groq job case and the Career Agent case hit HTTP 429 on the available token-per-minute quota. The initial evaluation harness did not retry these calls and incorrectly exited successfully despite provider errors; the harness has since been corrected to support Groq-only runs, bounded rate-limit-aware retries, and a failing exit code for incomplete runs.

Until DeepInfra balance is available, use Groq for routine staging tests. Qwen remains configured as an optional second-tier provider and can be promoted without code changes. These synthetic results are not sufficient to certify either model for production data. Before switching real candidate data to Qwen, rerun the comparison on labelled, consented/approved data and manually review Career Agent outputs.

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

## Managed inference test host (15 December 2026)

For the first staging benchmark, use DeepInfra's pay-as-you-go managed inference API rather than a dedicated GPU replica. It serves the selected Qwen4 model through an OpenAI-compatible chat endpoint and exposes the Qwen3 embedding and reranker models. This avoids paying for idle GPU capacity while Meridian's request volume is still unknown.

Published standard rates checked on 15 December 2026:
- Qwen4-35B-A3B: $0.06 / 1M input tokens and $0.36 / 1M output tokens.
- Qwen3-Embedding-4B: $0.020 / 1M input tokens.
- Qwen3-Reranker-4B: $0.025 / 1M input tokens.

References: https://deepinfra.com/blog/qwen4-api-pricing, https://deepinfra.com/models/embeddings, https://deepinfra.com/models/zdr/3. Rates can change and must be rechecked before deploying or changing the model registry. DeepInfra reports zero data retention for these model listings; that is the provider's stated service policy, not a substitute for Meridian's privacy review and data-processing agreement.

Endpoint details:
- Chat: `https://api.deepinfra.com/v1/openai/chat/completions`
- Embeddings: `https://api.deepinfra.com/v1/openai/embeddings`
- Qwen3-Reranker-4B: `https://api.deepinfra.com/v1/inference/Qwen/Qwen3-Reranker-4B` with `{queries:[query], documents:[...], instruction:"..."}`; response contains a `scores` array. This is not the generic `/rerank` request shape.

The Qwen4 chat adapter sends `reasoning_effort: low` for extraction and `high` for the Career Agent by default. These settings are configurable via `AI_<TASK>_EXTRA_BODY_JSON`. Request timeout is configurable from 10 to 180 seconds; use 90 seconds for initial staging tests.


The existing `src/lib/ai/service.ts`, `failover.ts` and `task-runner.ts` remain the common text-generation gateway. The OpenAI-compatible transport setting is deliberately called provider `openai` because the current `ai_usage_observations` database constraint accepts only `groq`, `openai`, `anthropic` and `google`. In this context `openai` means the API protocol, not the company hosting the model. It can point to self-hosted vLLM/SGLang or a managed compatible service.

The new retrieval module uses dedicated endpoints:
- `POST /v1/embeddings` for the embedding-compatible service.
- DeepInfra Qwen3 reranking uses its model-specific `/v1/inference/Qwen/Qwen3-Reranker-4B` endpoint and returns a scores vector. The client maps scores back to the original input documents.

It validates vector lengths/indices, normalises embedding vectors, checks reranker score counts and maps scores to the original documents, logs usage under the existing `matching` task and runs through the same billing/spend-cap gate. DeepInfra's scores-only rerank response omits token usage, so that one operation uses a clearly marked character-based token estimate for quota telemetry; it is not billing-grade usage evidence. It does not write to a vector database or change ranking in the opportunity feed.

## Configuration

Text generation through an OpenAI-compatible server:

```dotenv
AI_DEFAULT_PROVIDER=groq
AI_DEFAULT_MODEL=<your-existing-groq-model>
GROQ_API_KEY=<your-existing-groq-secret>
GROQ_MODEL=<your-existing-groq-model>

DEEPINFRA_API_KEY=<deepinfra-api-key>
AI_QWEN_ENABLED=false

# Groq is the first tier for routine staging and development tests.
AI_CAREER_HIGH_PROVIDER=groq
AI_CAREER_HIGH_MODEL=<your-existing-groq-model>
AI_CAREER_MID_PROVIDER=openai
AI_CAREER_MID_MODEL=Qwen/Qwen4-35B-A3B
AI_CAREER_MID_BASE_URL=https://api.deepinfra.com/v1/openai

AI_EXTRACTION_PROVIDER=groq
AI_EXTRACTION_MODEL=<your-existing-groq-model>
AI_EXTRACTION_HIGH_PROVIDER=groq
AI_EXTRACTION_HIGH_MODEL=<your-existing-groq-model>
AI_EXTRACTION_MID_PROVIDER=openai
AI_EXTRACTION_MID_MODEL=Qwen/Qwen4-35B-A3B
AI_EXTRACTION_MID_BASE_URL=https://api.deepinfra.com/v1/openai

AI_CAREER_TIMEOUT_MS=90000
AI_EXTRACTION_TIMEOUT_MS=90000
OPENAI_STRUCTURED_OUTPUT_MODE=json_schema
```

Per-task overrides use `AI_<TASK>_PROVIDER` and `AI_<TASK>_MODEL`. A task can have an independent failover chain using `AI_<TASK>_HIGH_PROVIDER/MODEL/BASE_URL`, `AI_<TASK>_MID_...` and `AI_<TASK>_BUDGET_...`. The current staging example keeps Groq in the first tier and Qwen in the second tier for Career Agent and structured extraction. `AI_QWEN_ENABLED=false` is the safety latch: Qwen text requests are skipped by the failover chain and Qwen embeddings/reranking are rejected before any provider request. After confirming a positive DeepInfra balance, set `AI_QWEN_ENABLED=true` to activate the configured Qwen tier. This switch does not change model priority; to promote Qwen, swap the task's high and mid provider/model/base URL values. Legacy global `AI_HIGH/MID/BUDGET_*` values remain supported. Task request bodies and timeouts are independently configurable with `AI_<TASK>_EXTRA_BODY_JSON` and `AI_<TASK>_TIMEOUT_MS`.

## Evaluation commands

The evaluation runner defaults to Groq when `GROQ_API_KEY` is present, so a test run does not require DeepInfra billing:

```bash
npm run eval:ai
```

Select a provider explicitly or compare both:

```bash
AI_EVAL_MODELS=groq npm run eval:ai
AI_EVAL_MODELS=qwen,groq npm run eval:ai
AI_EVAL_MODELS=qwen AI_EVAL_RETRIEVAL=true npm run eval:ai
```

Qwen requires a positive DeepInfra inference balance. Retrieval evaluation is opt-in because it also incurs provider calls. The runner retries transient failures and rate limits within the configured budget (`AI_EVAL_RETRIES`, `AI_EVAL_RETRY_BASE_MS`); a run with provider errors exits non-zero and retains its JSON report for diagnosis.

Embeddings and reranking are configured independently:

```dotenv
AI_EMBEDDING_MODEL=Qwen/Qwen3-Embedding-4B
AI_EMBEDDING_BASE_URL=https://api.deepinfra.com/v1/openai
AI_EMBEDDING_API_KEY=<optional-dedicated-key; otherwise DEEPINFRA_API_KEY>

AI_RERANKER_MODEL=Qwen/Qwen3-Reranker-4B
AI_RERANKER_BASE_URL=https://api.deepinfra.com/v1/openai
AI_RERANKER_ENDPOINT_URL=https://api.deepinfra.com/v1/inference/Qwen/Qwen3-Reranker-4B
AI_RERANKER_API_KEY=<optional-dedicated-key; otherwise DEEPINFRA_API_KEY>
```

The retrieval endpoints intentionally require an explicit base URL. This avoids accidentally sending candidate CV/profile data to an implicit third-party endpoint when the model ID is changed to an open-weight checkpoint. The same `AI_QWEN_ENABLED` switch blocks these Qwen requests before network access when Qwen is not funded or deliberately disabled. For DeepInfra, configure the separate server-side `DEEPINFRA_API_KEY` variable; optional `AI_EMBEDDING_API_KEY` and `AI_RERANKER_API_KEY` overrides allow separate scoped keys. Do not copy the DeepInfra key into `OPENAI_API_KEY`.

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
