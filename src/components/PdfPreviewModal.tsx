import { useEffect, useState } from 'react';
import { Download, ExternalLink, Mail, MessageCircle, Printer, X } from 'lucide-react';
import type jsPDF from 'jspdf';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import pdfWorkerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import { sendPdfViaEmailApi } from '../lib/apiClient.ts';
import {
  downloadPdfReliably,
  prepareServerPdfUrl,
  shareDocumentViaWhatsApp,
  type PreparedPdfUrls,
} from '../lib/pdfGenerator.ts';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface PdfPreviewModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  filename: string;
  pdfDoc: jsPDF | null;
  whatsappNumber?: string;
  whatsappMessage: string;
  customerEmail?: string;
  emailSubject?: string;
  emailBody?: string;
}

export function PdfPreviewModal({
  open,
  onClose,
  title,
  filename,
  pdfDoc,
  whatsappNumber = '',
  whatsappMessage,
  customerEmail = '',
  emailSubject = '',
  emailBody = '',
}: PdfPreviewModalProps) {
  const [pageImages, setPageImages] = useState<string[]>([]);
  const [rendering, setRendering] = useState(false);
  const [renderError, setRenderError] = useState('');
  const [preparedUrls, setPreparedUrls] = useState<PreparedPdfUrls | null>(null);
  const [shareNote, setShareNote] = useState<string>('');
  const [gmailModalOpen, setGmailModalOpen] = useState(false);
  const [recipientEmail, setRecipientEmail] = useState(customerEmail);
  const [subjectText, setSubjectText] = useState(emailSubject || title);
  const [sendingGmail, setSendingGmail] = useState(false);

  useEffect(() => {
    setRecipientEmail(customerEmail);
    setSubjectText(emailSubject || title);
  }, [customerEmail, emailSubject, title, open]);

  useEffect(() => {
    if (!open || !pdfDoc) {
      setPreparedUrls(null);
      return;
    }
    let cancelled = false;
    void prepareServerPdfUrl(pdfDoc, filename).then((urls) => {
      if (!cancelled && urls) {
        setPreparedUrls(urls);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [open, pdfDoc, filename]);

  useEffect(() => {
    if (!open || !pdfDoc) {
      setPageImages([]);
      setRenderError('');
      return;
    }

    let cancelled = false;
    const renderPages = async () => {
      setRendering(true);
      setRenderError('');
      try {
        const buffer = pdfDoc.output('arraybuffer');
        let pdf: Awaited<ReturnType<typeof pdfjsLib.getDocument>['promise']>;

        try {
          const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
          pdf = await loadingTask.promise;
        } catch {
          // Mobile WebViews may block module Web Workers or lack newer ES APIs inside Worker scope.
          // Load legacy worker onto main thread so globalThis.pdfjsWorker uses our polyfills.
          await import('pdfjs-dist/legacy/build/pdf.worker.mjs');
          const fallbackTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
          pdf = await fallbackTask.promise;
        }

        const images: string[] = [];

        for (let pageNum = 1; pageNum <= pdf.numPages; pageNum += 1) {
          if (cancelled) return;
          const page = await pdf.getPage(pageNum);
          const scale = typeof window !== 'undefined' && window.innerWidth < 640 ? 1.5 : 2;
          const viewport = page.getViewport({ scale });
          const canvas = document.createElement('canvas');
          canvas.width = Math.floor(viewport.width);
          canvas.height = Math.floor(viewport.height);
          const ctx = canvas.getContext('2d');
          if (!ctx) continue;
          await page.render({ canvas, canvasContext: ctx, viewport }).promise;
          images.push(canvas.toDataURL('image/png'));
        }

        if (!cancelled) {
          setPageImages(images);
        }
      } catch (err) {
        if (!cancelled) {
          setRenderError(
            err instanceof Error
              ? err.message
              : 'Preview could not be rendered inline. Use Open PDF or Download PDF below.',
          );
        }
      } finally {
        if (!cancelled) setRendering(false);
      }
    };

    void renderPages();
    return () => {
      cancelled = true;
    };
  }, [open, pdfDoc]);

  if (!open || !pdfDoc) return null;

  const handleDownload = async () => {
    await downloadPdfReliably(pdfDoc, filename, preparedUrls);
    setShareNote(`Downloaded ${filename}`);
  };

  const handleOpenInline = async () => {
    const urls = preparedUrls || (await prepareServerPdfUrl(pdfDoc, filename));
    if (urls?.viewUrl) {
      setPreparedUrls(urls);
      const anchor = document.createElement('a');
      anchor.href = urls.viewUrl;
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
    } else {
      pdfDoc.save(filename);
    }
  };

  const handlePrint = () => {
    if (pageImages.length === 0) {
      pdfDoc.autoPrint();
      void downloadPdfReliably(pdfDoc, filename, preparedUrls);
      setShareNote('Printable PDF downloaded.');
      return;
    }
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    const imgTags = pageImages
      .map(
        (src) =>
          `<div style="page-break-after:always;margin:0;padding:0;"><img src="${src}" style="width:100%;height:auto;display:block;" /></div>`,
      )
      .join('');
    iframe.srcdoc = `<!doctype html><html><head><title>${title}</title><style>@page{margin:0;size:A4;}body{margin:0;padding:0;}</style></head><body>${imgTags}</body></html>`;
    document.body.appendChild(iframe);
    iframe.onload = () => {
      setTimeout(() => {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
        setTimeout(() => {
          if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
        }, 1500);
      }, 150);
    };
  };

  const handleWhatsApp = async () => {
    const mode = await shareDocumentViaWhatsApp(
      pdfDoc,
      filename,
      whatsappNumber,
      whatsappMessage,
      preparedUrls,
    );
    if (mode === 'shared_file') {
      setShareNote('PDF attached via native share sheet.');
    } else {
      setShareNote('PDF downloaded and WhatsApp chat prepared—attach the downloaded PDF in WhatsApp.');
    }
  };

  const handleConfirmSendGmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recipientEmail.includes('@')) return;
    setSendingGmail(true);
    setShareNote('');
    try {
      const dataUri = pdfDoc.output('datauristring');
      const res = await sendPdfViaEmailApi({
        toEmail: recipientEmail.trim(),
        subject: subjectText.trim() || title,
        bodyText: emailBody || whatsappMessage,
        filename,
        pdfBase64: dataUri,
      });
      setGmailModalOpen(false);
      setShareNote(`PDF attached and sent via Gmail SMTP to ${recipientEmail} (ID: ${res.id}).`);
    } catch (err) {
      setShareNote(err instanceof Error ? err.message : 'Unable to send email via Gmail SMTP.');
    } finally {
      setSendingGmail(false);
    }
  };

  const handleFallbackDraft = async () => {
    await downloadPdfReliably(pdfDoc, filename, preparedUrls);
    const mailto = `mailto:${encodeURIComponent(recipientEmail)}?subject=${encodeURIComponent(
      subjectText || title,
    )}&body=${encodeURIComponent(emailBody || whatsappMessage)}`;
    const anchor = document.createElement('a');
    anchor.href = mailto;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    setGmailModalOpen(false);
    setShareNote('PDF downloaded and email draft opened.');
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-2 sm:p-4">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-5xl h-[92vh] sm:h-[90vh] flex flex-col overflow-hidden relative">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-slate-200 bg-[#FAFBF9]">
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-slate-900 truncate">{title}</h3>
            <p className="text-xs text-slate-500 font-mono truncate">{filename}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {preparedUrls ? (
              <a
                href={preparedUrls.downloadUrl}
                download={preparedUrls.filename}
                rel="noopener noreferrer"
                onClick={() => setShareNote(`Downloading ${preparedUrls.filename}...`)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#1B4332] text-white rounded-lg hover:bg-[#143326] transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Download PDF
              </a>
            ) : (
              <button
                type="button"
                onClick={() => void handleDownload()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#1B4332] text-white rounded-lg hover:bg-[#143326] transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Download PDF
              </button>
            )}
            {preparedUrls ? (
              <a
                href={preparedUrls.viewUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Open PDF
              </a>
            ) : (
              <button
                type="button"
                onClick={() => void handleOpenInline()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Open PDF
              </button>
            )}
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              Print
            </button>
            <button
              type="button"
              onClick={() => void handleWhatsApp()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#16A34A] text-white rounded-lg hover:bg-[#15803D] transition-colors whitespace-nowrap"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              Share WhatsApp
            </button>
            <button
              type="button"
              onClick={() => setGmailModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              <Mail className="w-3.5 h-3.5" />
              Send via Gmail
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close preview"
              className="p-1.5 text-slate-500 hover:text-slate-800 rounded-lg hover:bg-slate-100"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {shareNote && (
          <div className="px-5 py-2 bg-[#F2F7F5] border-b border-slate-200 text-xs text-[#1B4332]">
            {shareNote}
          </div>
        )}

        <div className="flex-1 bg-slate-100 overflow-y-auto p-3 sm:p-6">
          {rendering ? (
            <div className="w-full h-full flex items-center justify-center text-sm text-slate-500">
              Rendering A4 PDF pages...
            </div>
          ) : renderError ? (
            <div className="max-w-md mx-auto mt-12 bg-white border border-slate-200 rounded-xl p-6 text-center space-y-3">
              <p className="text-sm font-medium text-slate-900">Inline preview unavailable</p>
              <p className="text-xs text-slate-600">{renderError}</p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                {preparedUrls ? (
                  <a
                    href={preparedUrls.viewUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#1B4332] text-white rounded-lg"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Open PDF
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleOpenInline()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#1B4332] text-white rounded-lg"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Open PDF
                  </button>
                )}
                {preparedUrls ? (
                  <a
                    href={preparedUrls.downloadUrl}
                    download={preparedUrls.filename}
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium border border-slate-300 text-slate-700 rounded-lg"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download PDF
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleDownload()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium border border-slate-300 text-slate-700 rounded-lg"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download PDF
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-5">
              {pageImages.map((src, idx) => (
                <div
                  key={idx}
                  className="w-full max-w-[820px] bg-white rounded-lg border border-slate-200 shadow-sm overflow-hidden"
                >
                  <img
                    src={src}
                    alt={`${title} - Page ${idx + 1}`}
                    referrerPolicy="no-referrer"
                    className="w-full h-auto block"
                  />
                </div>
              ))}
            </div>
          )}
        </div>

        {gmailModalOpen && (
          <div className="absolute inset-0 z-10 bg-slate-900/50 flex items-center justify-center p-4">
            <form
              onSubmit={handleConfirmSendGmail}
              className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6 space-y-4 text-xs"
            >
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-semibold text-slate-900">
                  Send PDF via Email?
                </h4>
                <button type="button" onClick={() => setGmailModalOpen(false)}>
                  <X className="w-4 h-4 text-slate-500" />
                </button>
              </div>
              <p className="text-slate-600 leading-relaxed">
                This will send <strong>{filename}</strong> directly from{' '}
                <strong>tadobaonestepsolution@gmail.com</strong> via Gmail SMTP.
              </p>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Recipient Email *</label>
                <input
                  required
                  type="email"
                  value={recipientEmail}
                  onChange={(e) => setRecipientEmail(e.target.value)}
                  placeholder="guest@example.com"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Subject</label>
                <input
                  type="text"
                  value={subjectText}
                  onChange={(e) => setSubjectText(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <button
                  type="button"
                  onClick={handleFallbackDraft}
                  className="text-slate-600 hover:underline"
                >
                  Download &amp; Open Draft
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setGmailModalOpen(false)}
                    className="px-3 py-2 border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={sendingGmail}
                    className="px-4 py-2 bg-[#1B4332] text-white font-medium rounded-lg hover:bg-[#143326]"
                  >
                    {sendingGmail ? 'Sending...' : 'Confirm & Send'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
