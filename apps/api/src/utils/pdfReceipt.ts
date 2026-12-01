import PDFDocument from 'pdfkit';

export interface ReceiptPdfData {
  receiptNumber: string;
  claimRef: string;
  physicalItemId: string | null;
  itemName: string;
  categoryName: string;
  foundReportRef: string | null;
  recipientName: string;
  recipientInstitutionalId: string;
  recipientIdChecked: string;
  verifiedByAdminName: string;
  verificationOutcome: string;
  handedOverAt: string;
  notes: string | null;
}

export function generateCollectionReceiptPdf(data: ReceiptPdfData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 50 });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    // Header
    doc
      .fontSize(18)
      .font('Helvetica-Bold')
      .fillColor('#0f2744')
      .text('BAPUJI INSTITUTE OF ENGINEERING & TECHNOLOGY (BIET)', {
        align: 'center',
      });
    doc
      .moveDown(0.25)
      .fontSize(12)
      .font('Helvetica-Bold')
      .fillColor('#334155')
      .text('BIET Campus Connect — Official Lost & Found Collection Receipt', {
        align: 'center',
      });

    doc.moveDown(0.75);
    doc
      .moveTo(50, doc.y)
      .lineTo(545, doc.y)
      .strokeColor('#cbd5e1')
      .lineWidth(1)
      .stroke();

    doc.moveDown(0.75);
    doc.fontSize(11).fillColor('#0f172a');

    const rows: [string, string][] = [
      ['Receipt Number', data.receiptNumber],
      ['Handover Timestamp', new Date(data.handedOverAt).toUTCString()],
      ['Verification Outcome', `${data.verificationOutcome} (Custody: RETURNED)`],
      ['Claim Reference', data.claimRef],
      ['Physical Item Tag', data.physicalItemId ?? 'N/A'],
      ['Found Report Reference', data.foundReportRef ?? 'Manual Admin Intake'],
      ['Item Name', data.itemName],
      ['Category', data.categoryName],
      ['Recipient Name', data.recipientName],
      ['Recipient Institutional ID', data.recipientInstitutionalId],
      ['ID Card Checked In-Person', data.recipientIdChecked],
      ['Verified & Handed Over By', data.verifiedByAdminName],
    ];

    for (const [label, value] of rows) {
      doc
        .font('Helvetica-Bold')
        .text(`${label}: `, { continued: true })
        .font('Helvetica')
        .text(value);
      doc.moveDown(0.35);
    }

    if (data.notes) {
      doc.moveDown(0.4);
      doc.font('Helvetica-Bold').text('Handover Notes:');
      doc.font('Helvetica').text(data.notes);
    }

    doc.moveDown(2.5);
    const sigY = doc.y;
    doc.moveTo(60, sigY).lineTo(230, sigY).strokeColor('#64748b').stroke();
    doc.moveTo(350, sigY).lineTo(520, sigY).strokeColor('#64748b').stroke();
    doc.moveDown(0.3);
    doc.fontSize(9).fillColor('#475569');
    doc.text('Recipient Signature', 60, doc.y, { width: 170, align: 'center' });
    doc.text('BIET Authorised Administrator', 350, doc.y - 11, {
      width: 170,
      align: 'center',
    });

    doc.moveDown(2);
    doc
      .fontSize(8)
      .fillColor('#64748b')
      .text(
        'This receipt confirms physical custody transfer after in-person identity and ownership verification at the BIET Administrative Office.',
        50,
        doc.y,
        { align: 'center', width: 495 }
      );

    doc.end();
  });
}
