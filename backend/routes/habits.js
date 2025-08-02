const express = require('express');
const jwt = require('jsonwebtoken');
const pool = require('../db');
require('dotenv').config();

const router = express.Router();
const JWT_SECRET = process.env.JWT_SECRET;

function authenticate(req, res, next) {
  const header = req.headers.authorization;
  if (!header) return res.status(401).json({ error: 'Missing authorization header' });

  const parts = header.split(' ');
  if (parts.length !== 2 || parts[0] !== 'Bearer') return res.status(401).json({ error: 'Malformed token' });

  const token = parts[1];
  jwt.verify(token, JWT_SECRET, (err, payload) => {
    if (err) return res.status(403).json({ error: 'Invalid token' });
    req.user = payload; // contains id and email
    next();
  });
}

// List habits
router.get('/', authenticate, async (req, res) => {
  try {
    const habits = await pool.query(
      'SELECT id, name, created_at FROM habits WHERE user_id=$1 ORDER BY created_at DESC',
      [req.user.id]
    );
    res.json(habits.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch habits' });
  }
});

// Create habit
router.post('/', authenticate, async (req, res) => {
  const { name } = req.body;
  if (!name) return res.status(400).json({ error: 'Habit name required' });

  try {
    const result = await pool.query(
      'INSERT INTO habits (user_id, name) VALUES ($1, $2) RETURNING id, name, created_at',
      [req.user.id, name]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to create habit' });
  }
});

// Mark done for today
router.post('/:id/complete', authenticate, async (req, res) => {
  const habitId = req.params.id;
  const today = new Date().toISOString().slice(0, 10); // YYYY-MM-DD

  try {
    // Verify habit belongs to user
    const habitRes = await pool.query('SELECT * FROM habits WHERE id=$1 AND user_id=$2', [habitId, req.user.id]);
    if (habitRes.rowCount === 0) return res.status(404).json({ error: 'Habit not found' });

    // Insert completion (unique constraint prevents duplicates)
    const completion = await pool.query(
      'INSERT INTO completions (habit_id, date) VALUES ($1, $2) ON CONFLICT (habit_id, date) DO NOTHING RETURNING id, date',
      [habitId, today]
    );
    if (completion.rowCount === 0) {
      return res.json({ message: 'Already marked done today' });
    }
    res.status(201).json({ habit_id: habitId, date: today });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to mark completion' });
  }
});

// View history for a habit
router.get('/:id/history', authenticate, async (req, res) => {
  const habitId = req.params.id;
  try {
    // Ensure habit belongs to user
    const habitRes = await pool.query('SELECT * FROM habits WHERE id=$1 AND user_id=$2', [habitId, req.user.id]);
    if (habitRes.rowCount === 0) return res.status(404).json({ error: 'Habit not found' });

    const history = await pool.query(
      'SELECT date FROM completions WHERE habit_id=$1 ORDER BY date DESC',
      [habitId]
    );
    res.json({ habit: habitRes.rows[0].name, completions: history.rows.map(r => r.date) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch history' });
  }
});

module.exports = router;

