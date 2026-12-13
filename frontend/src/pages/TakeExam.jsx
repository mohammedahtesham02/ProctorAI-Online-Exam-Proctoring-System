import { useEffect, useRef, useState, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import api from '../api/axios';
import * as faceapi from 'face-api.js';
import { YOLO } from '@ultralytics/yolo';
import { captureEvidence } from '../utils/captureEvidence';

export default function TakeExam() {
  const { id } = useParams();
  const navigate = useNavigate();
  const videoRef = useRef(null);

  const [exam, setExam] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [submission, setSubmission] = useState(null);
  const [answers, setAnswers] = useState({});
  const [currentQ, setCurrentQ] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [timeLeft, setTimeLeft] = useState(0);
  const [submitted, setSubmitted] = useState(false);
  const [result, setResult] = useState(null);
  const [started, setStarted] = useState(false);
  const [violationCount, setViolationCount] = useState(0);

  const violationCountRef = useRef(0);
  const submissionIdRef = useRef(null);
  const submittedRef = useRef(false);
  const streamRef = useRef(null);
  const yoloModelRef = useRef(null);
  const phoneCooldownRef = useRef(0);

  // Load exam, questions, and create/resume submission
  useEffect(() => {
    const load = async () => {
      try {
        const examRes = await api.get(`/exams/${id}`);
        const qRes = await api.get(`/questions/exam/${id}`);
        setExam(examRes.data.exam);
        setQuestions(qRes.data.questions);
        setTimeLeft(examRes.data.exam.duration * 60);
      } catch (err) {
        setError(err.response?.data?.message || 'Could not load exam.');
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [id]);

  const beginExam = async () => {
    try {
      await faceapi.nets.tinyFaceDetector.loadFromUri('/models');
      const { data } = await api.post('/submissions/start', { examId: id });
      setSubmission(data.submission);
      submissionIdRef.current = data.submission._id;

      // Resume safely after a refresh: restore saved answers, the violation count
      // and the remaining time (duration minus time already elapsed since the attempt began).
      const saved = {};
      (data.submission.answers || []).forEach((a) => {
        saved[String(a.question)] = a.answerGiven;
      });
      setAnswers(saved);
      violationCountRef.current = data.submission.violationCount || 0;
      setViolationCount(data.submission.violationCount || 0);
      if (exam?.duration) {
        const elapsed = Math.floor((Date.now() - new Date(data.submission.startTime).getTime()) / 1000);
        setTimeLeft(Math.max(0, exam.duration * 60 - Math.max(0, elapsed)));
      }

      // request webcam
      if (exam?.proctoringSettings?.webcamRequired && navigator.mediaDevices) {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({ video: true });
          streamRef.current = stream;
        } catch {
          showToast('Webcam access denied — this will be flagged.');
        }
      }

      async ({ image, reason }) => {
            if (!image) return reportFailure(reason || 'capture-error');
            try {
              await api.post(`/violations/${violationId}/screenshot`, { image });
            } catch (err) {
              const status = err.response?.status;
              console.warn('Screenshot upload failed:', status || err.message);
              reportFailure(status && status < 500 && status !== 429 ? 'upload-rejected' : 'upload-failed');
            }
          });
        }
        violationCountRef.current = data.violationCount;
        showToast(`Violation detected: ${violationType.replace(/-/g, ' ')} (${data.violationCount})`);
        setViolationCount(data.violationCount);

       if (data.autoSubmitted) {
         submittedRef.current = true;
         try {
             const { data: subData } = await api.get(`/submissions/${submissionIdRef.current}`);
             setResult(subData.submission);
        } catch {
    // ignore fetch errors, still mark as submitted
     }
     setSubmitted(true);
     showToast('Violation limit reached — exam auto-submitted.');
}
      } catch {
        // fail silently on logging errors, don't block the student
      }
    },
    [id]
  );

  // Tab-switch / window-blur detection
  useEffect(() => {
    if (!started) return;

    const handleVisibility = () => {
      if (document.hidden) logViolation('tab-switch', 'medium');
    };
    const handleBlur = () => logViolation('window-blur', 'low');
    const handleFullscreenChange = () => {
      if (!document.fullscreenElement) logViolation('fullscreen-exit', 'high');
    };
    const handleContextMenu = (e) => {
      e.preventDefault();
      logViolation('right-click', 'low');
    };
    const handleCopy = (e) => {
      e.preventDefault();
      logViolation('copy-paste-attempt', 'low');
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('blur', handleBlur);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('contextmenu', handleContextMenu);
    document.addEventListener('copy', handleCopy);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('blur', handleBlur);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('contextmenu', handleContextMenu);
      document.removeEventListener('copy', handleCopy);
    };
  }, [started, logViolation]);

// Attach the existing webcam stream after the exam UI has rendered.
useEffect(() => {
  if (!started || !videoRef.current || !streamRef.current) return;

  videoRef.current.srcObject = streamRef.current;
  videoRef.current.play().catch(() => {});
}, [started]);

// YOLO mobile-phone detection. Reuses the same webcam stream as face detection.
useEffect(() => {
  if (!started || submitted || !exam?.proctoringSettings?.webcamRequired) return;

  let cancelled = false;
  let timer;
  let consecutivePhoneDetections = 0;

  const runDetection = async () => {
    if (cancelled || submittedRef.current) return;

    const video = videoRef.current;
    if (!video || video.readyState !== 4) {
      timer = setTimeout(runDetection, 1500);
      return;
    }

    try {
      if (!yoloModelRef.current) {
        yoloModelRef.current = await YOLO.load('/models/yolo26n.onnx');
      }

      if (cancelled || submittedRef.current) return;

      const results = await yoloModelRef.current.predict(video);
      if (cancelled || submittedRef.current) return;

      const phoneDetected = (results.boxes || []).some((box) =>
        String(box.name).toLowerCase() === 'cell phone' && box.conf >= 0.5
      );

      if (phoneDetected) {
        consecutivePhoneDetections += 1;

        const now = Date.now();
        if (consecutivePhoneDetections >= 3 && now - phoneCooldownRef.current >= 30000) {
          phoneCooldownRef.current = now;
          consecutivePhoneDetections = 0;
          logViolation('mobile-phone-detected', 'medium');
        }
      } else {setStarted(true);

      // request fullscreen
      if (exam?.proctoringSettings?.fullscreenRequired && document.documentElement.requestFullscreen) {
        document.documentElement.requestFullscreen().catch(() => {});
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Could not start exam.');
    }
  };

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3500);
  };

  const logViolation = useCallback(
    async (violationType, severity = 'medium') => {
      if (!submissionIdRef.current || submittedRef.current) return;
      // Start capturing the exam interface (including the webcam box) right now, in parallel
      // with logging; it never blocks or fails the violation itself.
      const evidencePromise = captureEvidence(videoRef.current);
      try {
        const { data } = await api.post('/violations', {
          examId: id,
          submissionId: submissionIdRef.current,
          violationType,
          severity,
        });
        const violationId = data.violation?._id;
        if (violationId) {
          // Upload the screenshot; if capture or upload fails, tell the server why so the
          // teacher sees "screenshot unavailable (reason)" instead of silently missing evidence.
          const reportFailure = (reason) =>
            api.post(`/violations/${violationId}/screenshot-failed`, { reason }).catch(() => {});
          evidencePromise.then(
        consecutivePhoneDetections = 0;
      }
    } catch (err) {
      console.error('YOLO detection error:', err);
    }

    if (!cancelled && !submittedRef.current) {
      timer = setTimeout(runDetection, 1500);
    }
  };

  runDetection();

  return () => {
    cancelled = true;
    clearTimeout(timer);
  };
}, [started, submitted, exam, logViolation]);

// Stop the webcam as soon as the exam is submitted.
useEffect(() => {
  if (submitted) {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }
}, [submitted]);

// Also stop the webcam if the user leaves the exam page.
useEffect(() => {
  return () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  };
}, []);


// Face detection
const lastFaceViolationRef = useRef({
  noFace: 0,
  multipleFaces: 0,
});

useEffect(() => {
  if (!started || submitted) return;

  const COOLDOWN = 15000;

  const interval = setInterval(async () => {
    if (!videoRef.current || videoRef.current.readyState !== 4) return;

    try {
      const detections = await faceapi.detectAllFaces(
        videoRef.current,
        new faceapi.TinyFaceDetectorOptions()
      );

      const now = Date.now();

      if (detections.length === 0) {
        if (now - lastFaceViolationRef.current.noFace >= COOLDOWN) {
          lastFaceViolationRef.current.noFace = now;
          logViolation('no-face-detected', 'high');
        }
      } else if (detections.length > 1) {
        if (now - lastFaceViolationRef.current.multipleFaces >= COOLDOWN) {
          lastFaceViolationRef.current.multipleFaces = now;
          logViolation('multiple-faces-detected', 'high');
        }
      }
    } catch (e) {
      // Ignore detection errors
    }
  }, 5000);

  return () => clearInterval(interval);
}, [started, submitted, logViolation]);




  // Countdown timer + auto-submit at zero
  useEffect(() => {
    if (!started || submitted) return;
    if (timeLeft <= 0) {
      handleSubmit();
      return;
    }
    const interval = setInterval(() => setTimeLeft((t) => t - 1), 1000);
    return () => clearInterval(interval);
  }, [started, timeLeft, submitted]);

  const handleAnswerChange = (questionId, value) => {
    setAnswers((prev) => ({ ...prev, [questionId]: value }));
    // autosave
    api.put(`/submissions/${submissionIdRef.current}/answer`, {
      questionId,
      answerGiven: value,
    }).catch(() => {});
  };

  const handleSubmit = async () => {
    if (submittedRef.current) return;
    submittedRef.current = true;
    try {
      await api.put(`/submissions/${submissionIdRef.current}/submit`);
      const { data } = await api.get(`/submissions/${submissionIdRef.current}`);
      setResult(data.submission);
      setSubmitted(true);
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    } catch (err) {
      setError(err.response?.data?.message || 'Submit failed.');
    }
  };

  const formatTime = (secs) => {
    const m = Math.floor(secs / 60).toString().padStart(2, '0');
    const s = (secs % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };

  if (loading) return <div className="container"><p>Loading exam...</p></div>;
  if (error && !started) return <div className="container"><div className="error-banner">{error}</div></div>;

  if (submitted) {
    return (
  <div className="container-narrow">
    <div className="auth-card">
      <h2>Exam submitted</h2>
      {!result ? (
        <p>Loading your results...</p>
      ) : (
        <>
          <p style={{ fontSize: '1.3rem', margin: '12px 0' }}>
            Score: <strong>{result.score}</strong> / {result.exam?.totalMarks ?? '—'}
          </p>
          {result.status === 'auto-submitted' && (
            <p style={{ color: '#e06666' }}>
              ⚠ This exam was auto-submitted due to violations.
            </p>
          )}
          <div style={{ margin: '14px 0', fontSize: '0.9rem', opacity: 0.85 }}>
            <div>Violations detected: {result.violationCount}</div>
            <div>Cheating percentage: {result.cheatingPercentage}%</div>
            {result.flaggedForReview && (
              <div style={{ color: '#e06666' }}>Flagged for teacher review</div>
            )}
          </div>
        </>
      )}
      <button className="btn btn-primary" onClick={() => navigate('/dashboard')}>
        Back to dashboard
      </button>
    </div>
  </div>
);
  }

  if (!started) {
    return (
      <div className="container-narrow">
        <div className="auth-card">
          <h2>{exam?.title}</h2>
          <p>{exam?.description || 'No additional instructions provided.'}</p>
          <div style={{ margin: '18px 0', fontFamily: 'var(--font-mono)', fontSize: '0.85rem', color: 'var(--text-muted)' }}>
            <div>Duration: {exam?.duration} minutes</div>
            <div>Questions: {questions.length}</div>
            <div>Total marks: {exam?.totalMarks}</div>
            {exam?.proctoringSettings?.webcamRequired && <div>⚠ Webcam monitoring required</div>}
            {exam?.proctoringSettings?.fullscreenRequired && <div>⚠ Fullscreen mode required</div>}
            <div>⚠ Tab switches allowed before auto-submit: {exam?.proctoringSettings?.tabSwitchLimit}</div>
          </div>
          <button className="btn btn-primary btn-block" onClick={beginExam}>
            Begin exam
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="exam-taking-shell">
      {exam?.proctoringSettings?.webcamRequired && (
        <div className="proctor-monitor">
          <video ref={videoRef} autoPlay muted playsInline />
          <div className="proctor-monitor-label">
            <span className="rec-dot" /> monitoring
          </div>
        </div>
      )}

      <div className="page-header" style={{ alignItems: 'center' }}>
        <h2 style={{ margin: 0 }}>{exam?.title}</h2>
        <div className="exam-timer">{formatTime(timeLeft)}</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <div
        title="Violations detected"
        style={{
        padding: '4px 10px',
        borderRadius: 12,
        fontSize: '0.85rem',
        background: violationCount === 0 ? '#1f3d2b' : '#4a1f1f',
        color: violationCount === 0 ? '#7ddc9b' : '#ff8080',
      }}
  >
       ⚠ {violationCount} / {exam?.proctoringSettings?.tabSwitchLimit ?? 3}
       </div>
       <div className="exam-timer">{formatTime(timeLeft)}</div>
       </div>
       </div>

  {questions.length > 0 && (() => {
  const q = questions[currentQ];
  return (
    <div className="question-block" key={q._id}>
      <div className="question-number">Question {currentQ + 1} of {questions.length} · {q.marks} mark(s)</div>
      <p style={{ color: 'var(--text)', fontSize: '1rem', marginBottom: 14 }}>{q.questionText}</p>

      {q.questionType === 'short-answer' ? (
      <input
      type="text"
      autoComplete="off"
      value={answers[q._id] || ''}
      onChange={(e) => {
      const v = e.target.value;
      if (v.trim().split(/\s+/).filter(Boolean).length <= 2) handleAnswerChange(q._id, v);
      }}
      placeholder="One or two words"
      />
      ) : q.questionType === 'true-false' ? (
        ['True', 'False'].map((opt) => (
          <label
            key={opt}
            className={`option-row ${answers[q._id] === opt ? 'selected' : ''}`}
          >
            <input
              type="radio"
              name={q._id}
              checked={answers[q._id] === opt}
              onChange={() => handleAnswerChange(q._id, opt)}
            />
            {opt}
          </label>
        ))
      ) : (
        q.options?.map((opt, oi) => (
          <label
            key={oi}
            className={`option-row ${answers[q._id] === opt ? 'selected' : ''}`}
          >
            <input
              type="radio"
              name={q._id}
              checked={answers[q._id] === opt}
              onChange={() => handleAnswerChange(q._id, opt)}
            />
            {opt}
          </label>
        ))
      )}

      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 24 }}>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={currentQ === 0}
          onClick={() => setCurrentQ((c) => c - 1)}
        >
          Previous
        </button>

        {currentQ < questions.length - 1 ? (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setCurrentQ((c) => c + 1)}
          >
            Next
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleSubmit}
          >
            Submit exam
          </button>
        )}
      </div>
    </div>
  );
})()}

      <button className="btn btn-primary btn-block" onClick={handleSubmit}>
        Submit exam
      </button>

      {toast && <div className="violation-toast">{toast}</div>}
    </div>
  );
}
