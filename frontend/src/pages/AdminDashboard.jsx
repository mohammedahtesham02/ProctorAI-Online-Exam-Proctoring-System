import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../api/axios';

const POLL_MS = 30000;
const fmt = (d) => (d ? new Date(d).toLocaleString() : '-');
const fmtUptime = (s) => {
  if (s == null) return '-';
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
};

function Stat({ value, label }) {
  return (
    <div className="stat-box">
      <div className="stat-value">{value ?? '-'}</div>
      <div className="stat-label">{label}</div>
    </div>
  );
}

function Pager({ pagination, onPage }) {
  if (!pagination || pagination.pages <= 1) return null;
  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 12 }}>
      <button className="btn btn-ghost btn-sm" disabled={pagination.page <= 1} onClick={() => onPage(pagination.page - 1)}>Prev</button>
      <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
        Page {pagination.page} of {pagination.pages} ({pagination.total} total)
      </span>
      <button className="btn btn-ghost btn-sm" disabled={pagination.page >= pagination.pages} onClick={() => onPage(pagination.page + 1)}>Next</button>
    </div>
  );
}

/* ---------- System status (from /admin/health) ---------- */
function SystemStatus({ health, error, checkedAt }) {
  if (error) return <div className="error-banner">System status unavailable: {error}</div>;
  if (!health) return <p>Checking system status...</p>;
  const cls = health.status === 'healthy' ? 'status-clean' : health.status === 'degraded' ? 'status-flagged' : 'status-disqualified';
  return (
    <>
      <div className="stat-grid">
        <div className="stat-box">
          <div className="stat-value"><span className={`status-badge ${cls}`}>{health.status}</span></div>
          <div className="stat-label">Overall</div>
        </div>
        <Stat value={health.database.state} label="Database" />
        <Stat value={health.database.pingLatencyMs != null ? `${health.database.pingLatencyMs} ms` : '-'} label="DB ping (server-measured)" />
        <Stat value={fmtUptime(health.process.uptimeSeconds)} label="Uptime" />
        <Stat value={`${health.process.memoryMB.rss} MB`} label="Memory (RSS)" />
        <Stat value={health.version} label="Build" />
      </div>
      <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: -12, marginBottom: 20 }}>
        Last checked {fmt(checkedAt)}. Refreshes every 30s while this tab is visible.
      </p>
    </>
  );
}

/* ---------- Overview tab ---------- */
function Overview({ data }) {
  if (!data) return <p>Loading overview...</p>;
  const { users, exams, submissions, violations } = data;
  const maxDay = Math.max(1, ...submissions.perDay.map((d) => d.count));
  const types = Object.entries(violations.byType);
  return (
    <>
      <h3>Users</h3>
      <div className="stat-grid">
        <Stat value={users.total} label="Total users" />
        <Stat value={users.students} label="Students" />
        <Stat value={users.teachers} label="Teachers" />
        <Stat value={users.admins} label="Admins" />
        <Stat value={users.inactive} label="Deactivated" />
        <Stat value={users.newLast7Days} label="New (7 days)" />
      </div>

      <h3>Exams</h3>
      <div className="stat-grid">
        <Stat value={exams.total} label="Total exams" />
        <Stat value={exams.active} label="Active (ongoing)" />
        {['draft', 'scheduled', 'completed', 'cancelled'].map((s) => (
          <Stat key={s} value={exams.byStatus[s] || 0} label={s[0].toUpperCase() + s.slice(1)} />
        ))}
      </div>

      <h3>Submissions</h3>
      <div className="stat-grid">
        <Stat value={submissions.total} label="Total submissions" />
        <Stat value={submissions.ongoing} label="In progress" />
        <Stat value={submissions.byStatus.submitted || 0} label="Submitted" />
        <Stat value={submissions.byStatus['auto-submitted'] || 0} label="Auto-submitted" />
        <Stat value={submissions.byStatus.terminated || 0} label="Terminated" />
        <Stat value={submissions.flaggedForReview} label="Flagged for review" />
      </div>
      <div className="card" style={{ marginBottom: 24 }}>
        <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: 10 }}>Submissions started, last 7 days (UTC)</div>
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10, height: 90 }}>
          {submissions.perDay.map((d) => (
            <div key={d.date} style={{ flex: 1, textAlign: 'center' }} title={`${d.date}: ${d.count}`}>
              <div style={{ height: Math.max(3, (d.count / maxDay) * 64), background: 'var(--accent)', borderRadius: 4 }} />
              <div style={{ fontSize: '0.65rem', color: 'var(--text-muted)', marginTop: 4 }}>{d.date.slice(5)}</div>
              <div style={{ fontSize: '0.7rem' }}>{d.count}</div>
            </div>
          ))}
        </div>
      </div>

      <h3>Proctoring signals</h3>
      <div className="stat-grid">
        <Stat value={violations.total} label="Violation events" />
        <Stat value={violations.last24Hours} label="Last 24 hours" />
        <Stat value={violations.bySeverity.high || 0} label="High severity" />
        <Stat value={violations.bySeverity.medium || 0} label="Medium severity" />
        <Stat value={violations.bySeverity.low || 0} label="Low severity" />
      </div>
      {types.length === 0 ? (
        <div className="empty-state">No violation events recorded.</div>
      ) : (
        <table className="data-table">
          <thead><tr><th>Violation type</th><th>Count</th></tr></thead>
          <tbody>{types.map(([t, c]) => <tr key={t}><td>{t}</td><td>{c}</td></tr>)}</tbody>
        </table>
      )}
      <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: 10 }}>
        Violation events and review scores are signals for human review, not proof of misconduct.
      </p>
    </>
  );
}

/* ---------- Users tab ---------- */
function Users({ currentUserId }) {
  const [filters, setFilters] = useState({ q: '', role: '', status: '' });
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const params = { page, limit: 10, ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v)) };
      const { data } = await api.get('/admin/users', { params });
      setData(data); setError('');
    } catch (err) {
      setError(err.response?.data?.message || 'Could not load users.');
    }
  }, [filters, page]);

  useEffect(() => { load(); }, [load]);

  const toggle = async (u) => {
    const next = !(u.isActive !== false);
    if (!window.confirm(`${next ? 'Activate' : 'Deactivate'} ${u.name}?`)) return;
    try {
      await api.patch(`/admin/users/${u._id}/status`, { isActive: next });
      load();
    } catch (err) {
      alert(err.response?.data?.message || 'Update failed.');
    }
  };

  const setF = (k, v) => { setPage(1); setFilters({ ...filters, [k]: v }); };

  return (
    <>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 16 }}>
        <input placeholder="Search name, email, student ID" value={filters.q} onChange={(e) => setF('q', e.target.value)}
          style={{ flex: 1, minWidth: 200, padding: '8px 12px', background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 8 }} />
        <select value={filters.role} onChange={(e) => setF('role', e.target.value)}
          style={{ padding: '8px 12px', background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 8 }}>
          <option value="">All roles</option><option value="student">Student</option><option value="teacher">Teacher</option><option value="admin">Admin</option>
        </select>
        <select value={filters.status} onChange={(e) => setF('status', e.target.value)}
          style={{ padding: '8px 12px', background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 8 }}>
          <option value="">Any status</option><option value="active">Active</option><option value="inactive">Deactivated</option>
        </select>
      </div>
      {error && <div className="error-banner">{error}</div>}
      {!data ? <p>Loading users...</p> : data.users.length === 0 ? <div className="empty-state">No users match.</div> : (
        <div style={{ overflowX: 'auto' }}>
          <table className="data-table">
            <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Student ID</th><th>Joined</th><th>Status</th><th /></tr></thead>
            <tbody>
              {data.users.map((u) => {
                const active = u.isActive !== false;
                const locked = u.role === 'admin' || u._id === currentUserId;
                return (
                  <tr key={u._id}>
                    <td>{u.name}</td><td>{u.email}</td><td>{u.role}</td><td>{u.studentId || '-'}</td>
                    <td>{new Date(u.createdAt).toLocaleDateString()}</td>
                    <td><span className={`status-badge ${active ? 'status-clean' : 'status-disqualified'}`}>{active ? 'active' : 'deactivated'}</span></td>
                    <td>{!locked && (
                      <button className={`btn btn-sm ${active ? 'btn-danger' : 'btn-ghost'}`} onClick={() => toggle(u)}>
                        {active ? 'Deactivate' : 'Activate'}
                      </button>
                    )}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <Pager pagination={data?.pagination} onPage={setPage} />
    </>
  );
}

/* ---------- Activity tab ---------- */
function Activity() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api.get('/admin/activity', { params: { type: 'all', limit: 8 } })
      .then(({ data }) => setData(data))
      .catch((err) => setError(err.response?.data?.message || 'Could not load activity.'));
  }, []);
  if (error) return <div className="error-banner">{error}</div>;
  if (!data) return <p>Loading activity...</p>;
  const Section = ({ title, rows, head, row }) => (
    <>
      <h3>{title}</h3>
      {rows.length === 0 ? <div className="empty-state">Nothing yet.</div> : (
        <div style={{ overflowX: 'auto', marginBottom: 24 }}>
          <table className="data-table"><thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead><tbody>{rows.map(row)}</tbody></table>
        </div>
      )}
    </>
  );
  return (
    <>
      <Section title="Recent exams" rows={data.exams} head={['Title', 'Subject', 'Teacher', 'Status', 'Starts']}
        row={(e) => <tr key={e._id}><td>{e.title}</td><td>{e.subject}</td><td>{e.createdBy?.name || '-'}</td>
          <td><span className={`status-badge status-${e.status}`}>{e.status}</span></td><td>{fmt(e.startTime)}</td></tr>} />
      <Section title="Recent submissions" rows={data.submissions} head={['Student', 'Exam', 'Status', 'Score', 'Violations', 'Review score', 'Updated']}
        row={(s) => <tr key={s._id}><td>{s.student?.name || '-'}</td><td>{s.exam?.title || '-'}</td><td>{s.status}</td><td>{s.score}</td>
          <td>{s.violationCount}</td>
          <td>{s.cheatingPercentage}%{s.flaggedForReview && <span className="status-badge status-flagged" style={{ marginLeft: 6 }}>flagged</span>}</td>
          <td>{fmt(s.updatedAt)}</td></tr>} />
      <Section title="Recent violation events" rows={data.violations} head={['Time', 'Student', 'Exam', 'Type', 'Severity']}
        row={(v) => <tr key={v._id}><td>{fmt(v.timestamp)}</td><td>{v.student?.name || '-'}</td><td>{v.exam?.title || '-'}</td><td>{v.violationType}</td><td>{v.severity}</td></tr>} />
    </>
  );
}

/* ---------- Logs tab ---------- */
function Logs() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    api.get('/admin/logs', { params: { limit: 100 } })
      .then(({ data }) => { setData(data); setError(''); })
      .catch((err) => setError(err.response?.data?.message || 'Could not load logs.'));
  }, []);
  useEffect(() => { load(); }, [load]);
  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>
          Sanitized server errors (HTTP 5xx and unhandled failures). Held in memory and cleared on restart; use Render's logs for history.
        </p>
        <button className="btn btn-ghost btn-sm" onClick={load}>Refresh</button>
      </div>
      {error && <div className="error-banner">{error}</div>}
      {!data ? <p>Loading logs...</p> : data.logs.length === 0 ? <div className="empty-state">No server errors recorded since the last restart.</div> : (
        <div style={{ overflowX: 'auto' }}>
          <table className="data-table">
            <thead><tr><th>Time</th><th>Request</th><th>Status</th><th>Message</th><th>Request ID</th></tr></thead>
            <tbody>{data.logs.map((l) => (
              <tr key={l.id}><td>{fmt(l.timestamp)}</td><td style={{ fontFamily: 'var(--font-mono)' }}>{l.method ? `${l.method} ${l.route}` : '-'}</td>
                <td>{l.status || '-'}</td><td>{l.message}</td><td style={{ fontFamily: 'var(--font-mono)' }}>{l.requestId || '-'}</td></tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </>
  );
}

/* ---------- Page ---------- */
export default function AdminDashboard() {
  const [tab, setTab] = useState('overview');
  const [overview, setOverview] = useState(null);
  const [health, setHealth] = useState(null);
  const [healthError, setHealthError] = useState('');
  const [checkedAt, setCheckedAt] = useState(null);
  const [error, setError] = useState('');
  const currentUserId = (() => { try { return JSON.parse(localStorage.getItem('user'))?.id; } catch { return null; } })();

  const refresh = useCallback(async () => {
    const [h, o] = await Promise.allSettled([api.get('/admin/health'), api.get('/admin/overview')]);
    if (h.status === 'fulfilled') { setHealth(h.value.data); setHealthError(''); setCheckedAt(h.value.data.checkedAt); }
    else setHealthError(h.reason.response?.data?.message || 'Request failed');
    if (o.status === 'fulfilled') { setOverview(o.value.data); setError(''); }
    else setError(o.reason.response?.data?.message || 'Could not load overview.');
  }, []);

  useEffect(() => {
    refresh();
    // Poll only while the tab is visible.
    const id = setInterval(() => { if (!document.hidden) refresh(); }, POLL_MS);
    return () => clearInterval(id);
  }, [refresh]);

  return (
    <div className="container">
      <div className="page-header">
        <div><h2>Admin dashboard</h2><p>System health, platform usage and proctoring signals.</p></div>
        <div style={{ display: 'flex', gap: 8 }}>
          <Link to="/exams" className="btn btn-ghost">All exams</Link>
          <Link to="/exams/create" className="btn btn-primary">+ Create exam</Link>
        </div>
      </div>

      <SystemStatus health={health} error={healthError} checkedAt={checkedAt} />
      {error && <div className="error-banner">{error}</div>}

      <div className="tabs">
        {[['overview', 'Overview'], ['users', 'Users'], ['activity', 'Activity'], ['logs', 'Server logs']].map(([k, label]) => (
          <button key={k} className={`tab-btn ${tab === k ? 'active' : ''}`} onClick={() => setTab(k)}>{label}</button>
        ))}
      </div>

      {tab === 'overview' && <Overview data={overview} />}
      {tab === 'users' && <Users currentUserId={currentUserId} />}
      {tab === 'activity' && <Activity />}
      {tab === 'logs' && <Logs />}
    </div>
  );
}
