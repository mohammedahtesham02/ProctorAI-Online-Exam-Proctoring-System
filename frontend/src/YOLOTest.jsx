
import { useEffect, useRef, useState } from 'react';
import { YOLO } from '@ultralytics/yolo';

export default function YOLOTest() {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const modelRef = useRef(null);
  const streamRef = useRef(null);
  const runningRef = useRef(false);

  const [status, setStatus] = useState('Loading model...');
  const [detections, setDetections] = useState([]);

  useEffect(() => {
    let cancelled = false;
    let timer;

    const start = async () => {
      try {
        const model = await YOLO.load('/models/yolo26n.onnx');

        if (cancelled) return;

        modelRef.current = model;
        setStatus('Model loaded. Starting camera...');

        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user' },
          audio: false
        });

        if (cancelled) {
          stream.getTracks().forEach(track => track.stop());
          return;
        }

        streamRef.current = stream;
        videoRef.current.srcObject = stream;

        await videoRef.current.play();

        runningRef.current = true;
        setStatus('Camera and YOLO running');

        const detect = async () => {
          if (!runningRef.current || cancelled) return;

          try {
            const results = await model.predict(videoRef.current);

            if (cancelled) return;

            const boxes = results.boxes || [];

            const filtered = boxes.filter(box =>
              ['cell phone', 'book'].includes(
                String(box.name).toLowerCase()
              )
            );

            setDetections(filtered);

            const canvas = canvasRef.current;
            const video = videoRef.current;

            if (canvas && video) {
              const ctx = canvas.getContext('2d');

              canvas.width = video.videoWidth;
              canvas.height = video.videoHeight;

              ctx.clearRect(0, 0, canvas.width, canvas.height);

              filtered.forEach(box => {
                const x1 = box.x1;
                const y1 = box.y1;
                const x2 = box.x2;
                const y2 = box.y2;

                ctx.strokeStyle = '#00ff00';
                ctx.lineWidth = 3;
                ctx.strokeRect(x1, y1, x2 - x1, y2 - y1);

                ctx.fillStyle = '#00ff00';
                ctx.font = '18px Arial';
                ctx.fillText(
                  `${box.name} ${(box.conf * 100).toFixed(1)}%`,
                  x1,
                  Math.max(20, y1 - 8)
                );
              });
            }

          } catch (error) {
            console.error('Detection error:', error);
            setStatus('Detection error. Check console.');
          }

          if (runningRef.current && !cancelled) {
            timer = setTimeout(detect, 1500);
          }
        };

        detect();

      } catch (error) {
        console.error('YOLO initialization error:', error);
        setStatus(error.message || 'Initialization failed');
      }
    };

    start();

    return () => {
      cancelled = true;
      runningRef.current = false;
      clearTimeout(timer);

      streamRef.current?.getTracks().forEach(track => track.stop());
    };
  }, []);

  return (
    <div style={{ padding: 24 }}>
      <h2>ProctorAI - YOLO Object Detection Test</h2>

      <p>Status: {status}</p>

      <div style={{ position: 'relative', width: '100%', maxWidth: 640 }}>
        <video
          ref={videoRef}
          muted
          playsInline
          style={{ width: '100%', display: 'block' }}
        />

        <canvas
          ref={canvasRef}
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            pointerEvents: 'none'
          }}
        />
      </div>

      <h3>Detected objects</h3>

      {detections.length === 0 ? (
        <p>No phone or book detected.</p>
      ) : (
        detections.map((item, index) => (
          <p key={index}>
            {item.name} — {(item.conf * 100).toFixed(1)}% confidence
          </p>
        ))
      )}
    </div>
  );
}
