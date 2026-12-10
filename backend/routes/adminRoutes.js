const express = require('express');
const router = express.Router();
const { getAdminHealth } = require('../controllers/healthController');
const { protect, authorize } = require('../middleware/auth');

// Every admin route requires a valid JWT and the admin role.
router.use(protect, authorize('admin'));

router.get('/health', getAdminHealth);

module.exports = router;
