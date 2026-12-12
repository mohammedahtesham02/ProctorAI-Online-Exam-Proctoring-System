import html2canvas from 'html2canvas';

// Captures ONE screenshot of the exam interface exactly as the student sees it, including
// the existing webcam preview box (top-right). Nothing else is captured: no separate webcam
// image, no separate page image.
//
// html2canvas cannot read live <video> frames, so the current frame is copied to a still
// image and swapped into the cloned page only (the real <video> is never touched).

const MAX_WIDTH = 1000;      // px, output width cap
const MAX_DATA_URL = 520000; // ~380 KB of JPEG; the server accepts up to 400 KB
const TIMEOUT_MS = 8000;

let last = { time: 0, promise: null };

function snapshotVideo(video) {
  try {
    if (!video || video.readyState < 2 || !video.videoWidth) return null;
    const c = document.createElement('canvas');
    c.width = video.videoWidth;
    c.height = video.videoHeight;
    c.getContext('2d').drawImage(video, 0, 0);
    return c.toDataURL('image/jpeg', 0.8);
  } catch {
    return null;
  }
}

async function render(video) {
  const frame = snapshotVideo(video); // taken immediately, at the moment of the violation
  const width = window.innerWidth;
  const height = window.innerHeight;
  const scale = Math.min(1, MAX_WIDTH / width);
  const bg = getComputedStyle(document.body).backgroundColor;

  const canvas = await html2canvas(document.body, {
    scale,
    logging: false,
    useCORS: true,
    backgroundColor: bg && bg !== 'rgba(0, 0, 0, 0)' ? bg : '#ffffff',
    x: window.scrollX,
    y: window.scrollY,
    width,
    height,
    windowWidth: width,
    windowHeight: height,
    onclone: (doc) => {
      if (!frame) return;
      const v = doc.querySelector('.proctor-monitor video');
      if (!v || !v.parentNode) return;
      const img = doc.createElement('img');
      img.src = frame;
      img.style.width = '100%';
      img.style.display = 'block';
      v.parentNode.replaceChild(img, v);
    },
  });

  let dataUrl = canvas.toDataURL('image/jpeg', 0.6);
  if (dataUrl.length > MAX_DATA_URL) dataUrl = canvas.toDataURL('image/jpeg', 0.4);
  return dataUrl.length <= MAX_DATA_URL
    ? { image: dataUrl, reason: null }
    : { image: null, reason: 'image-too-large' };
}

/**
 * Starts capturing the exam interface. Never throws and never blocks the caller:
 * resolves to { image, reason } - a JPEG data URL, or image: null with a reason code
 * ('capture-error' | 'capture-timeout' | 'image-too-large') if the capture failed.
 * Violations fired within 1.5 s of each other (e.g. tab-switch + window-blur) share one capture.
 */
export function captureEvidence(video) {
  const now = Date.now();
  if (last.promise && now - last.time < 1500) return last.promise;

  const attempt = render(video).catch((err) => {
    console.warn('Evidence capture failed:', err?.message || err);
    return { image: null, reason: 'capture-error' };
  });
  const timeout = new Promise((resolve) => setTimeout(() => resolve({ image: null, reason: 'capture-timeout' }), TIMEOUT_MS));
  last = { time: now, promise: Promise.race([attempt, timeout]) };
  return last.promise;
}
