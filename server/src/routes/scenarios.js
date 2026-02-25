import { Router } from 'express';
import pool from '../db.js';

const router = Router();

// List scenarios for a project
router.get('/', async (req, res) => {
  const { project_id } = req.query;
  const { rows } = await pool.query(
    'SELECT * FROM scenarios WHERE project_id = $1 ORDER BY created_at DESC',
    [project_id]
  );
  res.json(rows);
});

// Get scenario with sessions
router.get('/:id', async (req, res) => {
  const { rows } = await pool.query('SELECT * FROM scenarios WHERE id = $1', [req.params.id]);
  if (!rows.length) return res.status(404).json({ error: 'Not found' });

  const sessions = await pool.query(
    'SELECT * FROM sessions WHERE scenario_id = $1 ORDER BY started_at DESC',
    [req.params.id]
  );
  const project = await pool.query('SELECT * FROM projects WHERE id = $1', [rows[0].project_id]);

  res.json({ ...rows[0], sessions: sessions.rows, project: project.rows[0] });
});

// Create scenario
router.post('/', async (req, res) => {
  const { project_id, name, goal, precondition, expected_flow, save_auth } = req.body;
  const { rows } = await pool.query(
    `INSERT INTO scenarios (project_id, name, goal, precondition, expected_flow, save_auth)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
    [project_id, name, goal || '', precondition || '', expected_flow || '', save_auth || false]
  );
  res.status(201).json(rows[0]);
});

// Update scenario
router.put('/:id', async (req, res) => {
  const { name, goal, precondition, expected_flow, status, findings, save_auth } = req.body;
  const { rows } = await pool.query(
    `UPDATE scenarios SET name = COALESCE($1, name), goal = COALESCE($2, goal),
     precondition = COALESCE($3, precondition), expected_flow = COALESCE($4, expected_flow),
     status = COALESCE($5, status), findings = COALESCE($6, findings),
     save_auth = COALESCE($7, save_auth), updated_at = NOW()
     WHERE id = $8 RETURNING *`,
    [name, goal, precondition, expected_flow, status, findings, save_auth, req.params.id]
  );
  if (!rows.length) return res.status(404).json({ error: 'Not found' });
  res.json(rows[0]);
});

// Delete scenario
router.delete('/:id', async (req, res) => {
  await pool.query('DELETE FROM scenarios WHERE id = $1', [req.params.id]);
  res.status(204).end();
});

export default router;
