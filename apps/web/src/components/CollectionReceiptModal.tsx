import { useEffect, useState } from 'react';
import { Download, Printer, X } from 'lucide-react';
import { receiptsApi, type FullReceiptDTO } from '../lib/api';

export function CollectionReceiptModal({
  receiptNumber,
  onClose,
}: {
  receiptNumber: string;
  onClose: () => void;
}) {
  const [receipt, setReceipt] = useState<FullReceiptDTO | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    receiptsApi
      .getByNumber(receiptNumber)
      .then((r) => setReceipt(r.receipt))
      .catch((err) =>
        setError(err instanceof Error ? err.message : 'Unable to load receipt')
      );
  }, [receiptNumber]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 print:bg-white print:p-0">
      <div className="w-full max-w-2xl rounded-2xl bg-white p-8 shadow-2xl print:shadow-none">
        <div className="no-print mb-4 flex items-center justify-between border-b border-slate-200 pb-3">
          <span className="font-mono text-xs font-bold text-slate-500">
            Print-Ready Collection Receipt
          </span>
          <div className="flex items-center gap-2">
            <a
              href={`/api/v1/receipts/${encodeURIComponent(receiptNumber)}/pdf`}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f2744] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#163a66]"
            >
              <Download className="h-3.5 w-3.5" />
              Download PDF
            </a>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Printer className="h-3.5 w-3.5" />
              Print
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded p-1 text-slate-400 hover:bg-slate-100"
              aria-label="Close receipt view"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {error && (
          <div className="rounded-lg bg-rose-50 p-4 text-sm text-rose-800">
            {error}
          </div>
        )}

        {receipt && (
          <div className="space-y-5">
            <div className="border-b border-slate-200 pb-4 text-center">
              <div className="text-base font-extrabold tracking-wide text-[#0f2744]">
                BAPUJI INSTITUTE OF ENGINEERING &amp; TECHNOLOGY (BIET)
              </div>
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Campus Connect — Official Lost &amp; Found Collection Receipt
              </div>
              <div className="mt-2 inline-block rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1 font-mono text-sm font-bold text-emerald-900">
                {receipt.receiptNumber} · VERIFIED &amp; RETURNED
              </div>
            </div>

            <dl className="grid gap-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs font-semibold text-slate-500">Item Name</dt>
                <dd className="font-bold text-slate-900">{receipt.itemName}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold text-slate-500">Category</dt>
                <dd className="text-slate-800">{receipt.categoryName}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold text-slate-500">
                  Physical Item Tag
                </dt>
                <dd className="font-mono text-slate-900">
                  {receipt.physicalItemId ?? 'N/A'}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold text-slate-500">
                  Claim Reference
                </dt>
                <dd className="font-mono text-slate-900">{receipt.claimRef}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold text-slate-500">Recipient</dt>
                <dd className="font-semibold text-slate-900">
                  {receipt.recipientName} ({receipt.recipientInstitutionalId})
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold text-slate-500">
                  ID Verified In-Person
                </dt>
                <dd className="text-slate-900">{receipt.recipientIdChecked}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold text-slate-500">
                  Verified &amp; Handed Over By
                </dt>
                <dd className="text-slate-900">{receipt.verifiedByAdminName}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold text-slate-500">
                  Handover Date &amp; Time
                </dt>
                <dd className="text-slate-900">
                  {new Date(receipt.handedOverAt).toLocaleString()}
                </dd>
              </div>
            </dl>

            {receipt.notes && (
              <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-700">
                <strong>Handover Notes:</strong> {receipt.notes}
              </div>
            )}

            <div className="mt-8 grid grid-cols-2 gap-8 border-t border-slate-200 pt-8 text-center text-xs text-slate-500">
              <div>
                <div className="border-t border-slate-400 pt-1">
                  Recipient Signature
                </div>
              </div>
              <div>
                <div className="border-t border-slate-400 pt-1">
                  BIET Authorised Administrator
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
