import express, { Router } from 'express';
import { stringify as yamlStringify } from 'yaml';
import swaggerUiDist from 'swagger-ui-dist';
import pool from '../db.js';
import { buildOpenApi } from '../openapi/generate.js';
import { enrichOpenApi, llmStatus } from '../openapi/enrich-llm.js';

const router = Router();

// Swagger UI static assets served locally (offline) at /api/openapi/_swagger-assets/*
const SWAGGER_DIR = swaggerUiDist.getAbsoluteFSPath();
router.use('/_swagger-assets', express.static(SWAGGER_DIR));

// Local-LLM availability + installed models (UI toggles the enrich option on this).
router.get('/llm-status', async (_req, res) => {
  res.json(await llmStatus());
});

// Standalone Swagger UI page (opened in a new tab). Renders the project's spec.
//   ?enrich=true&model=...  passed through to the spec request
router.get('/:projectId/viewer', async (req, res) => {
  const { rows } = await pool.query('SELECT name FROM projects WHERE id = $1', [req.params.projectId]);
  if (!rows.length) return res.status(404).send('Project not found');

  const params = new URLSearchParams({ format: 'json' });
  if (req.query.enrich === 'true' || req.query.enrich === '1') {
    params.set('enrich', 'true');
    if (req.query.model) params.set('model', String(req.query.model));
  }
  const specUrl = `/api/openapi/${encodeURIComponent(req.params.projectId)}?${params.toString()}`;
  const title = `${rows[0].name} API — OpenAPI`;

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(`<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <link rel="stylesheet" href="/api/openapi/_swagger-assets/swagger-ui.css" />
  <style>body { margin: 0; }</style>
</head>
<body>
  <div id="swagger-ui"></div>
  <script src="/api/openapi/_swagger-assets/swagger-ui-bundle.js"></script>
  <script>
    window.ui = SwaggerUIBundle({
      url: ${JSON.stringify(specUrl)},
      dom_id: '#swagger-ui',
      deepLinking: true,
      docExpansion: 'list',
      defaultModelsExpandDepth: 1,
      supportedSubmitMethods: [],
    });
  </script>
</body>
</html>`);
});

// Generate an OpenAPI spec for a project.
//   ?enrich=true  run optional local-LLM enrichment
//   ?format=json  return JSON instead of YAML
router.get('/:projectId', async (req, res) => {
  const enrich = req.query.enrich === 'true' || req.query.enrich === '1';
  const format = (req.query.format || 'yaml').toLowerCase();

  const doc = await buildOpenApi(req.params.projectId);
  if (!doc) return res.status(404).json({ error: 'Project not found' });

  let enrichResult = { applied: false };
  if (enrich) {
    enrichResult = await enrichOpenApi(doc, { model: req.query.model }).catch(() => ({ applied: false, reason: 'error' }));
  }
  res.setHeader('X-OpenAPI-Enriched', String(enrichResult.applied));
  if (enrichResult.model) res.setHeader('X-OpenAPI-Model', enrichResult.model);

  const slug =
    (doc.info.title || 'api')
      .replace(/[^a-zA-Z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .toLowerCase() || 'api';

  if (format === 'json') {
    res.setHeader('Content-Disposition', `attachment; filename="${slug}-openapi.json"`);
    return res.json(doc);
  }

  const yaml = yamlStringify(doc, { lineWidth: 0 });
  res.setHeader('Content-Type', 'application/yaml; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${slug}-openapi.yaml"`);
  res.send(yaml);
});

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])
  );
}

export default router;
