const mongoose = require('mongoose');

const DB_STATES = { 0: 'disconnected', 1: 'connected', 2: 'connecting', 3: 'disconnecting' };

const getDbState = () => DB_STATES[mongoose.connection.readyState] || 'unknown';

// Build/version identifier. Render exposes RENDER_GIT_COMMIT automatically.
const getVersion = () =>
  (process.env.RENDER_GIT_COMMIT || process.env.APP_VERSION || 'unknown').slice(0, 12);

// Lightweight MongoDB ping with a timeout. Never throws; returns a safe summary.
const pingDatabase = async (timeoutMs = 2000) => {
  if (mongoose.connection.readyState !== 1) {
    return { ok: false, latencyMs: null };
  }
  const start = process.hrtime.bigint();
  let timer;
  try {
    await Promise.race([
      mongoose.connection.db.admin().ping(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), timeoutMs);
      }),
    ]);
    const latencyMs = Number(process.hrtime.bigint() - start) / 1e6;
    return { ok: true, latencyMs: Math.round(latencyMs * 10) / 10 };
  } catch (err) {
    return { ok: false, latencyMs: null };
  } finally {
    clearTimeout(timer);
  }
};

// @route  GET /api/health
// @access Public - minimal, no internals, suitable for uptime monitors
exports.getHealth = (req, res) => {
  const database = getDbState();
  const healthy = database === 'connected';

  res.set('Cache-Control', 'no-store');
  res.status(healthy ? 200 : 503).json({
    status: healthy ? 'healthy' : 'unhealthy',
    server: 'running',
    database,
    uptimeSeconds: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
    version: getVersion(),
  });
};

// @route  GET /api/admin/health
// @access Private (admin)
exports.getAdminHealth = async (req, res) => {
  try {
    const started = process.hrtime.bigint();
    const database = getDbState();
    const ping = await pingDatabase();
    const mem = process.memoryUsage();
    const toMB = (b) => Math.round((b / 1024 / 1024) * 10) / 10;

    // Liveness: the process is up (we are answering). Readiness: DB usable.
    const ready = database === 'connected' && ping.ok;
    const status = ready ? 'healthy' : database === 'connected' ? 'degraded' : 'unhealthy';

    const handlerMs = Number(process.hrtime.bigint() - started) / 1e6;

    res.set('Cache-Control', 'no-store');
    res.status(200).json({
      success: true,
      status,
      liveness: { alive: true },
      readiness: { ready },
      database: {
        state: database,
        pingOk: ping.ok,
        pingLatencyMs: ping.latencyMs,
        pingMethod: 'mongodb admin ping, server-measured, 2s timeout',
      },
      api: {
        checkDurationMs: Math.round(handlerMs * 10) / 10,
        measurement: 'time taken by this diagnostics handler on the server (excludes network)',
      },
      process: {
        uptimeSeconds: Math.floor(process.uptime()),
        nodeVersion: process.version,
        environment: process.env.NODE_ENV || 'development',
        memoryMB: { rss: toMB(mem.rss), heapUsed: toMB(mem.heapUsed) },
      },
      version: getVersion(),
      checkedAt: new Date().toISOString(),
    });
  } catch (error) {
    console.error('Admin health error:', error.message);
    res.status(500).json({ success: false, message: 'Could not run diagnostics' });
  }
};
