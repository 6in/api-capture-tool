// Build an OpenAPI 3.0 document for a project by aggregating captured_calls
// per discovered endpoint and inferring schemas. Rule-based / deterministic.

import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { readFile } from 'fs/promises';
import pool from '../db.js';
import { isSensitiveKey, MASK_VALUE } from '../normalize.js';
import { inferSchema } from './infer-schema.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
// server/src/openapi -> project root (where data/bodies lives, see worker-manager.js)
const PROJECT_ROOT = resolve(__dirname, '../../..');

const SAMPLE_LIMIT = 50; // captured_calls sampled per endpoint
const BODY_FILE_LIMIT = 15; // response body files read per (endpoint, status)

const STATUS_TEXT = {
  200: 'OK', 201: 'Created', 202: 'Accepted', 204: 'No Content',
  301: 'Moved Permanently', 302: 'Found', 304: 'Not Modified',
  400: 'Bad Request', 401: 'Unauthorized', 403: 'Forbidden', 404: 'Not Found',
  409: 'Conflict', 422: 'Unprocessable Entity', 429: 'Too Many Requests',
  500: 'Internal Server Error', 502: 'Bad Gateway', 503: 'Service Unavailable',
};

/**
 * @returns {Promise<object|null>} OpenAPI document, or null if project not found.
 */
export async function buildOpenApi(projectId) {
  const projectRes = await pool.query('SELECT * FROM projects WHERE id = $1', [projectId]);
  const project = projectRes.rows[0];
  if (!project) return null;

  const endpointsRes = await pool.query(
    'SELECT * FROM endpoints WHERE project_id = $1 ORDER BY path_pattern, method',
    [projectId]
  );

  const paths = {};
  const usedSchemes = new Set();

  for (const ep of endpointsRes.rows) {
    const callsRes = await pool.query(
      `SELECT url_path, query_params, request_body, request_headers,
              response_status, response_body_path, response_body_preview
       FROM captured_calls WHERE endpoint_id = $1 ORDER BY captured_at DESC LIMIT $2`,
      [ep.id, SAMPLE_LIMIT]
    );
    const calls = callsRes.rows;

    const { path: oaPath, pathParams } = toOpenApiPath(ep.path_pattern);
    const op = await buildOperation(ep, calls, pathParams);
    for (const s of op.__schemes) usedSchemes.add(s);
    delete op.__schemes;

    (paths[oaPath] ||= {})[ep.method.toLowerCase()] = op;
  }

  const doc = {
    openapi: '3.0.3',
    info: {
      title: `${project.name} API`,
      version: '1.0.0',
      description: buildInfoDescription(project),
    },
    servers: [{ url: project.base_url }],
    paths,
  };

  if (usedSchemes.size) {
    const securitySchemes = {};
    if (usedSchemes.has('bearerAuth')) {
      securitySchemes.bearerAuth = { type: 'http', scheme: 'bearer' };
    }
    if (usedSchemes.has('cookieAuth')) {
      securitySchemes.cookieAuth = { type: 'apiKey', in: 'cookie', name: 'session' };
    }
    doc.components = { securitySchemes };
  }

  return doc;
}

async function buildOperation(ep, calls, pathParams) {
  const op = {
    operationId: makeOperationId(ep.method, ep.path_pattern),
    summary: ep.description || '',
    tags: [firstSegment(ep.path_pattern)],
  };
  if (ep.category && ep.category !== 'other') op['x-category'] = ep.category;

  const parameters = [];

  // Path parameters (types inferred from actual URL segments)
  const pathSamples = collectPathParamSamples(calls, pathParams);
  for (const p of pathParams) {
    parameters.push({
      name: p.name,
      in: 'path',
      required: true,
      schema: inferScalarFromStrings(pathSamples[p.name] || []),
    });
  }

  // Query parameters (aggregated across sampled calls)
  const queryAgg = aggregateQuery(calls);
  for (const [name, info] of Object.entries(queryAgg)) {
    parameters.push({
      name,
      in: 'query',
      required: false, // query params are optional unless proven otherwise
      schema: isSensitiveKey(name)
        ? { type: 'string', example: MASK_VALUE }
        : inferScalarFromStrings(info.values),
    });
  }
  if (parameters.length) op.parameters = parameters;

  // Request body
  const reqBodies = calls.map((c) => c.request_body).filter((v) => v !== null && v !== undefined);
  if (reqBodies.length) {
    op.requestBody = {
      content: { 'application/json': { schema: inferSchema(reqBodies) } },
    };
  }

  // Responses grouped by status code
  op.responses = await buildResponses(calls);

  // Security
  const schemes = detectAuthSchemes(calls);
  if (schemes.length) op.security = schemes.map((s) => ({ [s]: [] }));
  op.__schemes = schemes;

  return op;
}

async function buildResponses(calls) {
  const byStatus = {};
  for (const c of calls) {
    const st = c.response_status || 0;
    (byStatus[st] ||= []).push(c);
  }

  const responses = {};
  for (const [status, group] of Object.entries(byStatus)) {
    const bodies = [];
    for (const c of group) {
      if (bodies.length >= BODY_FILE_LIMIT) break;
      const body = await readResponseBody(c);
      if (body !== undefined) bodies.push(body);
    }
    const entry = { description: STATUS_TEXT[status] || 'Response' };
    if (bodies.length) {
      entry.content = { 'application/json': { schema: inferSchema(bodies) } };
    }
    responses[String(status)] = entry;
  }

  if (!Object.keys(responses).length) responses['200'] = { description: 'OK' };
  return responses;
}

async function readResponseBody(call) {
  if (call.response_body_path) {
    try {
      const raw = await readFile(resolve(PROJECT_ROOT, call.response_body_path), 'utf-8');
      return JSON.parse(raw);
    } catch {
      // fall through to preview
    }
  }
  const preview = call.response_body_preview;
  // preview is JSONB: object when body was structured, string when truncated (unreliable → skip)
  if (preview && typeof preview === 'object') return preview;
  return undefined;
}

// --- path handling -------------------------------------------------------

function toOpenApiPath(pattern) {
  const segs = pattern.split('/');
  const seen = {};
  const pathParams = [];
  const out = segs.map((seg, idx) => {
    if (seg.startsWith(':')) {
      const base = seg.slice(1) || 'param';
      seen[base] = (seen[base] || 0) + 1;
      const name = seen[base] === 1 ? base : `${base}_${seen[base]}`;
      pathParams.push({ name, segIndex: idx });
      return `{${name}}`;
    }
    return seg;
  });
  return { path: out.join('/'), pathParams };
}

function collectPathParamSamples(calls, pathParams) {
  const out = {};
  for (const p of pathParams) out[p.name] = [];
  for (const c of calls) {
    if (!c.url_path) continue;
    const segs = c.url_path.split('?')[0].split('/');
    for (const p of pathParams) {
      const val = segs[p.segIndex];
      if (val !== undefined && val !== '') out[p.name].push(val);
    }
  }
  return out;
}

// --- query & scalar inference -------------------------------------------

function aggregateQuery(calls) {
  const agg = {};
  for (const c of calls) {
    const q = c.query_params;
    if (q && typeof q === 'object' && !Array.isArray(q)) {
      for (const [k, v] of Object.entries(q)) {
        (agg[k] ||= { count: 0, values: [] });
        agg[k].count++;
        agg[k].values.push(v);
      }
    }
  }
  return agg;
}

// Query/path values arrive as strings; recover integer/number/boolean when unambiguous.
function inferScalarFromStrings(values) {
  const strs = values.filter((v) => v != null && v !== '').map(String);
  if (!strs.length) return { type: 'string' };
  if (strs.every((s) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s))) {
    return { type: 'string', format: 'uuid', example: strs[0] };
  }
  if (strs.every((s) => /^-?\d+$/.test(s))) return { type: 'integer', example: Number(strs[0]) };
  if (strs.every((s) => /^-?\d*\.\d+$/.test(s))) return { type: 'number', example: Number(strs[0]) };
  if (strs.every((s) => /^(true|false)$/i.test(s))) return { type: 'boolean', example: /^true$/i.test(strs[0]) };
  return { type: 'string', example: strs[0] };
}

function detectAuthSchemes(calls) {
  const set = new Set();
  for (const c of calls) {
    const h = c.request_headers;
    if (h && typeof h === 'object') {
      const keys = Object.keys(h).map((k) => k.toLowerCase());
      if (keys.includes('authorization')) set.add('bearerAuth');
      if (keys.includes('cookie')) set.add('cookieAuth');
    }
  }
  return [...set];
}

// --- naming --------------------------------------------------------------

function makeOperationId(method, pattern) {
  const parts = pattern
    .split('/')
    .filter(Boolean)
    .map((seg) => (seg.startsWith(':') ? `By${cap(seg.slice(1))}` : cap(seg.replace(/[^a-zA-Z0-9]/g, ''))));
  return method.toLowerCase() + parts.join('');
}

function firstSegment(pattern) {
  for (const seg of pattern.split('/').filter(Boolean)) {
    if (!seg.startsWith(':')) return seg.replace(/[^a-zA-Z0-9]/g, '') || 'default';
  }
  return 'default';
}

function cap(s) {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
}

function buildInfoDescription(project) {
  const lines = [];
  if (project.description) lines.push(project.description, '');
  lines.push('_Reverse-engineered from captured API traffic by API Capture Tool._');
  return lines.join('\n');
}
