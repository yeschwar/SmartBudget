const express = require('express');
const router = express.Router();

router.get('/status', (req, res) => {
  res.json({ ok: true, message: 'Auth API ready' });
});

module.exports = router;