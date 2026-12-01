import PDFDocument from 'pdfkit';

export interface SummaryReportPdfData {
  generatedAt: string;
  generatedBy: string;
  countsByStatus: { status: string; count: number }[];
  recentLogs: {
    id: number;
    actionCode: string;
    adminName: string;
    targetTable: string;
    targetId: string;
    createdAt: string;
  }[];
}

export function generateAdminSummaryPdf(data: SummaryReportPdfData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 45 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc
      .fontSize(16)
      .font('Helvetica-Bold')
      .fillColor('#0f2744')
      .text('BIET Campus Connect — Lost & Found Audit & Custody Report', {
        align: 'center',
      });
    doc
      .moveDown(0.3)
      .fontSize(10)
      .font('Helvetica')
      .fillColor('#475569')
      .text(
        `Generated: ${new Date(data.generatedAt).toUTCString()} by ${data.generatedBy}`,
        { align: 'center' }
      );

    doc.moveDown(1);
    doc
      .fontSize(12)
      .font('Helvetica-Bold')
      .fillColor('#0f172a')
      .text('1. Physical Inventory Custody Summary');
    doc.moveDown(0.3);
    doc.fontSize(10).font('Helvetica');
    for (const row of data.countsByStatus) {
      doc.text(`• ${row.status}: ${row.count} item(s)`);
    }

    doc.moveDown(1);
    doc
      .fontSize(12)
      .font('Helvetica-Bold')
      .text('2. Recent Append-Only Administrator Audit Logs');
    doc.moveDown(0.3);
    doc.fontSize(9).font('Helvetica');
    for (const log of data.recentLogs.slice(0, 35)) {
      doc.text(
        `#${log.id} | ${new Date(log.createdAt).toISOString()} | ${log.actionCode} | ${log.adminName} | ${log.targetTable}:${log.targetId}`
      );
    }

    doc.end();
  });
}
