// Infer an OpenAPI 3.0 Schema Object from an array of sample JS values.
// Deterministic (no AI). Handles nested objects/arrays, nullability,
// enum candidates, string formats, and representative examples.

import { isSensitiveKey, MASK_VALUE } from '../normalize.js';

const MAX_DEPTH = 12;
const MAX_ENUM = 12;
const MAX_EXAMPLE_STR = 160;

const FORMATS = [
  ['uuid', /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i],
  ['date-time', /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}/],
  ['date', /^\d{4}-\d{2}-\d{2}$/],
  ['email', /^[^@\s]+@[^@\s]+\.[^@\s]+$/],
  ['uri', /^https?:\/\/\S+$/i],
];

function jsonType(v) {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  const t = typeof v;
  if (t === 'number') return Number.isInteger(v) ? 'integer' : 'number';
  if (t === 'object') return 'object';
  return t; // 'string' | 'boolean'
}

/**
 * @param {any[]} samples - array of parsed values observed for this position
 * @returns {object} OpenAPI Schema Object
 */
export function inferSchema(samples, depth = 0) {
  const arr = Array.isArray(samples) ? samples : [samples];
  const present = arr.filter((v) => v !== undefined);
  const hasNull = present.some((v) => v === null);
  const nonNull = present.filter((v) => v !== null);

  if (nonNull.length === 0) {
    return hasNull ? { nullable: true } : {};
  }
  if (depth >= MAX_DEPTH) {
    return {};
  }

  const byType = {};
  for (const v of nonNull) {
    const t = jsonType(v);
    (byType[t] ||= []).push(v);
  }
  const types = Object.keys(byType);

  let domType = types[0];
  if (types.length > 1) {
    if (types.every((t) => t === 'integer' || t === 'number')) {
      domType = 'number';
    } else {
      domType = types.reduce((a, b) => (byType[a].length >= byType[b].length ? a : b));
    }
  }

  let schema;
  switch (domType) {
    case 'object':
      schema = inferObject(byType.object, depth);
      break;
    case 'array':
      schema = inferArray(byType.array, depth);
      break;
    case 'string':
      schema = inferString(byType.string);
      break;
    case 'integer':
      schema = inferNumber(nonNull.filter((v) => typeof v === 'number'), true);
      break;
    case 'number':
      schema = inferNumber(nonNull.filter((v) => typeof v === 'number'), false);
      break;
    case 'boolean':
      schema = { type: 'boolean', example: byType.boolean[0] };
      break;
    default:
      schema = {};
  }
  if (hasNull) schema.nullable = true;
  return schema;
}

function inferObject(objs, depth) {
  const presence = {};
  const values = {};
  for (const o of objs) {
    for (const k of Object.keys(o)) {
      presence[k] = (presence[k] || 0) + 1;
      (values[k] ||= []).push(o[k]);
    }
  }
  const properties = {};
  const required = [];
  for (const k of Object.keys(values)) {
    // Never emit real values for credential-like fields (passwords, tokens…).
    properties[k] = isSensitiveKey(k)
      ? { type: 'string', example: MASK_VALUE }
      : inferSchema(values[k], depth + 1);
    if (presence[k] === objs.length) required.push(k);
  }
  const schema = { type: 'object' };
  if (Object.keys(properties).length) schema.properties = properties;
  if (required.length) schema.required = required;
  return schema;
}

function inferArray(arrs, depth) {
  const items = [];
  for (const a of arrs) for (const el of a) items.push(el);
  const schema = { type: 'array' };
  schema.items = items.length ? inferSchema(items, depth + 1) : {};
  return schema;
}

function inferString(strs) {
  const schema = { type: 'string' };
  const clean = strs.filter((s) => typeof s === 'string');
  const distinct = [...new Set(clean)];

  const format = detectFormat(clean);
  if (format) schema.format = format;

  // Enum candidate: small, repeated set of distinct values (not IDs/dates).
  if (!format && distinct.length > 1 && distinct.length <= MAX_ENUM && clean.length >= distinct.length * 2) {
    schema.enum = distinct;
  }

  const ex = distinct.find((s) => typeof s === 'string');
  if (ex !== undefined) schema.example = ex.length > MAX_EXAMPLE_STR ? `${ex.slice(0, MAX_EXAMPLE_STR)}…` : ex;
  return schema;
}

function inferNumber(nums, isInt) {
  const schema = { type: isInt ? 'integer' : 'number' };
  if (nums.length) schema.example = nums[0];
  return schema;
}

function detectFormat(strs) {
  const sample = strs.filter((s) => typeof s === 'string' && s.length);
  if (!sample.length) return null;
  for (const [fmt, re] of FORMATS) {
    if (sample.every((s) => re.test(s))) return fmt;
  }
  return null;
}
