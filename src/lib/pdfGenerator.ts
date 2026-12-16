import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { CompanySettings, Invoice, Payment, Quotation } from '../types/domain.ts';
import { authFetch } from './apiClient.ts';
import { buildWhatsAppUrl, formatReadableDate } from './formatters.ts';

// Luxury Outdoor Adventure + Corporate Accounting palette: Deep Forest Green, Clean Off-White, Pale Sage & Muted Gold
const PALETTE = {
  forest: [17, 48, 34] as [number, number, number],        // #113022 Deep forest / emerald green
  forestSoft: [27, 68, 49] as [number, number, number],    // #1B4431 Rich pine green
  ivory: [250, 250, 249] as [number, number, number],      // #FAFAF9 Clean neutral off-white page background
  ivoryCard: [246, 247, 245] as [number, number, number],  // #F6F7F5 Subtle off-white card surface
  sageLight: [241, 246, 242] as [number, number, number],  // #F1F6F2 Very subtle pale sage alternating rows
  sageBorder: [212, 222, 213] as [number, number, number], // #D4DED5 Clean sage-neutral border
  charcoal: [34, 44, 38] as [number, number, number],      // #222C26 Deep charcoal-green body text
  olive: [86, 102, 82] as [number, number, number],        // #566652 Muted olive secondary text
  muted: [110, 124, 107] as [number, number, number],      // #6E7C6B Muted sage-slate metadata
  gold: [184, 146, 74] as [number, number, number],        // #B8924A Refined muted antique gold
  goldLight: [219, 189, 126] as [number, number, number],  // #DBBD7E Warm gold for dark backgrounds
  goldTint: [247, 245, 240] as [number, number, number],   // #F7F5F0 Soft off-white gold highlight
};

const MARGIN = 14;

function drawSubtleBotanicalCorners(doc: jsPDF, pageWidth: number, pageHeight: number, isContinuationPage = false) {
  // Subtle geometric corner guides + minimalist gold nodes on warm ivory page
  doc.setDrawColor(...PALETTE.sageBorder);
  doc.setLineWidth(0.25);
  const bY = pageHeight - 16;
  const inset = 6;
  // Bottom-left geometric L-mark
  doc.line(inset, bY - 6, inset, bY);
  doc.line(inset, bY, inset + 6, bY);
  // Bottom-right geometric L-mark
  doc.line(pageWidth - inset, bY - 6, pageWidth - inset, bY);
  doc.line(pageWidth - inset - 6, bY, pageWidth - inset, bY);

  // Delicate muted gold accents at corner tips
  doc.setFillColor(...PALETTE.gold);
  doc.circle(inset + 7.5, bY, 0.45, 'F');
  doc.circle(pageWidth - inset - 7.5, bY, 0.45, 'F');

  if (isContinuationPage) {
    // Sleek dark forest green & gold top trim on continuation pages
    doc.setFillColor(...PALETTE.forest);
    doc.rect(0, 0, pageWidth, 4.2, 'F');
    doc.setFillColor(...PALETTE.gold);
    doc.rect(0, 4.2, pageWidth, 0.65, 'F');

    const tY = 8.5;
    doc.setDrawColor(...PALETTE.sageBorder);
    doc.line(inset, tY, inset + 6, tY);
    doc.line(inset, tY, inset, tY + 6);
    doc.line(pageWidth - inset - 6, tY, pageWidth - inset, tY);
    doc.line(pageWidth - inset, tY, pageWidth - inset, tY + 6);
    doc.setFillColor(...PALETTE.gold);
    doc.circle(inset + 7.5, tY, 0.45, 'F');
    doc.circle(pageWidth - inset - 7.5, tY, 0.45, 'F');
  }
}

function createThemedPdf(orientation: 'portrait' | 'landscape'): jsPDF {
  const doc = new jsPDF({ orientation, unit: 'mm', format: 'a4', compress: true });
  const paintPageTheme = (isContinuationPage: boolean) => {
    const pw = doc.internal.pageSize.getWidth();
    const ph = doc.internal.pageSize.getHeight();
    doc.setFillColor(...PALETTE.ivory);
    doc.rect(0, 0, pw, ph, 'F');
    drawSubtleBotanicalCorners(doc, pw, ph, isContinuationPage);
  };
  paintPageTheme(false);
  const origAddPage = doc.addPage.bind(doc);
  doc.addPage = ((...args: Parameters<jsPDF['addPage']>) => {
    const res = origAddPage(...args);
    paintPageTheme(true);
    return res;
  }) as jsPDF['addPage'];
  return doc;
}

function formatPdfMoney(amount: number | undefined | null): string {
  const num = Number.isFinite(Number(amount)) ? Number(amount) : 0;
  return `INR ${new Intl.NumberFormat('en-IN', {
    maximumFractionDigits: 0,
  }).format(Math.round(num))}`;
}

function numberToIndianWords(amount: number | undefined | null): string {
  const raw = Math.round(Number.isFinite(Number(amount)) ? Number(amount) : 0);
  if (raw <= 0) return 'Indian Rupees Zero Only';

  const ones = [
    '',
    'One',
    'Two',
    'Three',
    'Four',
    'Five',
    'Six',
    'Seven',
    'Eight',
    'Nine',
    'Ten',
    'Eleven',
    'Twelve',
    'Thirteen',
    'Fourteen',
    'Fifteen',
    'Sixteen',
    'Seventeen',
    'Eighteen',
    'Nineteen',
  ];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  const twoDigits = (n: number): string => {
    if (n === 0) return '';
    if (n < 20) return ones[n];
    return `${tens[Math.floor(n / 10)]}${n % 10 ? ` ${ones[n % 10]}` : ''}`;
  };

  const threeDigits = (n: number): string => {
    const h = Math.floor(n / 100);
    const rem = n % 100;
    const parts: string[] = [];
    if (h > 0) parts.push(`${ones[h]} Hundred`);
    if (rem > 0) parts.push(twoDigits(rem));
    return parts.join(' ');
  };

  let n = raw;
  const crore = Math.floor(n / 10000000);
  n %= 10000000;
  const lakh = Math.floor(n / 100000);
  n %= 100000;
  const thousand = Math.floor(n / 1000);
  n %= 1000;

  const chunks: string[] = [];
  if (crore > 0) chunks.push(`${threeDigits(crore)} Crore`);
  if (lakh > 0) chunks.push(`${twoDigits(lakh)} Lakh`);
  if (thousand > 0) chunks.push(`${twoDigits(thousand)} Thousand`);
  if (n > 0) chunks.push(threeDigits(n));

  return `Indian Rupees ${chunks.join(' ').trim()} Only`;
}

function addPageNumbers(doc: jsPDF, company: CompanySettings) {
  const pageCount = doc.getNumberOfPages();
  const pageHeight = doc.internal.pageSize.getHeight();
  const pageWidth = doc.internal.pageSize.getWidth();
  const footerH = 11.5;
  const agencyName = company.agencyName || 'Tadoba One Step Solution';
  const footerLeft = [
    agencyName,
    company.contactNumber ? `Ph: ${company.contactNumber}` : '',
    company.emailAddress || '',
  ]
    .filter(Boolean)
    .join('  ·  ');

  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    // Dark forest green footer band with refined muted gold top border
    doc.setFillColor(...PALETTE.forest);
    doc.rect(0, pageHeight - footerH, pageWidth, footerH, 'F');
    doc.setFillColor(...PALETTE.gold);
    doc.rect(0, pageHeight - footerH, pageWidth, 0.7, 'F');

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(230, 238, 230);
    doc.text(footerLeft.slice(0, 95), MARGIN, pageHeight - 4.4);

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...PALETTE.goldLight);
    doc.text(`Page ${i} of ${pageCount}`, pageWidth - MARGIN, pageHeight - 4.4, { align: 'right' });
  }
}

const DEFAULT_LOGO_PATH = '/assets/aistudio/WhatsApp_Image_2026-12-16_at_8.59.05_PM_9dfb5eaa.jpeg';
const INSTA_QR_PATH = '/assets/aistudio/WhatsApp_Image_2026-12-16_at_9.30.53_PM_0c2793d0.jpeg';
const GOOGLE_REVIEW_QR_PATH = '/assets/aistudio/WhatsApp_Image_2026-12-16_at_9.54.51_PM_84055344.jpeg';
const HEADER_BANNER_PATH = '/assets/aistudio/tiger-spotting-safari-23136143_dcab82f0.webp';
const RECEIPT_HEADER_IMG_PATH = '/assets/aistudio/images_8f91d0d4.jfif';
const COMPANY_SEAL_PATH = '/assets/aistudio/Monochrome_Tadoba_Travel_Agency_Seal_e3b480b2.png';

let cachedDefaultLogoDataUrl = '';
let cachedInstaQrImg: { dataUrl: string; aspect: number } | null = null;
let cachedGoogleReviewQrImg: { dataUrl: string; aspect: number } | null = null;
let cachedHeaderBannerDataUrl = '';
let cachedReceiptHeaderImg: { dataUrl: string; aspect: number } | null = null;
let cachedCompanySealImg: { dataUrl: string; aspect: number } | null = null;
let assetsReadyFlag = false;
let assetsPreloadPromise: Promise<void> | null = null;

function loadImageAsDataUrl(
  src: string,
  options: { squareSize?: number; circularPng?: boolean; maxWidth?: number; quality?: number },
): Promise<{ dataUrl: string; aspect: number } | null> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      resolve(null);
      return;
    }
    try {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          const natW = img.naturalWidth || img.width || 300;
          const natH = img.naturalHeight || img.height || 300;
          const canvas = document.createElement('canvas');
          if (options.squareSize) {
            canvas.width = options.squareSize;
            canvas.height = options.squareSize;
          } else {
            const maxW = options.maxWidth || 560;
            const scale = Math.min(1, maxW / natW);
            canvas.width = Math.max(1, Math.round(natW * scale));
            canvas.height = Math.max(1, Math.round(natH * scale));
          }
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(null);
            return;
          }
          if (options.circularPng) {
            const cx = canvas.width / 2;
            const cy = canvas.height / 2;
            const radius = Math.min(cx, cy) * 0.98;
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            ctx.save();
            ctx.beginPath();
            ctx.arc(cx, cy, radius, 0, Math.PI * 2);
            ctx.closePath();
            ctx.clip();
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            ctx.restore();
            resolve({
              dataUrl: canvas.toDataURL('image/png'),
              aspect: 1,
            });
          } else {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            resolve({
              dataUrl: canvas.toDataURL('image/jpeg', options.quality ?? 0.92),
              aspect: canvas.width / canvas.height,
            });
          }
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = src;
    } catch {
      resolve(null);
    }
  });
}

function loadSealPngWithoutCheckerboard(
  src: string,
  targetSize = 560,
): Promise<{ dataUrl: string; aspect: number } | null> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      resolve(null);
      return;
    }
    try {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          const natW = img.naturalWidth || img.width || targetSize;
          const natH = img.naturalHeight || img.height || targetSize;
          const scale = Math.min(1, targetSize / Math.max(natW, natH));
          const w = Math.max(1, Math.round(natW * scale));
          const h = Math.max(1, Math.round(natH * scale));

          const workCanvas = document.createElement('canvas');
          workCanvas.width = w;
          workCanvas.height = h;
          const wCtx = workCanvas.getContext('2d');
          if (!wCtx) {
            resolve(null);
            return;
          }
          wCtx.drawImage(img, 0, 0, w, h);
          const imgData = wCtx.getImageData(0, 0, w, h);
          const data = imgData.data;

          let minX = w;
          let minY = h;
          let maxX = -1;
          let maxY = -1;

          // Remove baked white & grey checkerboard squares while preserving dark monochrome seal ink cleanly
          const cutLuma = 180;
          const solidLuma = 80;
          for (let y = 0; y < h; y += 1) {
            for (let x = 0; x < w; x += 1) {
              const i = (y * w + x) * 4;
              const origA = data[i + 3];
              if (origA < 15) {
                data[i + 3] = 0;
                continue;
              }
              const luma = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
              if (luma >= cutLuma) {
                data[i + 3] = 0;
                continue;
              }
              const t = luma <= solidLuma ? 1 : (cutLuma - luma) / (cutLuma - solidLuma);
              const outA = Math.round(t * (origA / 255) * 238);
              if (outA <= 10) {
                data[i + 3] = 0;
                continue;
              }
              // Crisp dark charcoal-forest monochrome stamp ink with zero grey halo
              data[i] = 18;
              data[i + 1] = 28;
              data[i + 2] = 22;
              data[i + 3] = outA;

              if (x < minX) minX = x;
              if (x > maxX) maxX = x;
              if (y < minY) minY = y;
              if (y > maxY) maxY = y;
            }
          }

          if (maxX < minX || maxY < minY) {
            resolve(null);
            return;
          }

          wCtx.putImageData(imgData, 0, 0);

          const cropW = maxX - minX + 1;
          const cropH = maxY - minY + 1;
          const pad = 4;
          const squareDim = Math.max(cropW, cropH) + pad * 2;
          const outCanvas = document.createElement('canvas');
          outCanvas.width = squareDim;
          outCanvas.height = squareDim;
          const outCtx = outCanvas.getContext('2d');
          if (!outCtx) {
            resolve(null);
            return;
          }
          const dx = Math.round((squareDim - cropW) / 2);
          const dy = Math.round((squareDim - cropH) / 2);
          outCtx.drawImage(workCanvas, minX, minY, cropW, cropH, dx, dy, cropW, cropH);

          resolve({
            dataUrl: outCanvas.toDataURL('image/png'),
            aspect: 1,
          });
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = src;
    } catch {
      resolve(null);
    }
  });
}

function loadQrCardWithoutGradientBg(
  src: string,
  maxWidth = 600,
): Promise<{ dataUrl: string; aspect: number } | null> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      resolve(null);
      return;
    }
    try {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          const natW = img.naturalWidth || img.width || maxWidth;
          const natH = img.naturalHeight || img.height || maxWidth;
          const scale = Math.min(1, maxWidth / natW);
          const w = Math.max(1, Math.round(natW * scale));
          const h = Math.max(1, Math.round(natH * scale));

          const workCanvas = document.createElement('canvas');
          workCanvas.width = w;
          workCanvas.height = h;
          const wCtx = workCanvas.getContext('2d');
          if (!wCtx) {
            resolve(null);
            return;
          }
          wCtx.drawImage(img, 0, 0, w, h);
          const imgData = wCtx.getImageData(0, 0, w, h);
          const data = imgData.data;
          const total = w * h;
          const outside = new Uint8Array(total);

          const isBrightWhiteCard = (pixIdx: number) => {
            const o = pixIdx * 4;
            const r = data[o];
            const g = data[o + 1];
            const b = data[o + 2];
            const minC = Math.min(r, g, b);
            const maxC = Math.max(r, g, b);
            return minC >= 228 && maxC - minC <= 24;
          };

          // BFS from image edges inward to strip the orange/pink gradient & outer drop shadow cleanly
          const queue = new Int32Array(total);
          let head = 0;
          let tail = 0;

          const enqueueIfOutside = (x: number, y: number) => {
            const idx = y * w + x;
            if (outside[idx] === 0 && !isBrightWhiteCard(idx)) {
              outside[idx] = 1;
              queue[tail++] = idx;
            }
          };

          for (let x = 0; x < w; x += 1) {
            enqueueIfOutside(x, 0);
            enqueueIfOutside(x, h - 1);
          }
          for (let y = 1; y < h - 1; y += 1) {
            enqueueIfOutside(0, y);
            enqueueIfOutside(w - 1, y);
          }

          while (head < tail) {
            const curr = queue[head++];
            const cx = curr % w;
            const cy = (curr - cx) / w;
            if (cx > 0) enqueueIfOutside(cx - 1, cy);
            if (cx < w - 1) enqueueIfOutside(cx + 1, cy);
            if (cy > 0) enqueueIfOutside(cx, cy - 1);
            if (cy < h - 1) enqueueIfOutside(cx, cy + 1);
          }

          // Trim any remaining 1px warm/tinted fringe right along the card perimeter
          for (let pass = 0; pass < 2; pass += 1) {
            const toRemove: number[] = [];
            for (let y = 1; y < h - 1; y += 1) {
              for (let x = 1; x < w - 1; x += 1) {
                const idx = y * w + x;
                if (outside[idx]) continue;
                const touchesOutside =
                  outside[idx - 1] || outside[idx + 1] || outside[idx - w] || outside[idx + w];
                if (!touchesOutside) continue;
                const o = idx * 4;
                const minC = Math.min(data[o], data[o + 1], data[o + 2]);
                const maxC = Math.max(data[o], data[o + 1], data[o + 2]);
                if (minC < 240 || maxC - minC > 14) {
                  toRemove.push(idx);
                }
              }
            }
            for (let k = 0; k < toRemove.length; k += 1) {
              outside[toRemove[k]] = 1;
            }
          }

          let minX = w;
          let minY = h;
          let maxX = -1;
          let maxY = -1;

          for (let y = 0; y < h; y += 1) {
            for (let x = 0; x < w; x += 1) {
              const idx = y * w + x;
              if (outside[idx]) {
                data[idx * 4 + 3] = 0;
              } else {
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
              }
            }
          }

          if (maxX < minX || maxY < minY) {
            resolve(null);
            return;
          }

          wCtx.putImageData(imgData, 0, 0);

          const cropW = maxX - minX + 1;
          const cropH = maxY - minY + 1;
          const pad = 2;
          const outCanvas = document.createElement('canvas');
          outCanvas.width = cropW + pad * 2;
          outCanvas.height = cropH + pad * 2;
          const outCtx = outCanvas.getContext('2d');
          if (!outCtx) {
            resolve(null);
            return;
          }
          outCtx.drawImage(workCanvas, minX, minY, cropW, cropH, pad, pad, cropW, cropH);

          resolve({
            dataUrl: outCanvas.toDataURL('image/png'),
            aspect: outCanvas.width / outCanvas.height,
          });
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = src;
    } catch {
      resolve(null);
    }
  });
}

function loadHeaderBannerAsDataUrl(src: string): Promise<string> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      resolve('');
      return;
    }
    try {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          const natW = img.naturalWidth || img.width || 800;
          const natH = img.naturalHeight || img.height || 570;
          const canvas = document.createElement('canvas');
          canvas.width = 1260;
          canvas.height = 240;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve('');
            return;
          }

          // Base deep forest green
          ctx.fillStyle = '#113022';
          ctx.fillRect(0, 0, canvas.width, canvas.height);

          // Crop middle-upper band so the tiger & safari Gypsys sit naturally in the open center window
          const sy = Math.round(natH * 0.13);
          const sh = Math.max(1, Math.round(natH * 0.72));
          const drawW = Math.round(canvas.height * (natW / sh));
          const drawX = Math.round(canvas.width * 0.65 - drawW * 0.56);
          ctx.drawImage(img, 0, sy, natW, sh, drawX, 0, drawW, canvas.height);

          // Smooth horizontal forest green gradient scrim so left agency text & right doc details stay ultra-legible
          const grad = ctx.createLinearGradient(0, 0, canvas.width, 0);
          grad.addColorStop(0.0, 'rgba(17, 48, 34, 1)');
          grad.addColorStop(0.42, 'rgba(17, 48, 34, 0.95)');
          grad.addColorStop(0.55, 'rgba(17, 48, 34, 0.36)');
          grad.addColorStop(0.67, 'rgba(17, 48, 34, 0.22)');
          grad.addColorStop(0.77, 'rgba(17, 48, 34, 0.52)');
          grad.addColorStop(0.86, 'rgba(17, 48, 34, 0.95)');
          grad.addColorStop(1.0, 'rgba(17, 48, 34, 1)');
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, canvas.width, canvas.height);

          // Subtle top/bottom vignette polish
          const vGrad = ctx.createLinearGradient(0, 0, 0, canvas.height);
          vGrad.addColorStop(0, 'rgba(17, 48, 34, 0.38)');
          vGrad.addColorStop(0.25, 'rgba(17, 48, 34, 0)');
          vGrad.addColorStop(0.78, 'rgba(17, 48, 34, 0)');
          vGrad.addColorStop(1, 'rgba(17, 48, 34, 0.42)');
          ctx.fillStyle = vGrad;
          ctx.fillRect(0, 0, canvas.width, canvas.height);

          resolve(canvas.toDataURL('image/jpeg', 0.91));
        } catch {
          resolve('');
        }
      };
      img.onerror = () => resolve('');
      img.src = src;
    } catch {
      resolve('');
    }
  });
}

export function arePdfAssetsReady(): boolean {
  return assetsReadyFlag;
}

export function ensurePdfAssetsReady(): Promise<void> {
  if (assetsPreloadPromise) return assetsPreloadPromise;
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    assetsReadyFlag = true;
    return Promise.resolve();
  }
  try {
    void document.fonts?.load('56px "Great Vibes"');
  } catch {
    // Font load hint is best-effort
  }
  assetsPreloadPromise = Promise.all([
    loadImageAsDataUrl(DEFAULT_LOGO_PATH, { squareSize: 360, circularPng: true }).then((res) => {
      if (res?.dataUrl) cachedDefaultLogoDataUrl = res.dataUrl;
    }),
    loadQrCardWithoutGradientBg(INSTA_QR_PATH, 600).then((res) => {
      if (res?.dataUrl) cachedInstaQrImg = res;
    }),
    loadImageAsDataUrl(GOOGLE_REVIEW_QR_PATH, { maxWidth: 480, quality: 0.94 }).then((res) => {
      if (res?.dataUrl) cachedGoogleReviewQrImg = res;
    }),
    loadHeaderBannerAsDataUrl(HEADER_BANNER_PATH).then((dataUrl) => {
      if (dataUrl) cachedHeaderBannerDataUrl = dataUrl;
    }),
    loadImageAsDataUrl(RECEIPT_HEADER_IMG_PATH, { maxWidth: 640, quality: 0.94 }).then((res) => {
      if (res?.dataUrl) cachedReceiptHeaderImg = res;
    }),
    loadSealPngWithoutCheckerboard(COMPANY_SEAL_PATH, 560).then((res) => {
      if (res?.dataUrl) cachedCompanySealImg = res;
    }),
  ]).then(() => {
    assetsReadyFlag = true;
  });
  return assetsPreloadPromise;
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  void ensurePdfAssetsReady();
}

function renderSignaturePngDataUrl(signerName: string): { dataUrl: string; aspect: number } | null {
  if (typeof document === 'undefined' || !signerName.trim()) return null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 480;
    canvas.height = 130;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#113022';
    ctx.font = '68px "Great Vibes", "Brush Script MT", "Segoe Script", "Apple Chancery", cursive';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'right';
    ctx.fillText(signerName.trim(), canvas.width - 14, canvas.height / 2 + 4);
    return {
      dataUrl: canvas.toDataURL('image/png'),
      aspect: canvas.width / canvas.height,
    };
  } catch {
    return null;
  }
}

function renderPaidStampPngDataUrl(label: 'PAID' | 'REFUNDED' = 'PAID'): { dataUrl: string; aspect: number } | null {
  if (typeof document === 'undefined') return null;
  try {
    const w = 360;
    const h = 190;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.rotate((-11 * Math.PI) / 180);

    const inkColor = label === 'PAID' ? 'rgba(20, 66, 44, 0.88)' : 'rgba(130, 52, 38, 0.88)';
    ctx.strokeStyle = inkColor;
    ctx.fillStyle = inkColor;

    // Outer double rectangular rubber stamp border
    const bw = 272;
    const bh = 104;
    const drawRoundedRect = (x: number, y: number, rw: number, rh: number, r: number, lw: number) => {
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.lineTo(x + rw - r, y);
      ctx.quadraticCurveTo(x + rw, y, x + rw, y + r);
      ctx.lineTo(x + rw, y + rh - r);
      ctx.quadraticCurveTo(x + rw, y + rh, x + rw - r, y + rh);
      ctx.lineTo(x + r, y + rh);
      ctx.quadraticCurveTo(x, y + rh, x, y + rh - r);
      ctx.lineTo(x, y + r);
      ctx.quadraticCurveTo(x, y, x + r, y);
      ctx.closePath();
      ctx.stroke();
    };

    drawRoundedRect(-bw / 2, -bh / 2, bw, bh, 12, 5.2);
    drawRoundedRect(-bw / 2 + 8, -bh / 2 + 8, bw - 16, bh - 16, 8, 2);

    // Bold uppercase PAID lettering
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = label === 'PAID' ? '900 62px "Georgia", "Times New Roman", serif' : '900 40px "Georgia", "Times New Roman", serif';
    ctx.fillText(label, 0, -5);

    // Micro accounting sub-caption inside stamp
    ctx.font = '700 13px "Helvetica", "Arial", sans-serif';
    ctx.fillText(label === 'PAID' ? 'PAYMENT SETTLED' : 'REFUND ISSUED', 0, 32);

    ctx.restore();

    // Realistic distressed rubber-stamp ink texture using deterministic PRNG
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    let seed = 48271;
    const nextRand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let i = 0; i < 1900; i += 1) {
      const sx = nextRand() * w;
      const sy = nextRand() * h;
      const sr = 0.6 + nextRand() * 1.4;
      ctx.fillStyle = `rgba(0,0,0,${0.18 + nextRand() * 0.45})`;
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    return {
      dataUrl: canvas.toDataURL('image/png'),
      aspect: w / h,
    };
  } catch {
    return null;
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
  showSafariBanner = false,
  showReceiptPhoto = false,
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const printableW = pageWidth - MARGIN * 2;
  const headerH = showReceiptPhoto ? 42 : 40;

  // Deep Forest Green top banner with optional blended safari tiger photo & Muted Gold bottom rule
  doc.setFillColor(...PALETTE.forest);
  doc.rect(0, 0, pageWidth, headerH, 'F');
  if (showSafariBanner && cachedHeaderBannerDataUrl) {
    try {
      doc.addImage(cachedHeaderBannerDataUrl, 'JPEG', 0, 0, pageWidth, headerH);
    } catch {
      // Fallback cleanly to solid forest green header
    }
  }
  doc.setFillColor(...PALETTE.gold);
  doc.rect(0, headerH, pageWidth, 1.15, 'F');
  // Subtle pine-gold top hairline
  doc.setFillColor(...PALETTE.forestSoft);
  doc.rect(0, headerH + 1.15, pageWidth, 0.4, 'F');

  // Uploaded or default circular agency emblem on left (no white square behind it)
  let textLeftX = MARGIN;
  const effectiveLogo =
    company.logoDataUrl && company.logoDataUrl.startsWith('data:image/')
      ? company.logoDataUrl
      : cachedDefaultLogoDataUrl;

  if (effectiveLogo) {
    try {
      const fmt = effectiveLogo.includes('image/png') ? 'PNG' : 'JPEG';
      const logoSize = showReceiptPhoto ? 22 : 26;
      const logoY = showReceiptPhoto ? 10 : 7;
      doc.addImage(effectiveLogo, fmt, MARGIN, logoY, logoSize, logoSize);
      textLeftX = MARGIN + logoSize + 4;
    } catch {
      textLeftX = MARGIN;
    }
  }

  // Left block: Agency identity & contact details
  doc.setTextColor(...PALETTE.goldLight);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(showReceiptPhoto ? 6.8 : 7.4);
  doc.text('WILDLIFE SAFARI & TOURISM SOLUTIONS', textLeftX, 11);

  doc.setTextColor(...PALETTE.ivory);
  doc.setFontSize(showReceiptPhoto ? 12.2 : 14.5);
  const agencyTitle = (company.agencyName || 'TADOBA ONE STEP SOLUTION').toUpperCase();
  doc.text(agencyTitle, textLeftX, 18);

  const phoneBits = [
    company.contactNumber ? `Ph: ${company.contactNumber}` : '',
    company.whatsappNumber ? `WA: ${company.whatsappNumber}` : '',
  ].filter(Boolean);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(showReceiptPhoto ? 7.3 : 7.8);
  doc.setTextColor(226, 236, 227);
  if (phoneBits.length > 0) {
    doc.text(phoneBits.join('  |  '), textLeftX, 24.5);
  }
  if (company.emailAddress) {
    doc.text(`Email: ${company.emailAddress}`, textLeftX, phoneBits.length > 0 ? 29.8 : 24.5);
  }
  if (company.website) {
    doc.setTextColor(200, 218, 204);
    doc.setFontSize(7.1);
    doc.text(company.website, textLeftX, phoneBits.length > 0 ? 35 : 30);
  }

  // Receipt Header Center Image (preserving exact original proportions, no stretch/crop/colour edit)
  if (showReceiptPhoto && cachedReceiptHeaderImg) {
    try {
      const imgH = 34;
      const aspect = cachedReceiptHeaderImg.aspect || 0.8;
      const imgW = imgH * aspect;
      const imgX = 114;
      const imgY = (headerH - imgH) / 2;

      doc.setDrawColor(...PALETTE.gold);
      doc.setLineWidth(0.5);
      doc.rect(imgX - 0.35, imgY - 0.35, imgW + 0.7, imgH + 0.7);
      doc.addImage(cachedReceiptHeaderImg.dataUrl, 'JPEG', imgX, imgY, imgW, imgH);
    } catch {
      // Skip receipt header image if embedding fails
    }
  }

  // Right block: Document heading, reference & dates
  const rightX = pageWidth - MARGIN;
  doc.setTextColor(...PALETTE.goldLight);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(showReceiptPhoto ? 13.5 : 15);
  doc.text(docLabel, rightX, 12.5, { align: 'right' });

  doc.setTextColor(...PALETTE.ivory);
  doc.setFontSize(10);
  doc.text(docNumber, rightX, 19.5, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(226, 236, 227);
  doc.text(`Issue Date: ${formatReadableDate(docDate)}`, rightX, 26, { align: 'right' });
  if (validOrDueValue && validOrDueLabel) {
    doc.text(
      `${validOrDueLabel}: ${formatReadableDate(validOrDueValue)}`,
      rightX,
      31.5,
      { align: 'right' },
    );
  }

  // Sub-header strip: Office Address + Tax Registration IDs
  let y = headerH + 6.5;
  const addrLines = company.officeAddress
    ? doc.splitTextToSize(`Office: ${company.officeAddress}`, printableW * 0.62)
    : [];
  const taxItems = [
    company.gstNumber ? `GSTIN: ${company.gstNumber}` : '',
    company.panNumber ? `PAN: ${company.panNumber}` : '',
  ].filter(Boolean);

  if (addrLines.length > 0 || taxItems.length > 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.9);
    doc.setTextColor(...PALETTE.olive);

    addrLines.forEach((line: string, idx: number) => {
      doc.text(line, MARGIN, y + idx * 4.2);
    });
    if (taxItems.length > 0) {
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...PALETTE.forest);
      doc.text(taxItems.join('   |   '), rightX, y, { align: 'right' });
    }

    const stripRows = Math.max(addrLines.length, taxItems.length > 0 ? 1 : 0);
    y += stripRows * 4.2 + 2;
    doc.setDrawColor(...PALETTE.sageBorder);
    doc.setLineWidth(0.3);
    doc.line(MARGIN, y, rightX, y);
    y += 5.5;
  }

  return y;
}

function drawCustomerAndTourBox(
  doc: jsPDF,
  startY: number,
  customer: Quotation['customerSnapshot'],
  tour: Quotation['tourDetails'],
  isInvoice: boolean,
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const gap = 6;
  const colW = (pageWidth - MARGIN * 2 - gap) / 2;
  const innerW = colW - 8;

  // Build wrapped lines dynamically so nothing ever clips or overflows
  const addrText = [customer.address, customer.city, customer.state, customer.country]
    .filter(Boolean)
    .join(', ');
  const leftLines: { text: string; bold?: boolean }[] = [
    { text: customer.name || 'Guest', bold: true },
    {
      text: `Mobile: ${customer.mobile || '—'}${customer.whatsapp && customer.whatsapp !== customer.mobile ? `  |  WA: ${customer.whatsapp}` : ''}`,
    },
    ...(customer.email ? [{ text: `Email: ${customer.email}` }] : []),
    ...(addrText ? [{ text: `Address: ${addrText}` }] : []),
    ...(customer.gstNumber ? [{ text: `Customer GSTIN: ${customer.gstNumber}`, bold: true }] : []),
  ];

  const rightLines: { text: string; bold?: boolean }[] = [
    {
      text: `Tour Dates: ${formatReadableDate(tour.startDate)} to ${formatReadableDate(tour.endDate)}`,
      bold: true,
    },
    { text: `Duration: ${tour.days} Day(s) / ${tour.nights} Night(s)` },
    { text: `Guests: ${tour.adults} Adult(s), ${tour.children} Child(ren) (Total ${tour.totalPersons})` },
    ...(tour.specialRequirements ? [{ text: `Preferences: ${tour.specialRequirements}` }] : []),
  ];

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.1);

  const measureWrapped = (items: { text: string; bold?: boolean }[]) => {
    const wrapped: { line: string; bold?: boolean }[] = [];
    items.forEach((item) => {
      doc.setFont('helvetica', item.bold ? 'bold' : 'normal');
      doc.setFontSize(item.bold ? 8.6 : 8.1);
      const split = doc.splitTextToSize(item.text, innerW) as string[];
      split.forEach((line) => wrapped.push({ line, bold: item.bold }));
    });
    return wrapped;
  };

  const leftWrapped = measureWrapped(leftLines);
  const rightWrapped = measureWrapped(rightLines);
  const maxLines = Math.max(leftWrapped.length, rightWrapped.length);
  const boxH = Math.max(35, 13 + maxLines * 4.4 + 4);

  const leftX = MARGIN;
  const rightCardX = MARGIN + colW + gap;

  // Draw clean cream cards with Deep Forest Green header bar & subtle gold underline
  [leftX, rightCardX].forEach((bx) => {
    doc.setFillColor(...PALETTE.ivoryCard);
    doc.setDrawColor(...PALETTE.sageBorder);
    doc.setLineWidth(0.3);
    doc.roundedRect(bx, startY, colW, boxH, 1.5, 1.5, 'FD');

    doc.setFillColor(...PALETTE.forest);
    doc.rect(bx, startY, colW, 7.5, 'F');
    doc.setFillColor(...PALETTE.gold);
    doc.rect(bx, startY + 7.5, colW, 0.7, 'F');
  });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(...PALETTE.ivory);
  doc.text(isInvoice ? 'BILL TO / GUEST DETAILS' : 'PREPARED FOR / GUEST DETAILS', leftX + 4, startY + 5.1);
  doc.text('TOUR & PACKAGE SUMMARY', rightCardX + 4, startY + 5.1);

  const renderWrapped = (wrapped: { line: string; bold?: boolean }[], x: number) => {
    let ly = startY + 13;
    wrapped.forEach((entry) => {
      doc.setFont('helvetica', entry.bold ? 'bold' : 'normal');
      doc.setFontSize(entry.bold ? 8.6 : 8.1);
      doc.setTextColor(...(entry.bold ? PALETTE.forest : PALETTE.charcoal));
      doc.text(entry.line, x, ly);
      ly += 4.4;
    });
  };

  renderWrapped(leftWrapped, leftX + 4);
  renderWrapped(rightWrapped, rightCardX + 4);

  return startY + boxH + 7;
}

function drawFooterTermsAndSignature(
  doc: jsPDF,
  startY: number,
  company: CompanySettings,
  notes?: string,
  showReviewQr = false,
) {
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const printableW = pageWidth - MARGIN * 2;
  let y = startY;

  // 1. Bank & Payment Information Box (auto-sized height, zero clipping)
  if (company.bankAccountDetails || company.upiId || company.paymentInstructions) {
    const leftW = printableW * 0.54 - 6;
    const rightW = printableW * 0.46 - 6;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);

    const bankLines = company.bankAccountDetails
      ? (doc.splitTextToSize(company.bankAccountDetails, leftW) as string[])
      : [];
    const piLines = company.paymentInstructions
      ? (doc.splitTextToSize(company.paymentInstructions, rightW) as string[])
      : [];

    const leftLineCount = bankLines.length + (company.upiId ? 1 : 0);
    const rightLineCount = piLines.length;
    const bankBoxH = Math.max(24, 11 + Math.max(leftLineCount, rightLineCount) * 4.2 + 4);

    if (y + bankBoxH > pageHeight - 24) {
      doc.addPage();
      y = 18;
    }

    doc.setFillColor(...PALETTE.ivoryCard);
    doc.setDrawColor(...PALETTE.sageBorder);
    doc.setLineWidth(0.3);
    doc.roundedRect(MARGIN, y, printableW, bankBoxH, 1.5, 1.5, 'FD');

    // Gold left accent bar
    doc.setFillColor(...PALETTE.gold);
    doc.rect(MARGIN, y, 1.5, bankBoxH, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(...PALETTE.forest);
    doc.text('BANKING & PAYMENT INFORMATION', MARGIN + 5, y + 6);
    if (company.paymentInstructions) {
      doc.text('PAYMENT TERMS', MARGIN + printableW * 0.54, y + 6);
    }

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.9);
    doc.setTextColor(...PALETTE.charcoal);

    let lineY = y + 11.2;
    bankLines.forEach((line) => {
      doc.text(line, MARGIN + 5, lineY);
      lineY += 4.2;
    });
    if (company.upiId) {
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...PALETTE.forest);
      doc.text(`UPI ID: ${company.upiId}`, MARGIN + 5, lineY);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(...PALETTE.charcoal);
    }

    let piY = y + 11.2;
    piLines.forEach((line) => {
      doc.text(line, MARGIN + printableW * 0.54, piY);
      piY += 4.2;
    });

    y += bankBoxH + 6;
  }

  // 2. Booking Notes
  if (notes && notes.trim()) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    const nLines = doc.splitTextToSize(notes.trim(), printableW) as string[];
    const neededH = 8 + nLines.length * 4;
    if (y + neededH > pageHeight - 24) {
      doc.addPage();
      y = 18;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(...PALETTE.forest);
    doc.text('SPECIAL NOTES / REMARKS', MARGIN, y);
    y += 4.5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.9);
    doc.setTextColor(...PALETTE.olive);
    nLines.forEach((line) => {
      doc.text(line, MARGIN, y);
      y += 4;
    });
    y += 4;
  }

  // 3. Terms & Conditions
  if (company.termsAndConditions && company.termsAndConditions.trim()) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.7);
    const tLines = doc.splitTextToSize(company.termsAndConditions.trim(), printableW) as string[];
    if (y + 18 > pageHeight - 24) {
      doc.addPage();
      y = 18;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(...PALETTE.forest);
    doc.text('TERMS & CONDITIONS', MARGIN, y);
    y += 4.5;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.7);
    doc.setTextColor(...PALETTE.olive);
    tLines.forEach((line) => {
      if (y > pageHeight - 22) {
        doc.addPage();
        y = 18;
      }
      doc.text(line, MARGIN, y);
      y += 3.9;
    });
    y += 6;
  }

  // 4. Google Reviews QR Card (Left) + Company Stamp & Authorized Signature (Right) — always kept together
  const signBlockH = 35;
  if (y + signBlockH > pageHeight - 20) {
    doc.addPage();
    y = 20;
  }

  if (showReviewQr && cachedGoogleReviewQrImg) {
    try {
      const revCardX = MARGIN;
      const revCardY = y + 1;
      const revCardW = 79;
      const revCardH = 31;
      doc.setFillColor(...PALETTE.ivoryCard);
      doc.setDrawColor(...PALETTE.sageBorder);
      doc.setLineWidth(0.3);
      doc.roundedRect(revCardX, revCardY, revCardW, revCardH, 1.5, 1.5, 'FD');
      doc.setFillColor(...PALETTE.gold);
      doc.rect(revCardX, revCardY, 1.5, revCardH, 'F');

      const qrH = 27;
      const qrSafeAspect = Math.max(0.55, Math.min(1.2, cachedGoogleReviewQrImg.aspect || 0.75));
      const qrW = Math.min(23, qrH * qrSafeAspect);
      const qrX = revCardX + 3;
      const qrY = revCardY + 2;
      doc.addImage(cachedGoogleReviewQrImg.dataUrl, 'JPEG', qrX, qrY, qrW, qrH);

      const rTextX = qrX + qrW + 3.5;
      const rMaxW = revCardX + revCardW - rTextX - 2.5;

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.9);
      doc.setTextColor(...PALETTE.gold);
      doc.text('GOOGLE REVIEWS', rTextX, revCardY + 6.8);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.8);
      doc.setTextColor(...PALETTE.forest);
      doc.text('Please Scan Here', rTextX, revCardY + 12);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.8);
      doc.setTextColor(...PALETTE.charcoal);
      doc.text('Write a Review', rTextX, revCardY + 16.8);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.8);
      doc.setTextColor(...PALETTE.olive);
      const revLines = doc.splitTextToSize(
        'Loved your Tadoba safari? Scan to share your feedback on Google.',
        rMaxW,
      ) as string[];
      revLines.slice(0, 3).forEach((line, idx) => {
        doc.text(line, rTextX, revCardY + 21.4 + idx * 3.4);
      });
    } catch {
      // Skip review QR card if image embed fails
    }
  }

  const rightEdge = pageWidth - MARGIN;

  // Company Stamp / Seal Area
  const stampW = 36;
  const stampH = 24;
  const stampX = rightEdge - 98;
  if (cachedCompanySealImg) {
    try {
      const sealSize = 27;
      const sealX = stampX + (stampW - sealSize) / 2;
      const sealY = y + 1.5;
      doc.addImage(cachedCompanySealImg.dataUrl, 'PNG', sealX, sealY, sealSize, sealSize);
    } catch {
      doc.setDrawColor(...PALETTE.sageBorder);
      doc.setLineWidth(0.3);
      doc.setFillColor(...PALETTE.ivoryCard);
      doc.roundedRect(stampX, y + 3, stampW, stampH, 1.5, 1.5, 'FD');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.8);
      doc.setTextColor(...PALETTE.muted);
      doc.text('COMPANY SEAL', stampX + stampW / 2, y + 14.5, { align: 'center' });
      doc.text('/ STAMP', stampX + stampW / 2, y + 18, { align: 'center' });
    }
  } else {
    doc.setDrawColor(...PALETTE.sageBorder);
    doc.setLineWidth(0.3);
    doc.setFillColor(...PALETTE.ivoryCard);
    doc.roundedRect(stampX, y + 3, stampW, stampH, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(...PALETTE.muted);
    doc.text('COMPANY SEAL', stampX + stampW / 2, y + 14.5, { align: 'center' });
    doc.text('/ STAMP', stampX + stampW / 2, y + 18, { align: 'center' });
  }

  // Authorized Signatory Area
  const signerName = company.authorizedSignatory || 'Suyog Bhoyar';
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.3);
  doc.setTextColor(...PALETTE.forest);
  doc.text(`For ${(company.agencyName || 'Tadoba One Step Solution').toUpperCase()}`, rightEdge, y + 4, {
    align: 'right',
  });

  const sigImg = renderSignaturePngDataUrl(signerName);
  if (sigImg) {
    const sigHeight = 13;
    const sigWidth = sigHeight * sigImg.aspect;
    doc.addImage(sigImg.dataUrl, 'PNG', rightEdge - sigWidth, y + 6, sigWidth, sigHeight);
  } else {
    doc.setFont('times', 'italic');
    doc.setFontSize(13);
    doc.setTextColor(...PALETTE.forest);
    doc.text(signerName, rightEdge, y + 14, { align: 'right' });
  }

  doc.setDrawColor(...PALETTE.gold);
  doc.setLineWidth(0.35);
  doc.line(rightEdge - 52, y + 20.5, rightEdge, y + 20.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...PALETTE.charcoal);
  doc.text(signerName, rightEdge, y + 24.5, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.4);
  doc.setTextColor(...PALETTE.olive);
  doc.text('Authorized Signatory', rightEdge, y + 28.2, { align: 'right' });
}

function drawSectionHeading(doc: jsPDF, title: string, y: number): number {
  const pageHeight = doc.internal.pageSize.getHeight();
  if (y > pageHeight - 40) {
    doc.addPage();
    y = 18;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  doc.setTextColor(...PALETTE.forest);
  doc.text(title, MARGIN, y);

  // Elegant gold underline + subtle sage extension & botanical node
  doc.setDrawColor(...PALETTE.gold);
  doc.setLineWidth(0.5);
  doc.line(MARGIN, y + 1.5, MARGIN + 24, y + 1.5);
  doc.setDrawColor(...PALETTE.sageBorder);
  doc.setLineWidth(0.25);
  doc.line(MARGIN + 25.5, y + 1.5, MARGIN + 52, y + 1.5);
  doc.setFillColor(...PALETTE.gold);
  doc.circle(MARGIN + 24.75, y + 1.5, 0.5, 'F');
  return y + 3.8;
}

function buildDocumentPdf(
  docType: 'QUOTATION' | 'INVOICE',
  record: Quotation | Invoice,
  company: CompanySettings,
): jsPDF {
  const doc = createThemedPdf('portrait');
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  const isQuote = docType === 'QUOTATION';
  const docNum = isQuote ? (record as Quotation).quotationNumber : (record as Invoice).invoiceNumber;
  const docDate = isQuote ? (record as Quotation).quotationDate : (record as Invoice).invoiceDate;
  const secondDateLabel = isQuote ? 'Valid Until' : 'Due Date';
  const secondDateValue = isQuote ? (record as Quotation).validUntil : (record as Invoice).dueDate;
  const headingLabel = isQuote ? 'QUOTATION' : 'TAX INVOICE';

  let y = drawAgencyHeader(doc, company, headingLabel, docNum, docDate, secondDateLabel, secondDateValue, true);
  y = drawCustomerAndTourBox(doc, y, record.customerSnapshot, record.tourDetails, !isQuote);

  const commonTableOpts = {
    margin: { top: 16, left: MARGIN, right: MARGIN, bottom: 20 },
    showHead: 'everyPage' as const,
    rowPageBreak: 'avoid' as const,
    theme: 'grid' as const,
    headStyles: {
      fillColor: PALETTE.forest,
      textColor: PALETTE.ivory,
      fontSize: 8.1,
      fontStyle: 'bold' as const,
      cellPadding: { top: 2.8, bottom: 2.8, left: 2.5, right: 2.5 },
      lineColor: PALETTE.forest,
      lineWidth: 0.15,
    },
    bodyStyles: {
      fontSize: 8.1,
      fillColor: PALETTE.ivory,
      textColor: PALETTE.charcoal,
      cellPadding: { top: 2.5, bottom: 2.5, left: 2.5, right: 2.5 },
      lineColor: PALETTE.sageBorder,
      lineWidth: 0.15,
      overflow: 'linebreak' as const,
      valign: 'middle' as const,
    },
    alternateRowStyles: {
      fillColor: PALETTE.sageLight,
    },
  };

  // 1. Jungle Safari / Gypsy Itinerary (6 cols = 182mm)
  if (record.safariItems.length > 0) {
    y = drawSectionHeading(doc, 'JUNGLE SAFARI / GYPSY ITINERARY', y);
    autoTable(doc, {
      ...commonTableOpts,
      startY: y,
      head: [[
        { content: 'Safari Date', styles: { halign: 'left' } },
        { content: 'Safari Zone / Gate', styles: { halign: 'left' } },
        { content: 'Shift', styles: { halign: 'center' } },
        { content: 'Gypsies', styles: { halign: 'right' } },
        { content: 'Guests', styles: { halign: 'right' } },
        { content: 'Amount', styles: { halign: 'right' } },
      ]],
      body: record.safariItems.map((s) => [
        formatReadableDate(s.safariDate),
        s.zoneName,
        s.shift,
        String(s.gypsyCount),
        String(s.personsCount),
        formatPdfMoney(s.totalAmount),
      ]),
      columnStyles: {
        0: { cellWidth: 28, halign: 'left' },
        1: { cellWidth: 62, halign: 'left' },
        2: { cellWidth: 24, halign: 'center' },
        3: { cellWidth: 18, halign: 'right' },
        4: { cellWidth: 18, halign: 'right' },
        5: { cellWidth: 32, halign: 'right', fontStyle: 'bold' },
      },
    });
    y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || y) + 7;
  }

  // 2. Resort & Accommodation Schedule (8 cols = 182mm)
  if (record.accommodationItems.length > 0) {
    y = drawSectionHeading(doc, 'RESORT & ACCOMMODATION SCHEDULE', y);
    autoTable(doc, {
      ...commonTableOpts,
      startY: y,
      head: [[
        { content: 'Resort Name', styles: { halign: 'left' } },
        { content: 'Room / Villa', styles: { halign: 'left' } },
        { content: 'Check-In', styles: { halign: 'left' } },
        { content: 'Check-Out', styles: { halign: 'left' } },
        { content: 'Nights', styles: { halign: 'right' } },
        { content: 'Units', styles: { halign: 'center' } },
        { content: 'Meal', styles: { halign: 'center' } },
        { content: 'Amount', styles: { halign: 'right' } },
      ]],
      body: record.accommodationItems.map((a) => {
        const units =
          (a.roomsCount || 0) > 0 && (a.villasCount || 0) > 0
            ? `${a.roomsCount}R + ${a.villasCount}V`
            : (a.villasCount || 0) > 0
              ? `${a.villasCount}V`
              : `${a.roomsCount}R`;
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
        0: { cellWidth: 40, halign: 'left' },
        1: { cellWidth: 28, halign: 'left' },
        2: { cellWidth: 22, halign: 'left' },
        3: { cellWidth: 22, halign: 'left' },
        4: { cellWidth: 14, halign: 'right' },
        5: { cellWidth: 16, halign: 'center' },
        6: { cellWidth: 14, halign: 'center' },
        7: { cellWidth: 26, halign: 'right', fontStyle: 'bold' },
      },
    });
    y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || y) + 7;
  }

  // 3. Itemized Package & Cost Breakdown Table (5 cols = 182mm; Customer-facing ONLY)
  const p = record.pricingSummary;
  const breakdownRows: string[][] = [];
  if (p.safariTotal > 0) {
    const totalGypsies = record.safariItems.reduce((acc, s) => acc + (s.gypsyCount || 1), 0);
    breakdownRows.push([
      String(breakdownRows.length + 1),
      'Jungle Safari Package (Gypsy, Forest Permit & Guide Charges)',
      `${totalGypsies} Safari(s)`,
      formatPdfMoney(p.safariTotal / Math.max(totalGypsies, 1)),
      formatPdfMoney(p.safariTotal),
    ]);
  }
  if (p.accommodationTotal > 0) {
    const totalNights = record.accommodationItems.reduce((acc, a) => acc + (a.nights || 1), 0);
    breakdownRows.push([
      String(breakdownRows.length + 1),
      'Resort / Room / Villa Accommodation Charges',
      `${totalNights} Night(s)`,
      formatPdfMoney(p.accommodationTotal / Math.max(totalNights, 1)),
      formatPdfMoney(p.accommodationTotal),
    ]);
  }
  if (p.extraPersonTotal > 0) {
    breakdownRows.push([
      String(breakdownRows.length + 1),
      'Extra Person, Extra Bed & Additional Meals',
      '1 Package',
      formatPdfMoney(p.extraPersonTotal),
      formatPdfMoney(p.extraPersonTotal),
    ]);
  }
  record.additionalServices.forEach((srv) => {
    breakdownRows.push([
      String(breakdownRows.length + 1),
      `${srv.serviceName}${srv.description ? ` — ${srv.description}` : ''}`,
      String(srv.quantity),
      formatPdfMoney(srv.rate),
      formatPdfMoney(srv.totalAmount),
    ]);
  });

  if (breakdownRows.length === 0) {
    breakdownRows.push([
      '1',
      'Custom Wildlife Safari Package',
      '1',
      formatPdfMoney(p.grandTotal),
      formatPdfMoney(p.grandTotal),
    ]);
  }

  y = drawSectionHeading(doc, 'ITEMIZED COST BREAKDOWN', y);
  autoTable(doc, {
    ...commonTableOpts,
    startY: y,
    head: [[
      { content: '#', styles: { halign: 'center' } },
      { content: 'Item / Service Description', styles: { halign: 'left' } },
      { content: 'Qty / Units', styles: { halign: 'right' } },
      { content: 'Unit Rate', styles: { halign: 'right' } },
      { content: 'Total Amount', styles: { halign: 'right' } },
    ]],
    body: breakdownRows,
    columnStyles: {
      0: { cellWidth: 10, halign: 'center' },
      1: { cellWidth: 92, halign: 'left' },
      2: { cellWidth: 24, halign: 'right' },
      3: { cellWidth: 26, halign: 'right' },
      4: { cellWidth: 30, halign: 'right', fontStyle: 'bold' },
    },
  });
  y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || y) + 7;

  // 4. Totals Summary (Right) + Amount in Words & Tiger Card (Left) — kept together cleanly
  const totalsRows: [string, string][] = [['Subtotal', formatPdfMoney(p.subtotal)]];
  if (p.discountAmount > 0) {
    totalsRows.push([
      `Discount (${p.discountType === 'percent' ? `${p.discountValue}%` : 'Fixed'})`,
      `- ${formatPdfMoney(p.discountAmount)}`,
    ]);
  }
  if (p.taxEnabled && p.taxAmount > 0) {
    totalsRows.push([`${p.taxLabel || 'GST'} (${p.taxRate}%)`, formatPdfMoney(p.taxAmount)]);
  }
  totalsRows.push(['Grand Total', formatPdfMoney(p.grandTotal)]);

  if (isQuote) {
    totalsRows.push(['Advance Required', formatPdfMoney(p.advancePayment)]);
    totalsRows.push(['Balance Payable', formatPdfMoney(p.balanceAmount)]);
  } else {
    const inv = record as Invoice;
    totalsRows.push(['Amount Paid', formatPdfMoney(inv.totalPaid)]);
    totalsRows.push(['Outstanding Balance', formatPdfMoney(inv.outstandingBalance)]);
    totalsRows.push(['Payment Status', inv.paymentStatus]);
  }

  const leftColW = 90;
  const wordsText = numberToIndianWords(p.grandTotal);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  const wordLines = doc.splitTextToSize(wordsText, leftColW - 8) as string[];
  const wordsBoxH = 9 + wordLines.length * 4.1 + 3;

  const qrCardW = leftColW;
  const qrImgH = 36;
  const safeAspect = cachedInstaQrImg
    ? Math.max(0.7, Math.min(1.3, cachedInstaQrImg.aspect || 1))
    : 1;
  const qrImgW = Math.min(38, qrImgH * safeAspect);
  const qrCardH = cachedInstaQrImg ? qrImgH + 6 : 0;
  const leftStackH = wordsBoxH + (cachedInstaQrImg ? 4 + qrCardH : 0);

  const payableHighlightH = 12;
  const estimatedTotalsH = totalsRows.length * 7.5 + payableHighlightH + 4;
  const sectionBlockH = Math.max(leftStackH, estimatedTotalsH);

  if (y + sectionBlockH > pageHeight - 22) {
    doc.addPage();
    y = 18;
  }

  const sectionTopY = y;

  // Left: Amount in Words box
  doc.setFillColor(...PALETTE.goldTint);
  doc.setDrawColor(...PALETTE.sageBorder);
  doc.setLineWidth(0.3);
  doc.roundedRect(MARGIN, sectionTopY, leftColW, wordsBoxH, 1.5, 1.5, 'FD');
  doc.setFillColor(...PALETTE.gold);
  doc.rect(MARGIN, sectionTopY, 1.5, wordsBoxH, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.1);
  doc.setTextColor(...PALETTE.forest);
  doc.text('AMOUNT IN WORDS (GRAND TOTAL)', MARGIN + 5, sectionTopY + 5.2);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...PALETTE.charcoal);
  wordLines.forEach((line, idx) => {
    doc.text(line, MARGIN + 5, sectionTopY + 10.2 + idx * 4.1);
  });

  let leftBottomY = sectionTopY + wordsBoxH;

  // Left: Instagram QR Code Follow Card right below Amount in Words (background-free PNG QR)
  if (cachedInstaQrImg) {
    const qrY = leftBottomY + 4;
    try {
      doc.setFillColor(...PALETTE.ivoryCard);
      doc.setDrawColor(...PALETTE.sageBorder);
      doc.setLineWidth(0.3);
      doc.roundedRect(MARGIN, qrY, qrCardW, qrCardH, 1.5, 1.5, 'FD');
      doc.setFillColor(...PALETTE.forest);
      doc.rect(MARGIN, qrY, 1.5, qrCardH, 'F');

      const imgX = MARGIN + 3.5;
      const imgY = qrY + (qrCardH - qrImgH) / 2;
      doc.addImage(cachedInstaQrImg.dataUrl, 'PNG', imgX, imgY, qrImgW, qrImgH);

      const textX = imgX + qrImgW + 3.5;
      const maxTextW = MARGIN + qrCardW - textX - 2.5;

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.1);
      doc.setTextColor(...PALETTE.gold);
      doc.text('FOLLOW US ON INSTAGRAM', textX, qrY + 8.5);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(...PALETTE.forest);
      doc.text('Scan for More Updates', textX, qrY + 13.8);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.2);
      doc.setTextColor(...PALETTE.olive);
      const blurbLines = doc.splitTextToSize(
        'Scan this QR code for safari sightings, permit alerts & Tadoba tour updates.',
        maxTextW,
      ) as string[];
      blurbLines.slice(0, 3).forEach((line, idx) => {
        doc.text(line, textX, qrY + 19 + idx * 3.6);
      });

      doc.setFillColor(...PALETTE.goldTint);
      doc.setDrawColor(...PALETTE.gold);
      doc.setLineWidth(0.25);
      doc.roundedRect(textX, qrY + 32.5, maxTextW, 6.2, 1, 1, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.9);
      doc.setTextColor(...PALETTE.forest);
      doc.text('@TADOBAONESTEPSOLUTION', textX + maxTextW / 2, qrY + 36.7, { align: 'center' });

      leftBottomY = qrY + qrCardH;
    } catch {
      // Skip QR card if image embed fails
    }
  }

  // Right: Totals Table (86mm wide: 50mm label left + 36mm amount right)
  const totalsLeftMargin = pageWidth - MARGIN - 86;
  autoTable(doc, {
    startY: sectionTopY,
    margin: { left: totalsLeftMargin, right: MARGIN, bottom: 20 },
    theme: 'grid',
    styles: {
      fontSize: 8.2,
      fillColor: PALETTE.ivory,
      cellPadding: { top: 2.3, bottom: 2.3, left: 3, right: 3 },
      lineColor: PALETTE.sageBorder,
      lineWidth: 0.15,
    },
    alternateRowStyles: {
      fillColor: PALETTE.sageLight,
    },
    body: totalsRows,
    columnStyles: {
      0: { cellWidth: 50, halign: 'left', fontStyle: 'bold', textColor: PALETTE.olive },
      1: { cellWidth: 36, halign: 'right', fontStyle: 'bold', textColor: PALETTE.charcoal },
    },
    didParseCell: (data) => {
      const rawRow = data.row.raw;
      const label = Array.isArray(rawRow) ? String(rawRow[0] ?? '') : '';
      if (label === 'Grand Total') {
        data.cell.styles.fillColor = PALETTE.goldTint;
        data.cell.styles.textColor = PALETTE.forest;
        data.cell.styles.fontSize = 8.8;
      }
    },
  });

  const totalsTableFinalY =
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || sectionTopY;

  // Highlighted Final Payable Amount Banner directly under Totals Table
  const bannerY = totalsTableFinalY + 2;
  const highlightLabel = isQuote
    ? p.advancePayment > 0
      ? 'BALANCE PAYABLE'
      : 'TOTAL QUOTED AMOUNT'
    : (record as Invoice).outstandingBalance > 0
      ? 'NET BALANCE DUE'
      : 'TOTAL INVOICE PAID';
  const highlightAmount = isQuote
    ? p.advancePayment > 0
      ? p.balanceAmount
      : p.grandTotal
    : (record as Invoice).outstandingBalance > 0
      ? (record as Invoice).outstandingBalance
      : p.grandTotal;

  doc.setFillColor(...PALETTE.forest);
  doc.setDrawColor(...PALETTE.gold);
  doc.setLineWidth(0.5);
  doc.roundedRect(totalsLeftMargin, bannerY, 86, payableHighlightH, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.6);
  doc.setTextColor(...PALETTE.goldLight);
  doc.text(highlightLabel, totalsLeftMargin + 4, bannerY + 7.4);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(...PALETTE.ivory);
  doc.text(formatPdfMoney(highlightAmount), pageWidth - MARGIN - 4, bannerY + 7.6, { align: 'right' });

  const rightBottomY = bannerY + payableHighlightH;
  y = Math.max(leftBottomY, rightBottomY) + 8;

  const extraNotes = isQuote ? record.tourDetails.remarks : (record as Invoice).notes || record.tourDetails.remarks;
  drawFooterTermsAndSignature(doc, y, company, extraNotes, true);
  addPageNumbers(doc, company);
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
  const doc = createThemedPdf('portrait');
  const pageWidth = doc.internal.pageSize.getWidth();
  const printableW = pageWidth - MARGIN * 2;
  let y = drawAgencyHeader(
    doc,
    company,
    payment.isRefund ? 'REFUND RECEIPT' : 'PAYMENT RECEIPT',
    payment.receiptNumber,
    payment.paymentDate,
    undefined,
    undefined,
    false,
    true,
  );

  // Upper acknowledgment strip + Realistic distressed green PAID stamp in upper-right corner
  const stampAreaH = 18;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(...PALETTE.forest);
  doc.text(
    payment.isRefund ? 'OFFICIAL REFUND ACKNOWLEDGEMENT' : 'OFFICIAL PAYMENT ACKNOWLEDGEMENT',
    MARGIN,
    y + 6,
  );
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(...PALETTE.olive);
  doc.text(
    `Issued to ${payment.customerName} on ${formatReadableDate(payment.paymentDate)}`,
    MARGIN,
    y + 11.5,
  );

  const stampImg = renderPaidStampPngDataUrl(payment.isRefund ? 'REFUNDED' : 'PAID');
  if (stampImg) {
    const stampH = 21;
    const stampW = stampH * stampImg.aspect;
    doc.addImage(
      stampImg.dataUrl,
      'PNG',
      pageWidth - MARGIN - stampW + 1,
      y - 3,
      stampW,
      stampH,
    );
  }

  y += stampAreaH;

  doc.setFillColor(...PALETTE.ivoryCard);
  doc.setDrawColor(...PALETTE.sageBorder);
  doc.setLineWidth(0.3);
  doc.roundedRect(MARGIN, y, printableW, 34, 1.5, 1.5, 'FD');
  doc.setFillColor(...PALETTE.forest);
  doc.rect(MARGIN, y, printableW, 7.5, 'F');
  doc.setFillColor(...PALETTE.gold);
  doc.rect(MARGIN, y + 7.5, printableW, 0.7, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(...PALETTE.ivory);
  doc.text('RECEIPT DETAILS', MARGIN + 4, y + 5.1);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  doc.setTextColor(...PALETTE.charcoal);
  doc.text(`Received From: ${payment.customerName}`, MARGIN + 4, y + 14.5);
  doc.text(`Against Invoice: ${payment.invoiceNumber}`, MARGIN + 4, y + 20.5);
  doc.text(`Payment Mode: ${payment.mode}${payment.transactionRef ? ` (Ref: ${payment.transactionRef})` : ''}`, MARGIN + 4, y + 26.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(...PALETTE.forest);
  doc.text(formatPdfMoney(payment.amount), pageWidth - MARGIN - 4, y + 19, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(...PALETTE.olive);
  doc.text(payment.isRefund ? 'Refund Processed' : 'Amount Received', pageWidth - MARGIN - 4, y + 25, { align: 'right' });

  y += 42;
  if (invoice) {
    autoTable(doc, {
      startY: y,
      margin: { left: MARGIN, right: MARGIN, bottom: 20 },
      theme: 'grid',
      headStyles: { fillColor: PALETTE.forest, textColor: PALETTE.ivory, fontSize: 8.3 },
      bodyStyles: { fontSize: 8.3, fillColor: PALETTE.ivory, textColor: PALETTE.charcoal, lineColor: PALETTE.sageBorder },
      head: [[
        { content: 'Invoice Total', styles: { halign: 'right' } },
        { content: 'Total Paid to Date', styles: { halign: 'right' } },
        { content: 'Outstanding Balance', styles: { halign: 'right' } },
        { content: 'Status', styles: { halign: 'center' } },
      ]],
      body: [[
        formatPdfMoney(invoice.pricingSummary.grandTotal),
        formatPdfMoney(invoice.totalPaid),
        formatPdfMoney(invoice.outstandingBalance),
        invoice.paymentStatus,
      ]],
      columnStyles: {
        0: { cellWidth: 46, halign: 'right' },
        1: { cellWidth: 46, halign: 'right' },
        2: { cellWidth: 46, halign: 'right' },
        3: { cellWidth: 44, halign: 'center', fontStyle: 'bold' },
      },
    });
    y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || y) + 10;
  }

  drawFooterTermsAndSignature(doc, y, company, payment.remarks);
  addPageNumbers(doc, company);
  return doc;
}

export function generateTableReportPdf(
  title: string,
  subtitle: string,
  headers: string[],
  rows: string[][],
  company: CompanySettings,
): jsPDF {
  const doc = createThemedPdf('landscape');
  let y = drawAgencyHeader(doc, company, 'AGENCY REPORT', title.toUpperCase(), new Date().toISOString().slice(0, 10));
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  doc.setTextColor(...PALETTE.olive);
  doc.text(subtitle, MARGIN, y);
  y += 4;

  autoTable(doc, {
    startY: y,
    margin: { left: MARGIN, right: MARGIN, bottom: 20 },
    showHead: 'everyPage',
    theme: 'grid',
    headStyles: { fillColor: PALETTE.forest, textColor: PALETTE.ivory, fontSize: 8 },
    bodyStyles: { fontSize: 7.8, fillColor: PALETTE.ivory, textColor: PALETTE.charcoal, lineColor: PALETTE.sageBorder },
    alternateRowStyles: { fillColor: PALETTE.sageLight },
    head: [headers],
    body: rows,
  });

  if (cachedCompanySealImg) {
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    let finalY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || y) + 6;
    if (finalY + 30 > pageHeight - 16) {
      doc.addPage();
      finalY = 18;
    }
    try {
      const rightEdge = pageWidth - MARGIN;
      const sealSize = 24;
      doc.addImage(cachedCompanySealImg.dataUrl, 'PNG', rightEdge - 72, finalY, sealSize, sealSize);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(...PALETTE.forest);
      doc.text(`For ${(company.agencyName || 'Tadoba One Step Solution').toUpperCase()}`, rightEdge, finalY + 6, {
        align: 'right',
      });
      doc.setDrawColor(...PALETTE.gold);
      doc.setLineWidth(0.35);
      doc.line(rightEdge - 42, finalY + 15, rightEdge, finalY + 15);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.4);
      doc.setTextColor(...PALETTE.olive);
      doc.text('Authorized Signatory', rightEdge, finalY + 19.5, { align: 'right' });
    } catch {
      // Skip seal if embedding fails
    }
  }

  addPageNumbers(doc, company);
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
