
const PDFDocument = require('pdfkit');

const MAX_IMAGES = 6;

const fmt = (d) =>
  new Date(d).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  }) + ' IST';

/**
 * Builds the exam integrity report as a PDF Buffer.
 * @param {{ report, student, exam, violations: any[], evidence: Map<string, Buffer> }} data
 */
function buildReportPdf({ report, student, exam, violations, evidence }) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 50,
      info: { Title: `Exam report - ${exam.title}` },
    });

    const chunks = [];

    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const s = report.summary || {};

    // Report heading
    doc.fontSize(20).text('Exam Integrity Report', { align: 'left' });

    doc.moveDown(0.3)
      .fontSize(10)
      .fillColor('#555')
      .text(`Generated ${fmt(report.createdAt || Date.now())}`);

    doc.fillColor('#000').moveDown();

    // Student and exam details
    doc.fontSize(13).text(exam.title);

    doc.fontSize(11)
      .text(`Student: ${student.name}${student.studentId ? ` (${student.studentId})` : ''}`)
      .text(`Score: ${s.score} / ${s.totalMarks}`)
      .text(`Correct answers: ${s.correctAnswers} / ${s.totalQuestions}`)
      .text(`Violations detected: ${s.violationCount}`)
      .text(`Cheating percentage (rule-based indicator): ${s.cheatingPercentage}%`)
      .text(`Status: ${String(s.finalStatus || '').toUpperCase()}`);

    doc.moveDown(0.5)
      .fontSize(9)
      .fillColor('#555')
      .text(
        'The percentage is a rule-based sum of severity weights, not a probability of cheating. ' +
        'Violation events and screenshots are signals for human review, not proof of misconduct.'
      );

    doc.fillColor('#000');

    // Violation timeline
    doc.moveDown().fontSize(13).text('Violation timeline');
    doc.moveDown(0.3).fontSize(10);

    if (violations.length === 0) {
      doc.text('No violations were logged.');
    } else {
      violations.forEach((v) => {
        const hasShot = evidence.has(String(v._id))
          ? '  [screenshot]'
          : v.screenshotStatus === 'failed'
            ? '  [screenshot unavailable]'
            : '';

        if (doc.y > doc.page.height - 70) {
          doc.addPage();
        }

        doc.text(
          `${fmt(v.timestamp)}   ${v.violationType}   (${v.severity})${hasShot}`
        );
      });
    }

    // Evidence screenshots
    const shots = violations
      .filter((v) => evidence.has(String(v._id)))
      .slice(0, MAX_IMAGES);

    if (shots.length > 0) {
      doc.addPage();

      doc.fontSize(13).text('Evidence screenshots');

      const totalEvidence = violations.filter(
        (v) => evidence.has(String(v._id))
      ).length;

      const extra = totalEvidence - shots.length;

      if (extra > 0) {
        doc.fontSize(9)
          .fillColor('#555')
          .text(
            `Showing the first ${shots.length}; ${extra} more are available in the dashboard.`
          );

        doc.fillColor('#000');
      }

      doc.moveDown(0.5);

      shots.forEach((v) => {
        const imageBuffer = evidence.get(String(v._id));

        if (!imageBuffer || !Buffer.isBuffer(imageBuffer)) {
          console.warn(
            `Missing or invalid screenshot buffer for violation: ${v._id}`
          );

          doc.fontSize(9).text(
            `${fmt(v.timestamp)} - ${v.violationType} (${v.severity})`
          );

          doc.text('(screenshot data unavailable)');
          doc.moveDown(1);

          return;
        }

        // Ensure enough room for the heading and screenshot.
        if (doc.y + 310 > doc.page.height - 50) {
          doc.addPage();
        }

        doc.fontSize(10).text(
          `${fmt(v.timestamp)} - ${v.violationType} (${v.severity})`
        );

        const imageY = doc.y + 8;

        try {
          doc.image(imageBuffer, 50, imageY, {
            fit: [495, 270],
            align: 'center',
            valign: 'center',
          });

          // Move cursor below the image to prevent overlapping.
          doc.y = imageY + 285;

        } catch (err) {
          console.error(
            `Screenshot embedding failed for ${v._id}:`,
            err.message
          );

          doc.y = imageY + 20;
          doc.fontSize(9).text('(image could not be embedded)');
          doc.moveDown(1);
        }
      });
    }

    doc.end();
  });
}

module.exports = { buildReportPdf };
