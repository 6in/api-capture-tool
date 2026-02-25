import { Router } from 'express';
import pool from '../db.js';

const router = Router();

// List projects
router.get('/', async (req, res) => {
  const { rows } = await pool.query(
    'SELECT * FROM projects ORDER BY created_at DESC'
  );
  res.json(rows);
});

// Get project with stats
router.get('/:id', async (req, res) => {
  const { rows } = await pool.query('SELECT * FROM projects WHERE id = $1', [req.params.id]);
  if (!rows.length) return res.status(404).json({ error: 'Not found' });

  const scenarios = await pool.query(
    'SELECT * FROM scenarios WHERE project_id = $1 ORDER BY created_at DESC',
    [req.params.id]
  );
  const endpoints = await pool.query(
    'SELECT * FROM endpoints WHERE project_id = $1 ORDER BY last_seen DESC',
    [req.params.id]
  );

  res.json({ ...rows[0], scenarios: scenarios.rows, endpoints: endpoints.rows });
});

// Create project
router.post('/', async (req, res) => {
  const { name, base_url, description, auth_config, capture_filter, path_normalize_rules } = req.body;
  const { rows } = await pool.query(
    `INSERT INTO projects (name, base_url, description, auth_config, capture_filter, path_normalize_rules)
     VALUES ($1, $2, $3, COALESCE($4, '{}'), COALESCE($5, projects.capture_filter), COALESCE($6, projects.path_normalize_rules))
     RETURNING *`,
    [name, base_url, description || '']
  ).catch(() =>
    pool.query(
      `INSERT INTO projects (name, base_url, description) VALUES ($1, $2, $3) RETURNING *`,
      [name, base_url, description || '']
    )
  );
  res.status(201).json(rows[0]);
});

// Update project
router.put('/:id', async (req, res) => {
  const { name, base_url, description, auth_config, capture_filter, path_normalize_rules } = req.body;
  const { rows } = await pool.query(
    `UPDATE projects SET name = COALESCE($1, name), base_url = COALESCE($2, base_url),
     description = COALESCE($3, description), auth_config = COALESCE($4, auth_config),
     capture_filter = COALESCE($5, capture_filter), path_normalize_rules = COALESCE($6, path_normalize_rules),
     updated_at = NOW()
     WHERE id = $7 RETURNING *`,
    [name, base_url, description, auth_config ? JSON.stringify(auth_config) : null,
     capture_filter ? JSON.stringify(capture_filter) : null,
     path_normalize_rules ? JSON.stringify(path_normalize_rules) : null, req.params.id]
  );
  if (!rows.length) return res.status(404).json({ error: 'Not found' });
  res.json(rows[0]);
});

// Delete project
router.delete('/:id', async (req, res) => {
  // captured_calls.endpoint_id FK はCASCADEでないので先にNULLにする
  await pool.query(
    `UPDATE captured_calls SET endpoint_id = NULL
     WHERE endpoint_id IN (SELECT id FROM endpoints WHERE project_id = $1)`,
    [req.params.id]
  );
  await pool.query('DELETE FROM projects WHERE id = $1', [req.params.id]);
  res.status(204).end();
});

export default router;
