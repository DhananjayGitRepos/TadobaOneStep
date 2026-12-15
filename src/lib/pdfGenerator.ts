import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { CompanySettings, Invoice, Payment, Quotation } from '../types/domain.ts';
import { authFetch } from './firebase.ts';
import { buildWhatsAppUrl, formatReadableDate } from './formatters.ts';

function formatPdfMoney(amount: number | undefined | null): string {
  const num = Number.isFinite(Number(amount)) ? Number(amount) : 0;
  return `INR ${new Intl.NumberFormat('en-IN', {
    maximumFractionDigits: 0,
  }).format(Math.round(num))}`;
}

function addPageNumbers(doc: jsPDF, agencyName: string) {
  const pageCount = doc.getNumberOfPages();
  const pageHeight = doc.internal.pageSize.getHeight();
  const pageWidth = doc.internal.pageSize.getWidth();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(`${agencyName} · Tadoba Andhari Tiger Reserve`, 14, pageHeight - 9);
    doc.text(`Page ${i} of ${pageCount}`, pageWidth - 14, pageHeight - 9, { align: 'right' });
  }
}

function drawAgencyHeader(
  doc: jsPDF,
  company: CompanySettings,
  docLabel: string,
  docNumber: string,
  docDate: string,
  validOrDueLabel?: string,
  validOrDueValue?: string,
): number {
  const pageWidth = doc.internal.pageSize.getWidth();

  // Forest green top band
  doc.setFillColor(27, 67, 50);
  doc.rect(0, 0, pageWidth, 34, 'F');

  // Optional uploaded logo on left
  let textLeftX = 14;
  if (company.logoDataUrl && company.logoDataUrl.startsWith('data:image/')) {
    try {
      const fmt = company.logoDataUrl.includes('image/png') ? 'PNG' : 'JPEG';
      doc.setFillColor(255, 255, 255);
      doc.roundedRect(14, 5, 24, 24, 2, 2, 'F');
      doc.addImage(company.logoDataUrl, fmt, 15.5, 6.5, 21, 21);
      textLeftX = 43;
    } catch {
      textLeftX = 14;
    }
  }

  doc.setTextColor(216, 180, 138);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text('WILDLIFE SAFARI & TOUR PACKAGES', textLeftX, 11);

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(16);
  doc.text((company.agencyName || 'TADOBA ONE STEP SOLUTION').toUpperCase(), textLeftX, 19);

  const contactBits = [
    company.contactNumber ? `Ph: ${company.contactNumber}` : '',
    company.whatsappNumber ? `WA: ${company.whatsappNumber}` : '',
    company.emailAddress || '',
  ].filter(Boolean);
  if (contactBits.length > 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(226, 232, 240);
    doc.text(contactBits.join('  |  '), textLeftX, 26);
  }

  // Right document badge
  doc.setTextColor(216, 180, 138);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(docLabel, pageWidth - 14, 14, { align: 'right' });

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(10);
  doc.text(docNumber, pageWidth - 14, 21, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(226, 232, 240);
  const dateLine = validOrDueValue
    ? `Date: ${formatReadableDate(docDate)}  |  ${validOrDueLabel}: ${formatReadableDate(validOrDueValue)}`
    : `Date: ${formatReadableDate(docDate)}`;
  doc.text(dateLine, pageWidth - 14, 28, { align: 'right' });

  // Sub-header office / GST line
  let y = 40;
  const subLines: string[] = [];
  if (company.officeAddress) subLines.push(company.officeAddress);
  const taxIds = [
    company.gstNumber ? `GSTIN: ${company.gstNumber}` : '',
    company.panNumber ? `PAN: ${company.panNumber}` : '',
    company.website ? `Web: ${company.website}` : '',
  ].filter(Boolean);
  if (taxIds.length > 0) subLines.push(taxIds.join('   |   '));

  if (subLines.length > 0) {
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    subLines.forEach((line) => {
      doc.text(line, 14, y);
      y += 4.5;
    });
    doc.setDrawColor(226, 232, 240);
    doc.line(14, y, pageWidth - 14, y);
    y += 6;
  }

  return y;
}

function drawCustomerAndTourBox(
  doc: jsPDF,
  startY: number,
  customer: Quotation['customerSnapshot'],
  tour: Quotation['tourDetails'],
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const colW = (pageWidth - 34) / 2;

  doc.setFillColor(248, 250, 249);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(14, startY, colW, 34, 2, 2, 'FD');
  doc.roundedRect(14 + colW + 6, startY, colW, 34, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(27, 67, 50);
  doc.text('GUEST / CUSTOMER DETAILS', 18, startY + 6);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text(customer.name || 'Guest', 18, startY + 12);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);
  const cLines = [
    `Mobile: ${customer.mobile || '—'}${customer.whatsapp ? `  |  WA: ${customer.whatsapp}` : ''}`,
    customer.email ? `Email: ${customer.email}` : '',
    [customer.address, customer.city, customer.state].filter(Boolean).join(', '),
    customer.gstNumber ? `GSTIN: ${customer.gstNumber}` : '',
  ].filter(Boolean);
  cLines.slice(0, 3).forEach((l, idx) => {
    doc.text(l.slice(0, 56), 18, startY + 17.5 + idx * 4.8);
  });

  const rightX = 14 + colW + 10;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(27, 67, 50);
  doc.text('TOUR SUMMARY', rightX, startY + 6);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text(
    `Tour Dates: ${formatReadableDate(tour.startDate)} to ${formatReadableDate(tour.endDate)}`,
    rightX,
    startY + 12.5,
  );
  doc.text(`Duration: ${tour.days} Day(s) / ${tour.nights} Night(s)`, rightX, startY + 18);
  doc.text(
    `Guests: ${tour.adults} Adult(s), ${tour.children} Child(ren) (Total ${tour.totalPersons})`,
    rightX,
    startY + 23.5,
  );
  if (tour.specialRequirements) {
    doc.setTextColor(71, 85, 105);
    doc.text(`Notes: ${tour.specialRequirements.slice(0, 48)}`, rightX, startY + 29);
  }

  return startY + 40;
}

function drawFooterTermsAndSignature(
  doc: jsPDF,
  startY: number,
  company: CompanySettings,
  notes?: string,
) {
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  let y = startY;

  if (y > pageHeight - 72) {
    doc.addPage();
    y = 18;
  }

  // Bank & Payment Instructions
  if (company.bankAccountDetails || company.upiId || company.paymentInstructions) {
    doc.setFillColor(250, 248, 245);
    doc.setDrawColor(229, 224, 216);
    doc.roundedRect(14, y, pageWidth - 28, 28, 2, 2, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(124, 88, 54);
    doc.text('PAYMENT & BANKING DETAILS', 18, y + 6);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(51, 65, 85);
    let lineY = y + 11.5;
    if (company.bankAccountDetails) {
      const bankLines = doc.splitTextToSize(company.bankAccountDetails, pageWidth - 95);
      doc.text(bankLines.slice(0, 2), 18, lineY);
      lineY += Math.min(bankLines.length, 2) * 4.2;
    }
    if (company.upiId) {
      doc.text(`UPI ID: ${company.upiId}`, 18, lineY);
    }
    if (company.paymentInstructions) {
      const piLines = doc.splitTextToSize(company.paymentInstructions, 72);
      doc.text(piLines.slice(0, 3), pageWidth - 88, y + 11.5);
    }
    y += 34;
  }

  if (notes) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(27, 67, 50);
    doc.text('BOOKING NOTES', 14, y);
    y += 4.5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(51, 65, 85);
    const nLines = doc.splitTextToSize(notes, pageWidth - 28);
    doc.text(nLines.slice(0, 4), 14, y);
    y += Math.min(nLines.length, 4) * 4 + 4;
  }

  if (company.termsAndConditions) {
    if (y > pageHeight - 44) {
      doc.addPage();
      y = 18;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(27, 67, 50);
    doc.text('TERMS & CONDITIONS', 14, y);
    y += 4.5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(71, 85, 105);
    const tLines = doc.splitTextToSize(company.termsAndConditions, pageWidth - 28);
    doc.text(tLines.slice(0, 8), 14, y);
    y += Math.min(tLines.length, 8) * 3.8 + 8;
  }

  if (y > pageHeight - 26) {
    doc.addPage();
    y = 24;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`For ${company.agencyName || 'Tadoba One Step Solution'}`, pageWidth - 14, y + 4, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text(company.authorizedSignatory || 'Authorized Signatory', pageWidth - 14, y + 12, { align: 'right' });
}

function buildDocumentPdf(
  docType: 'QUOTATION' | 'INVOICE',
  record: Quotation | Invoice,
  company: CompanySettings,
): jsPDF {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();

  const isQuote = docType === 'QUOTATION';
  const docNum = isQuote ? (record as Quotation).quotationNumber : (record as Invoice).invoiceNumber;
  const docDate = isQuote ? (record as Quotation).quotationDate : (record as Invoice).invoiceDate;
  const secondDateLabel = isQuote ? 'Valid Until' : 'Due Date';
  const secondDateValue = isQuote ? (record as Quotation).validUntil : (record as Invoice).dueDate;

  let y = drawAgencyHeader(doc, company, docType, docNum, docDate, secondDateLabel, secondDateValue);
  y = drawCustomerAndTourBox(doc, y, record.customerSnapshot, record.tourDetails);

  // Safari Schedule
  if (record.safariItems.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(27, 67, 50);
    doc.text('JUNGLE SAFARI / GYPSY ITINERARY', 14, y);
    autoTable(doc, {
      startY: y + 2.5,
      margin: { left: 14, right: 14 },
      headStyles: { fillColor: [27, 67, 50], textColor: 255, fontSize: 8.2 },
      bodyStyles: { fontSize: 8.2, textColor: [30, 41, 59] },
      head: [['Safari Date', 'Zone', 'Shift', 'Gypsies', 'Guests', 'Amount']],
      body: record.safariItems.map((s) => [
        formatReadableDate(s.safariDate),
        s.zoneName,
        s.shift,
        String(s.gypsyCount),
        String(s.personsCount),
        formatPdfMoney(s.totalAmount),
      ]),
      columnStyles: {
        3: { halign: 'right' },
        4: { halign: 'right' },
        5: { halign: 'right', fontStyle: 'bold' },
      },
    });
    y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || y) + 7;
  }

  // Resort Schedule
  if (record.accommodationItems.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(27, 67, 50);
    doc.text('RESORT & ACCOMMODATION DETAILS', 14, y);
    autoTable(doc, {
      startY: y + 2.5,
      margin: { left: 14, right: 14 },
      headStyles: { fillColor: [27, 67, 50], textColor: 255, fontSize: 8.2 },
      bodyStyles: { fontSize: 8.2, textColor: [30, 41, 59] },
      head: [['Resort Name', 'Room / Villa', 'Check-In', 'Check-Out', 'Nights', 'Units', 'Meal', 'Amount']],
      body: record.accommodationItems.map((a) => {
        const units =
          (a.roomsCount || 0) > 0 && (a.villasCount || 0) > 0
            ? `${a.roomsCount}R + ${a.villasCount}V`
            : (a.villasCount || 0) > 0
              ? `${a.villasCount} Villa`
              : `${a.roomsCount} Room`;
        return [
          a.resortName,
          a.roomCategory,
          formatReadableDate(a.checkInDate),
          formatReadableDate(a.checkOutDate),
          String(a.nights),
          units,
          a.mealPlan,
          formatPdfMoney(a.totalAmount),
        ];
      }),
      columnStyles: {
        4: { halign: 'right' },
        7: { halign: 'right', fontStyle: 'bold' },
      },
    });
    y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || y) + 7;
  }

  // Cost Breakdown Summary Table (Customer-facing ONLY, NO internal cost or margin)
  const p = record.pricingSummary;
  const breakdownRows: string[][] = [];
  if (p.safariTotal > 0) {
    const totalGypsies = record.safariItems.reduce((acc, s) => acc + (s.gypsyCount || 1), 0);
    breakdownRows.push([
      'Jungle Safari (Gypsy, Permit & Guide Charges)',
      `${totalGypsies} Safari(s)`,
      formatPdfMoney(p.safariTotal / Math.max(totalGypsies, 1)),
      formatPdfMoney(p.safariTotal),
    ]);
  }
  if (p.accommodationTotal > 0) {
    const totalNights = record.accommodationItems.reduce((acc, a) => acc + (a.nights || 1), 0);
    breakdownRows.push([
      'Resort / Room / Villa Accommodation',
      `${totalNights} Night(s)`,
      formatPdfMoney(p.accommodationTotal / Math.max(totalNights, 1)),
      formatPdfMoney(p.accommodationTotal),
    ]);
  }
  if (p.extraPersonTotal > 0) {
    breakdownRows.push([
      'Extra Person, Extra Bed & Additional Meals',
      '1 Package',
      formatPdfMoney(p.extraPersonTotal),
      formatPdfMoney(p.extraPersonTotal),
    ]);
  }
  record.additionalServices.forEach((srv) => {
    breakdownRows.push([
      `${srv.serviceName}${srv.description ? ` — ${srv.description}` : ''}`,
      String(srv.quantity),
      formatPdfMoney(srv.rate),
      formatPdfMoney(srv.totalAmount),
    ]);
  });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(27, 67, 50);
  doc.text('COST BREAKDOWN', 14, y);
  autoTable(doc, {
    startY: y + 2.5,
    margin: { left: 14, right: 14 },
    headStyles: { fillColor: [124, 88, 54], textColor: 255, fontSize: 8.2 },
    bodyStyles: { fontSize: 8.3, textColor: [30, 41, 59] },
    head: [['Description', 'Quantity', 'Rate', 'Amount']],
    body: breakdownRows.length > 0 ? breakdownRows : [['Custom Safari Package', '1', formatPdfMoney(p.grandTotal), formatPdfMoney(p.grandTotal)]],
    columnStyles: {
      1: { halign: 'right' },
      2: { halign: 'right' },
      3: { halign: 'right', fontStyle: 'bold' },
    },
  });
  y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || y) + 6;

  // Totals block right-aligned
  const totalsRows: [string, string][] = [['Subtotal', formatPdfMoney(p.subtotal)]];
  if (p.discountAmount > 0) {
    totalsRows.push([
      `Discount (${p.discountType === 'percent' ? `${p.discountValue}%` : 'Fixed'})`,
      `- ${formatPdfMoney(p.discountAmount)}`,
    ]);
  }
  if (p.taxEnabled && p.taxAmount > 0) {
    totalsRows.push([`${p.taxLabel || 'Tax'} (${p.taxRate}%)`, formatPdfMoney(p.taxAmount)]);
  }
  totalsRows.push(['Grand Total', formatPdfMoney(p.grandTotal)]);

  if (isQuote) {
    totalsRows.push(['Advance Amount', formatPdfMoney(p.advancePayment)]);
    totalsRows.push(['Balance Payable', formatPdfMoney(p.balanceAmount)]);
  } else {
    const inv = record as Invoice;
    totalsRows.push(['Amount Paid', formatPdfMoney(inv.totalPaid)]);
    totalsRows.push(['Outstanding Balance', formatPdfMoney(inv.outstandingBalance)]);
    totalsRows.push(['Payment Status', inv.paymentStatus]);
  }

  autoTable(doc, {
    startY: y,
    margin: { left: pageWidth - 96, right: 14 },
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 2.5 },
    body: totalsRows,
    columnStyles: {
      0: { fontStyle: 'bold', textColor: [51, 65, 85] },
      1: { halign: 'right', fontStyle: 'bold', textColor: [15, 23, 42] },
    },
  });
  y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || y) + 8;

  const extraNotes = isQuote ? record.tourDetails.remarks : (record as Invoice).notes || record.tourDetails.remarks;
  drawFooterTermsAndSignature(doc, y, company, extraNotes);
  addPageNumbers(doc, company.agencyName || 'Tadoba One Step Solution');
  return doc;
}

export function generateQuotationPdf(quotation: Quotation, company: CompanySettings): jsPDF {
  return buildDocumentPdf('QUOTATION', quotation, company);
}

export function generateInvoicePdf(invoice: Invoice, company: CompanySettings): jsPDF {
  return buildDocumentPdf('INVOICE', invoice, company);
}

export function generatePaymentReceiptPdf(
  payment: Payment,
  invoice: Invoice | undefined,
  company: CompanySettings,
): jsPDF {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  let y = drawAgencyHeader(
    doc,
    company,
    payment.isRefund ? 'REFUND RECEIPT' : 'PAYMENT RECEIPT',
    payment.receiptNumber,
    payment.paymentDate,
  );

  doc.setFillColor(248, 250, 249);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(14, y, pageWidth - 28, 34, 2, 2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(27, 67, 50);
  doc.text('RECEIPT DETAILS', 18, y + 7);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text(`Received From: ${payment.customerName}`, 18, y + 14);
  doc.text(`Against Invoice: ${payment.invoiceNumber}`, 18, y + 20);
  doc.text(`Payment Mode: ${payment.mode}${payment.transactionRef ? ` (Ref: ${payment.transactionRef})` : ''}`, 18, y + 26);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(27, 67, 50);
  doc.text(formatPdfMoney(payment.amount), pageWidth - 18, y + 18, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(payment.isRefund ? 'Refund Processed' : 'Amount Received', pageWidth - 18, y + 24, { align: 'right' });

  y += 42;
  if (invoice) {
    autoTable(doc, {
      startY: y,
      margin: { left: 14, right: 14 },
      headStyles: { fillColor: [27, 67, 50], textColor: 255, fontSize: 8.5 },
      bodyStyles: { fontSize: 8.5 },
      head: [['Invoice Total', 'Total Paid to Date', 'Outstanding Balance', 'Status']],
      body: [[
        formatPdfMoney(invoice.pricingSummary.grandTotal),
        formatPdfMoney(invoice.totalPaid),
        formatPdfMoney(invoice.outstandingBalance),
        invoice.paymentStatus,
      ]],
    });
    y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || y) + 10;
  }

  drawFooterTermsAndSignature(doc, y, company, payment.remarks);
  addPageNumbers(doc, company.agencyName || 'Tadoba One Step Solution');
  return doc;
}

export function generateTableReportPdf(
  title: string,
  subtitle: string,
  headers: string[],
  rows: string[][],
  company: CompanySettings,
): jsPDF {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  let y = drawAgencyHeader(doc, company, 'AGENCY REPORT', title.toUpperCase(), new Date().toISOString().slice(0, 10));
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(subtitle, 14, y);
  y += 4;

  autoTable(doc, {
    startY: y,
    margin: { left: 14, right: 14 },
    headStyles: { fillColor: [27, 67, 50], textColor: 255, fontSize: 8 },
    bodyStyles: { fontSize: 7.8, textColor: [30, 41, 59] },
    head: [headers],
    body: rows,
  });

  addPageNumbers(doc, company.agencyName || 'Tadoba One Step Solution');
  return doc;
}

export interface PreparedPdfUrls {
  downloadUrl: string;
  viewUrl: string;
  filename: string;
}

export async function prepareServerPdfUrl(
  pdfDoc: jsPDF,
  filename: string,
): Promise<PreparedPdfUrls | null> {
  try {
    const base64Pdf = pdfDoc.output('datauristring');
    const resp = await authFetch('/api/pdf/prepare', {
      method: 'POST',
      body: JSON.stringify({ filename, base64Pdf }),
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as Partial<PreparedPdfUrls>;
    if (!data.downloadUrl || !data.viewUrl) return null;
    return {
      downloadUrl: data.downloadUrl,
      viewUrl: data.viewUrl,
      filename: data.filename || filename,
    };
  } catch {
    return null;
  }
}

function triggerAnchorDownload(url: string, filename: string, openInline = false) {
  const anchor = document.createElement('a');
  anchor.href = url;
  if (openInline) {
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
  } else {
    anchor.download = filename;
    anchor.rel = 'noopener noreferrer';
  }
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
}

export async function downloadPdfReliably(
  pdfDoc: jsPDF,
  filename: string,
  prePrepared?: PreparedPdfUrls | null,
): Promise<void> {
  const prepared = prePrepared || (await prepareServerPdfUrl(pdfDoc, filename));
  if (prepared?.downloadUrl) {
    triggerAnchorDownload(prepared.downloadUrl, prepared.filename, false);
    return;
  }
  pdfDoc.save(filename);
}

export async function shareDocumentViaWhatsApp(
  pdfDoc: jsPDF,
  filename: string,
  whatsappNumber: string,
  message: string,
  prePrepared?: PreparedPdfUrls | null,
): Promise<'shared_file' | 'downloaded_and_opened'> {
  const blob = pdfDoc.output('blob');
  const file = new File([blob], filename, { type: 'application/pdf' });

  const nav = navigator as Navigator & {
    canShare?: (data: ShareData) => boolean;
  };
  if (nav.share && nav.canShare && nav.canShare({ files: [file] })) {
    try {
      await nav.share({
        title: filename,
        text: message,
        files: [file],
      });
      return 'shared_file';
    } catch {
      // Fall back to download + WhatsApp web link if user cancels or platform blocks file share
    }
  }

  await downloadPdfReliably(pdfDoc, filename, prePrepared);
  const url = buildWhatsAppUrl(whatsappNumber, message);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  return 'downloaded_and_opened';
}
