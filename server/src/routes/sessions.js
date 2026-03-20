import { Router } from 'express';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import { readFile, rm } from 'fs/promises';
import pool from '../db.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const router = Router();

// Get session with calls
router.get('/:id', async (req, res) => {
  const { rows } = await pool.query('SELECT * FROM sessions WHERE id = $1', [req.params.id]);
  if (!rows.length) return res.status(404).json({ error: 'Not found' });

  const scenario = await pool.query('SELECT * FROM scenarios WHERE id = $1', [rows[0].scenario_id]);
  const project = await pool.query('SELECT * FROM projects WHERE id = $1', [scenario.rows[0]?.project_id]);

  res.json({ ...rows[0], scenario: scenario.rows[0], project: project.rows[0] });
});

// Get captured calls for session (paginated)
router.get('/:id/calls', async (req, res) => {
  const page = parseInt(req.query.page || '1');
  const limit = parseInt(req.query.limit || '50');
  const offset = (page - 1) * limit;

  const countResult = await pool.query(
    'SELECT COUNT(*) FROM captured_calls WHERE session_id = $1',
    [req.params.id]
  );
  const total = parseInt(countResult.rows[0].count);

  const { rows } = await pool.query(
    `SELECT * FROM captured_calls WHERE session_id = $1
     ORDER BY captured_at ASC LIMIT $2 OFFSET $3`,
    [req.params.id, limit, offset]
  );

  res.json({ calls: rows, total, page, limit });
});

// Get single captured call detail
router.get('/:sessionId/calls/:callId', async (req, res) => {
  const { rows } = await pool.query(
    'SELECT * FROM captured_calls WHERE id = $1 AND session_id = $2',
    [req.params.callId, req.params.sessionId]
  );
  if (!rows.length) return res.status(404).json({ error: 'Not found' });
  res.json(rows[0]);
});

// Download full response body
router.get('/:sessionId/calls/:callId/response-body', async (req, res) => {
  const { rows } = await pool.query(
    'SELECT response_body_path, url_path, method FROM captured_calls WHERE id = $1 AND session_id = $2',
    [req.params.callId, req.params.sessionId]
  );
  if (!rows.length) return res.status(404).json({ error: 'Not found' });
  if (!rows[0].response_body_path) return res.status(404).json({ error: 'No response body saved' });

  const absPath = resolve(__dirname, '../../../', rows[0].response_body_path);
  try {
    const data = await readFile(absPath, 'utf-8');
    const filename = `${rows[0].method}_${rows[0].url_path.replace(/\//g, '_')}.json`;
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(data);
  } catch {
    res.status(404).json({ error: 'Response body file not found' });
  }
});

// Delete session (and cascade captured_calls)
router.delete('/:id', async (req, res) => {
  const { rows } = await pool.query('SELECT id FROM sessions WHERE id = $1', [req.params.id]);
  if (!rows.length) return res.status(404).json({ error: 'Not found' });

  // Delete body files for this session
  const bodyDir = resolve(__dirname, '../../../data/bodies', req.params.id);
  await rm(bodyDir, { recursive: true, force: true });

  await pool.query('DELETE FROM sessions WHERE id = $1', [req.params.id]);
  res.status(204).send();
});

// Update call memo
router.put('/:sessionId/calls/:callId/memo', async (req, res) => {
  const { memo } = req.body;
  const { rows } = await pool.query(
    'UPDATE captured_calls SET memo = $1 WHERE id = $2 RETURNING *',
    [memo, req.params.callId]
  );
  if (!rows.length) return res.status(404).json({ error: 'Not found' });
  res.json(rows[0]);
});

export default router;
