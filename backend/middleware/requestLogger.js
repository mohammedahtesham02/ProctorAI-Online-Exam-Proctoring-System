const crypto = require('crypto');
const errorLog = require('../utils/errorLog');

// Assigns a request ID and records every 5xx response (sanitized) to the error buffer.
exports.requestLogger = (req, res, next) => {
  const requestId = crypto.randomBytes(6).toString('hex');
  req.requestId = requestId;
  res.set('X-Request-Id', requestId);

  // Capture the message the controller sends with a 5xx, without altering the response.
  let errorMessage = '';
  const originalJson = res.json.bind(res);
  res.json = (body) => {
    if (res.statusCode >= 500 && body && typeof body.message === 'string') {
      errorMessage = body.message;
    }
    return originalJson(body);
  };

  res.on('finish', () => {
    if (res.statusCode >= 500) {
      errorLog.record({
        level: 'error',
        method: req.method,
        path: req.originalUrl,
        status: res.statusCode,
        message: errorMessage || 'Server error',
        requestId,
      });
    }
  });

  next();
};

// Final Express error handler: logs safely, never leaks stack traces to clients.
// eslint-disable-next-line no-unused-vars
exports.errorHandler = (err, req, res, next) => {
  console.error(`[${req.requestId || '-'}] Unhandled error:`, err.message);
  if (res.headersSent) return;
  res.status(err.status || 500).json({ success: false, message: 'Internal server error' });
};
