// Optional enrichment of a generated OpenAPI document using a LOCAL LLM
// exposed via an OpenAI-compatible API (e.g. Ollama, LM Studio, llama.cpp).
//
// Fully optional: if the endpoint is unreachable or errors, the document is
// returned unchanged. Configure via env:
//   OPENAI_COMPAT_URL   base URL incl. /v1  (default http://localhost:11434/v1)
//   LOCAL_LLM_MODEL     preferred model tag (optional; auto-resolved otherwise)
//   LOCAL_LLM_API_KEY   optional bearer token (Ollama ignores it)
//   LOCAL_LLM_TIMEOUT_MS per-request timeout (default 30000)

const LLM_URL = (process.env.OPENAI_COMPAT_URL || 'http://localhost:11434/v1').replace(/\/$/, '');
const CONFIGURED_MODEL = process.env.LOCAL_LLM_MODEL || '';
const LLM_KEY = process.env.LOCAL_LLM_API_KEY || 'not-needed';
const TIMEOUT_MS = Number(process.env.LOCAL_LLM_TIMEOUT_MS || 60000);
const CONCURRENCY = Number(process.env.LOCAL_LLM_CONCURRENCY || 3);
// Operations documented per LLM request — fewer round-trips = much faster on local LLMs.
const BATCH_SIZE = Math.max(1, Number(process.env.LOCAL_LLM_BATCH_SIZE || 8));

// Preference order (substring match) when no model is explicitly configured.
// Embedding models are always excluded.
// Ordered for a fast, sensible default; higher-quality/larger models remain
// selectable from the UI picker.
const MODEL_PREFERENCE = [
  'llama3.1', 'llama3.2', 'gemma3', 'qwen2.5-coder',
  'mistral', 'gpt-oss', 'qwen', 'deepseek-coder',
];

function authHeaders() {
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${LLM_KEY}` };
}

async function listModels() {
  try {
    const res = await fetch(`${LLM_URL}/models`, {
      headers: authHeaders(),
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return [];
    const data = await res.json();
    return (data?.data || []).map((m) => m.id).filter(Boolean);
  } catch {
    return [];
  }
}

// Pick a usable model: exact configured/requested tag if present, else the
// first available model matching the preference order, else the first usable one.
function chooseModel(models, preferred) {
  if (preferred && models.includes(preferred)) return preferred;
  const usable = models.filter((m) => !/embed/i.test(m));
  for (const pref of MODEL_PREFERENCE) {
    const hit = usable.find((m) => m.toLowerCase().includes(pref));
    if (hit) return hit;
  }
  return usable[0] || models[0] || null;
}

export async function isLLMAvailable() {
  return (await listModels()).length > 0;
}

// Status payload for the UI: whether a local LLM is reachable, the resolved
// default model, and the full installed model list (for a picker).
export async function llmStatus() {
  const models = await listModels();
  return {
    available: models.length > 0,
    url: LLM_URL,
    model: chooseModel(models, CONFIGURED_MODEL),
    models,
  };
}

/**
 * Enrich operations in-place with summary/description/tags. Non-destructive on failure.
 * @returns {Promise<{applied: boolean, enriched: number, total: number, model?: string, reason?: string}>}
 */
export async function enrichOpenApi(doc, { model } = {}) {
  const models = await listModels();
  if (!models.length) return { applied: false, enriched: 0, total: 0, reason: 'llm_unavailable' };

  const chosen = chooseModel(models, model || CONFIGURED_MODEL);
  if (!chosen) return { applied: false, enriched: 0, total: 0, reason: 'no_model' };

  const ops = [];
  for (const [path, methods] of Object.entries(doc.paths || {})) {
    for (const [method, op] of Object.entries(methods)) ops.push({ path, method, op });
  }

  const batches = [];
  for (let i = 0; i < ops.length; i += BATCH_SIZE) batches.push(ops.slice(i, i + BATCH_SIZE));

  let enriched = 0;
  await runPool(batches, CONCURRENCY, async (batch) => {
    const metas = await describeBatch(batch, chosen);
    if (!metas) return;
    batch.forEach(({ op }, i) => {
      const meta = metas[i];
      if (!meta || typeof meta !== 'object') return;
      if (meta.summary) op.summary = String(meta.summary).slice(0, 120);
      if (meta.description) op.description = String(meta.description);
      if (Array.isArray(meta.tags) && meta.tags.length) op.tags = meta.tags.map(String).slice(0, 5);
      enriched++;
    });
  });

  return {
    applied: enriched > 0,
    enriched,
    total: ops.length,
    model: chosen,
    batches: batches.length,
    batchSize: BATCH_SIZE,
  };
}

// Document a batch of operations in a single LLM request. Returns an array
// aligned to `batch` order (null for entries the model didn't return).
async function describeBatch(batch, model) {
  const listing = batch
    .map((b, i) => `### op${i + 1}\n${compactOperation(b.path, b.method, b.op)}`)
    .join('\n\n');

  const body = {
    model,
    stream: false,
    temperature: 0.2,
    response_format: { type: 'json_object' },
    messages: [
      {
        role: 'system',
        content:
          'You document REST APIs. For EACH operation below, infer its purpose from the method, ' +
          'path, parameters and schemas. Reply with ONLY a JSON object mapping each operation id to ' +
          '{"summary": string (<=80 chars), "description": string, "tags": string[]}. ' +
          'Example: {"op1":{"summary":"...","description":"...","tags":["..."]},"op2":{...}}. ' +
          'Include every id. Use the language of the path/field names when natural, otherwise English.',
      },
      { role: 'user', content: listing },
    ],
  };

  // Larger batches produce more tokens; scale the timeout with batch size.
  const timeout = Math.max(TIMEOUT_MS, batch.length * 9000);

  try {
    const res = await fetch(`${LLM_URL}/chat/completions`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeout),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const parsed = parseJsonLoose(data?.choices?.[0]?.message?.content);
    if (!parsed || typeof parsed !== 'object') return null;
    const pick = Array.isArray(parsed)
      ? (i) => parsed[i]
      : (i) => parsed[`op${i + 1}`] ?? parsed[String(i + 1)] ?? parsed[i];
    return batch.map((_, i) => pick(i) ?? null);
  } catch {
    return null;
  }
}

// Compact, low-token view of an operation for the prompt.
function compactOperation(path, method, op) {
  const lines = [`${method.toUpperCase()} ${path}`];
  if (op.parameters?.length) {
    lines.push(
      'Parameters: ' +
        op.parameters.map((p) => `${p.name} (${p.in}${p.schema?.type ? `, ${p.schema.type}` : ''})`).join(', ')
    );
  }
  const reqSchema = op.requestBody?.content?.['application/json']?.schema;
  if (reqSchema) lines.push('RequestBody: ' + truncate(JSON.stringify(schemaSkeleton(reqSchema)), 400));
  const okRes = op.responses?.['200'] || op.responses?.['201'] || Object.values(op.responses || {})[0];
  const resSchema = okRes?.content?.['application/json']?.schema;
  if (resSchema) lines.push('Response: ' + truncate(JSON.stringify(schemaSkeleton(resSchema)), 600));
  return lines.join('\n');
}

// Strip examples/enums; keep structure + types to minimize tokens.
function schemaSkeleton(schema, depth = 0) {
  if (!schema || typeof schema !== 'object' || depth > 6) return {};
  if (schema.type === 'object' && schema.properties) {
    const props = {};
    for (const [k, v] of Object.entries(schema.properties)) props[k] = schemaSkeleton(v, depth + 1);
    return props;
  }
  if (schema.type === 'array') return [schemaSkeleton(schema.items, depth + 1)];
  return schema.format ? `${schema.type}<${schema.format}>` : schema.type || 'any';
}

function parseJsonLoose(content) {
  if (!content || typeof content !== 'string') return null;
  let s = content.trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) s = fence[1].trim();
  try {
    return JSON.parse(s);
  } catch {
    // fall through: extract the outermost JSON object/array
  }
  const start = s.search(/[[{]/);
  const end = Math.max(s.lastIndexOf('}'), s.lastIndexOf(']'));
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(s.slice(start, end + 1));
  } catch {
    return null;
  }
}

function truncate(str, n) {
  return str.length > n ? `${str.slice(0, n)}…` : str;
}

async function runPool(items, size, worker) {
  const queue = [...items];
  const runners = Array.from({ length: Math.min(size, queue.length) }, async () => {
    while (queue.length) {
      await worker(queue.shift());
    }
  });
  await Promise.all(runners);
}
