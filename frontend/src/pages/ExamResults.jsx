import { useEffect, useState, Fragment } from 'react';
import { useParams, Link } from 'react-router-dom';
import api from '../api/axios';

const FAILURE_TEXT = {
  'capture-timeout': 'capturing took too long',
  'capture-error': 'the browser could not capture the page',
  'image-too-large': 'the image was too large',
  'upload-failed': 'upload failed (network or server)',
  'upload-rejected': 'the server rejected the image',
};

// Shows the screenshot button, or WHY there is no screenshot.
function EvidenceStatus({ violation }) {
  const [url, setUrl] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const muted = { marginLeft: 10, color: 'var(--text-muted)' };

  if (violation.screenshotStatus === 'failed') {
    return <span style={muted}>Screenshot unavailable: {FAILURE_TEXT[violation.screenshotNote] || 'capture failed'}</span>;
  }
  if (violation.screenshotStatus !== 'captured') {
    return <span style={muted}>No screenshot recorded</span>;
  }

  const open = async () => {
    setBusy(true);
    setErr('');
    try {
      // The URL is built from the violation id; a stored URL is never fetched.
      const res = await api.get(`/violations/${violation._id}/screenshot`, { responseType: 'blob' });
      setUrl(URL.createObjectURL(res.data));
    } catch {
      setErr('Not available (it may have expired).');
    } finally {
      setBusy(false);
    }
  };
  const close = () => {
    if (url) URL.revokeObjectURL(url);
    setUrl(null);
  };

  return (
    <>
      <button className="btn btn-ghost btn-sm" style={{ marginLeft: 10 }} onClick={open} disabled={busy}>
        {busy ? 'Loading…' : 'Screenshot'}
      </button>
      {err && <span style={{ marginLeft: 8, color: 'var(--danger)' }}>{err}</span>}
      {url && (
        <div
          onClick={close}
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)', zIndex: 50, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, cursor: 'zoom-out' }}
        >
          <img src={url} alt={`Evidence: ${violation.violationType}`} style={{ maxWidth: '100%', maxHeight: '100%', borderRadius: 8 }} />
        </div>
      )}
    </>
  );
}

export default function ExamResults() {
  const { id } = useParams();
  const [exam, setExam] = useState(null);
  const [submissions, setSubmissions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [expanded, setExpanded] = useState(null);
  const [violations, setViolations] = useState([]);
  const [genLoading, setGenLoading] = useState(null);

  useEffect(() => {
    load();
  }, [id]);

  const load = async () => {
    try {
      const [examRes, subRes] = await Promise.all([
        api.get(`/exams/${id}`),
        api.get(`/submissions/exam/${id}`),
      ]);
      setExam(examRes.data.exam);
      setSubmissions(subRes.data.submissions);
    } catch (err) {
      setError(err.response?.data?.message || 'Could not load results.');
    } finally {
      setLoading(false);
    }
  };

  const toggleViolations = async (submissionId) => {
    if (expanded === submissionId) {
      setExpanded(null);
      return;
    }
    try {
      const { data } = await api.get(`/violations/submission/${submissionId}`);
      setViolations(data.violations);
      setExpanded(submissionId);
    } catch {
      alert('Could not load violations.');
    }
  };

  const handleGenerateReport = async (submissionId) => {
    setGenLoading(submissionId);
    try {
      const { data } = await api.post(`/reports/generate/${submissionId}`);
      // The server answers within ~45 s at most; do not leave the button waiting forever.
      await api.post(`/reports/${data.report._id}/email`, {}, { timeout: 60000 });
      alert('Report generated and emailed.');
    } catch (err) {
      alert(
        err.code === 'ECONNABORTED'
          ? 'The email request timed out. Please try again.'
          : err.response?.data?.message || 'Report generation or email failed.'
      );
    } finally {
      setGenLoading(null);
    }
  };

  if (loading) return <div className="container"><p>Loading...</p></div>;

  const flaggedStatus = (pct) => (pct >= 50 ? 'disqualified' : pct >= 20 ? 'flagged' : 'clean');

  return (
    <div className="container">
      <div className="page-header">
        <div>
          <h2>{exam?.title} — Results</h2>
          <p>{submissions.length} submission(s)</p>
        </div>
        <Link to="/dashboard" className="btn btn-ghost">Back to dashboard</Link>
      </div>

      {error && <div className="error-banner">{error}</div>}

      <div className="stat-grid">
        <div className="stat-box">
          <div className="stat-value">{submissions.length}</div>
          <div className="stat-label">Total submissions</div>
        </div>
        <div className="stat-box">
          <div className="stat-value">
            {submissions.filter((s) => flaggedStatus(s.cheatingPercentage) === 'clean').length}
          </div>
          <div className="stat-label">Clean</div>
        </div>
        <div className="stat-box">
          <div className="stat-value">
            {submissions.filter((s) => flaggedStatus(s.cheatingPercentage) !== 'clean').length}
          </div>
          <div className="stat-label">Flagged</div>
        </div>
      </div>

      {submissions.length === 0 ? (
        <div className="empty-state">No submissions yet.</div>
      ) : (
        <table className="data-table">
          <thead>
            <tr>
              <th>Student</th>
              <th>Score</th>
              <th>Status</th>
              <th>Violations</th>
              <th>Cheating %</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {submissions.map((s) => (
              <Fragment key={s._id}>
                <tr>
                  <td>{s.student?.name} <span style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>({s.student?.studentId})</span></td>
                  <td style={{ fontFamily: 'var(--font-mono)' }}>{s.score} / {exam?.totalMarks}</td>
                  <td><span className={`status-badge status-${s.status === 'auto-submitted' ? 'flagged' : 'clean'}`}>{s.status}</span></td>
                  <td>
                    <button className="btn btn-ghost btn-sm" onClick={() => toggleViolations(s._id)}>
                      {s.violationCount} {expanded === s._id ? '▲' : '▼'}
                    </button>
                  </td>
                  <td>
                    <span className={`status-badge status-${flaggedStatus(s.cheatingPercentage)}`}>
                      {s.cheatingPercentage}%
                    </span>
                  </td>
                  <td>
                    <button
                      className="btn btn-ghost btn-sm"
                      onClick={() => handleGenerateReport(s._id)}
                      disabled={genLoading === s._id}
                    >
                      {genLoading === s._id ? 'Sending...' : 'Email report'}
                    </button>
                  </td>
                </tr>
                {expanded === s._id && (
                  <tr>
                    <td colSpan={6} style={{ background: 'var(--surface-2)' }}>
                      {violations.length === 0 ? (
                        <span style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>No violations logged.</span>
                      ) : (
                        <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.8rem' }}>
                          {violations.map((v) => (
                            <div key={v._id} style={{ padding: '4px 0', color: 'var(--text-muted)' }}>
                              {new Date(v.timestamp).toLocaleTimeString()} — {v.violationType} ({v.severity})
                              <EvidenceStatus violation={v} />
                            </div>
                          ))}
                        </div>
                      )}
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
