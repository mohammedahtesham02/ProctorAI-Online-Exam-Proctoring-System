const express = require('express');
const router = express.Router();
const { getAdminHealth } = require('../controllers/healthController');
const {
  getOverview, getActivity, getLogs, listUsers, setUserStatus,
} = require('../controllers/adminController');
const { protect, authorize } = require('../middleware/auth');

// Every admin route requires a valid JWT and the admin role.
router.use(protect, authorize('admin'));

router.get('/health', getAdminHealth);
router.get('/overview', getOverview);
router.get('/activity', getActivity);
router.get('/logs', getLogs);
router.get('/users', listUsers);
router.patch('/users/:id/status', setUserStatus);

module.exports = router;
