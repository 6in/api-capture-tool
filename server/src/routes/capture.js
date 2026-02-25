import { Router } from 'express';
import {
  startSession, stopSession, pauseSession, resumeSession,
  getWorkerState, getActiveSessionForProject, sendWorkerCommand
} from '../worker-manager.js';

const router = Router();

// Start a new capture session
router.post('/start', async (req, res) => {
  try {
    const { scenario_id, memo } = req.body;
    const session = await startSession(scenario_id, memo);
    res.status(201).json(session);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Stop session
router.post('/:sessionId/stop', async (req, res) => {
  try {
    await stopSession(req.params.sessionId);
    res.json({ status: 'stopped' });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Pause session
router.post('/:sessionId/pause', (req, res) => {
  pauseSession(req.params.sessionId);
  res.json({ status: 'paused' });
});

// Resume session
router.post('/:sessionId/resume', (req, res) => {
  resumeSession(req.params.sessionId);
  res.json({ status: 'resumed' });
});

// Get worker state
router.get('/:sessionId/state', (req, res) => {
  const state = getWorkerState(req.params.sessionId);
  res.json({ state: state || 'stopped' });
});

// Check if project has active session
router.get('/active/:projectId', (req, res) => {
  const sessionId = getActiveSessionForProject(req.params.projectId);
  res.json({ sessionId });
});

// Send command to worker (navigate, click, wait)
router.post('/:sessionId/command', (req, res) => {
  const { method, params } = req.body;
  sendWorkerCommand(req.params.sessionId, { method, params });
  res.json({ status: 'sent' });
});

export default router;
