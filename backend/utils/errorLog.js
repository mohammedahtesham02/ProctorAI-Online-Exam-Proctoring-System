// In-memory ring buffer of recent, SANITIZED server errors for the Admin dashboard.
// Intentionally not stored in MongoDB: it resets on restart. For long-term retention
// use the hosting provider's log tools (e.g. Render logs) or a managed log service.
const MAX_ENTRIES = 200;
const entries = [];
let counter = 0;

// Strip secrets/personal data from anything that ends up in the buffer.
const sanitize = (value) => {
  if (value === undefined || value === null) return '';
  return String(value)
    .replace(/mongodb(\+srv)?:\/\/[^\s'"]+/gi, '[redacted-db-url]')
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [redacted]')
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g, '[redacted-jwt]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[redacted-email]')
    .replace(/(password|secret|token)(["'\s:=]+)[^\s,"'}]+/gi, '$1$2[redacted]')
    .slice(0, 300);
};

// Replace Mongo ObjectIds / long numbers in paths so routes group sensibly.
const normalizePath = (url = '') =>
  url.split('?')[0].replace(/[a-f0-9]{24}/gi, ':id').slice(0, 200);

const record = ({ level = 'error', method, path, status, message, requestId }) => {
  entries.push({
    id: ++counter,
    timestamp: new Date().toISOString(),
    level,
    method: method || null,
    route: path ? normalizePath(path) : null,
    status: status || null,
    message: sanitize(message) || 'No message',
    requestId: requestId || null,
  });
  if (entries.length > MAX_ENTRIES) entries.shift();
};

const getRecent = ({ level, limit = 50 } = {}) => {
  const filtered = level ? entries.filter((e) => e.level === level) : entries;
  return filtered.slice(-limit).reverse();
};

module.exports = { record, getRecent, sanitize, MAX_ENTRIES };
