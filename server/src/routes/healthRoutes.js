const express = require('express');
const { getDBStatus } = require('../config/db');

const router = express.Router();

router.get('/', (req, res) => {
  const dbStatus = getDBStatus();

  res.status(200).json({
    status: 'ok',
    api: 'healthy',
    database: {
      status: dbStatus,
      connected: dbStatus === 'connected',
    },
    timestamp: new Date().toISOString(),
  });
});

module.exports = router;
