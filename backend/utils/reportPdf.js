const PDFDocument = require('pdfkit');

const MAX_IMAGES = 6;

const fmt = (d) => new Date(d).toLocaleString('en-GB', { timeZone: 'UTC' }) + ' UTC';

/**
 * Builds the exam integrity report as a PDF Buffer.
 * @param {{ report, student, exam, violations: any[], evidence: Map<string, Buffer> }} data
 */
function buildReportPdf({ report, student, exam, violations, evidence }) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 50, info: { Title: `Exam report - ${exam.title}` } });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const s = report.summary || {};
    doc.fontSize(20).text('Exam Integrity Report', { align: 'left' });
    doc.moveDown(0.3).fontSize(10).fillColor('#555').text(`Generated ${fmt(report.createdAt || Date.now())}`);
    doc.fillColor('#000').moveDown();

    doc.fontSize(13).text(exam.title);
    doc.fontSize(11)
      .text(`Student: ${student.name}${student.studentId ? ` (${student.studentId})` : ''}`)
      .text(`Score: ${s.score} / ${s.totalMarks}`)
      .text(`Correct answers: ${s.correctAnswers} / ${s.totalQuestions}`)
      .text(`Violations detected: ${s.violationCount}`)
      .text(`Cheating percentage (rule-based indicator): ${s.cheatingPercentage}%`)
      .text(`Status: ${String(s.finalStatus || '').toUpperCase()}`);
    doc.moveDown(0.5).fontSize(9).fillColor('#555').text(
      'The percentage is a rule-based sum of severity weights, not a probability of cheating. ' +
      'Violation events and screenshots are signals for human review, not proof of misconduct.'
    );
    doc.fillColor('#000');

    doc.moveDown().fontSize(13).text('Violation timeline');
    doc.moveDown(0.3).fontSize(10);
    if (violations.length === 0) {
      doc.text('No violations were logged.');
    } else {
      violations.forEach((v) => {
        const hasShot = evidence.has(String(v._id)) ? '  [screenshot]' : v.screenshotStatus === 'failed' ? '  [screenshot unavailable]' : '';
        if (doc.y > doc.page.height - 70) doc.addPage();
        doc.text(`${fmt(v.timestamp)}   ${v.violationType}   (${v.severity})${hasShot}`);
      });
    }

    const shots = violations.filter((v) => evidence.has(String(v._id))).slice(0, MAX_IMAGES);
    if (shots.length) {
      doc.addPage();
      doc.fontSize(13).text('Evidence screenshots');
      const extra = violations.filter((v) => evidence.has(String(v._id))).length - shots.length;
      if (extra > 0) doc.fontSize(9).fillColor('#555').text(`Showing the first ${shots.length}; ${extra} more are available in the dashboard.`).fillColor('#000');
      doc.moveDown(0.5);
      shots.forEach((v) => {
        if (doc.y + 290 > doc.page.height - 50) doc.addPage();
        doc.fontSize(10).text(`${fmt(v.timestamp)} - ${v.violationType} (${v.severity})`);
        doc.moveDown(0.2);
        try {
          doc.image(evidence.get(String(v._id)), { fit: [495, 270] });
        } catch {
          doc.text('(image could not be embedded)');
        }
        doc.moveDown(0.8);
      });
    }

    doc.end();
  });
}

module.exports = { buildReportPdf };
