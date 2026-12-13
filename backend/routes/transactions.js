const express = require('express');
const router = express.Router();

router.get('/', (req, res) => {
  res.json({ ok: true, message: 'Transactions API ready', userId: req.userId });
});

module.exports = router;