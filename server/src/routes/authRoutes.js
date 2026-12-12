const express = require('express');
const {
  changePassword,
  loginUser,
  getCurrentUser,
} = require('../controllers/authController');
const {
  protect,
  protectPasswordChange,
  protectLogout,
} = require('../middleware/authMiddleware');
const { logoutUser } = require('../controllers/authController');
const loginRateLimiter = require('../middleware/loginRateLimiter');

const router = express.Router();

router.post('/login', loginRateLimiter, loginUser);
router.post('/logout', protectLogout, logoutUser);
router.get('/me', protect, getCurrentUser);
router.post('/change-password', protectPasswordChange, changePassword);

module.exports = router;
