import { Router } from 'express';
import pool from '../db.js';

const router = Router();

// List endpoints for a project
router.get('/', async (req, res) => {
  const { project_id } = req.query;
  const { rows } = await pool.query(
    `SELECT e.*, COUNT(cc.id) as observed_count
     FROM endpoints e
     LEFT JOIN captured_calls cc ON cc.endpoint_id = e.id
     WHERE e.project_id = $1
     GROUP BY e.id
     ORDER BY e.last_seen DESC`,
    [project_id]
  );
  res.json(rows);
});

// Get endpoint detail with captured calls
router.get('/:id', async (req, res) => {
  const { rows } = await pool.query('SELECT * FROM endpoints WHERE id = $1', [req.params.id]);
  if (!rows.length) return res.status(404).json({ error: 'Not found' });

  const calls = await pool.query(
    'SELECT * FROM captured_calls WHERE endpoint_id = $1 ORDER BY captured_at DESC LIMIT 20',
    [req.params.id]
  );
  const params = await pool.query(
    'SELECT * FROM endpoint_params WHERE endpoint_id = $1',
    [req.params.id]
  );

  res.json({ ...rows[0], calls: calls.rows, params: params.rows });
});

// Update endpoint
router.put('/:id', async (req, res) => {
  const { description, category } = req.body;
  const { rows } = await pool.query(
    `UPDATE endpoints SET description = COALESCE($1, description),
     category = COALESCE($2, category) WHERE id = $3 RETURNING *`,
    [description, category, req.params.id]
  );
  if (!rows.length) return res.status(404).json({ error: 'Not found' });
  res.json(rows[0]);
});

export default router;
