import { toPng } from 'html-to-image';

export function isAndroidDevice(): boolean {
    if (typeof navigator === 'undefined') return false;
    return /Android/i.test(navigator.userAgent || '');
}

export function isMobileViewport(): boolean {
    if (typeof window === 'undefined') return false;
    return window.innerWidth < 768 || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
}

export interface GenerateQrOptions {
    margin?: number;
    errorCorrectionLevel?: 'L' | 'M' | 'Q' | 'H';
}

/**
 * Generates a lightweight offline QR code PNG Data URL for SPK & Thermal Receipts.
 */
export async function generateQrDataUrl(
    text: string,
    width = 128,
    options?: GenerateQrOptions
): Promise<string> {
    const clean = (text || '').trim();
    if (!clean) return '';
    try {
        const QRCode = await import('qrcode');
        return await QRCode.toDataURL(clean, {
            width,
            margin: options?.margin ?? 1,
            errorCorrectionLevel: options?.errorCorrectionLevel ?? 'M',
            color: {
                dark: '#000000',
                light: '#FFFFFF',
            },
        });
    } catch {
        return '';
    }
}

/**
 * Prints an HTML document cleanly using a hidden same-document iframe so it works
 * reliably on Desktop browsers AND Android/iOS PWA standalone mode without window.open popups.
 */
export function printHtmlViaIframe(html: string): Promise<boolean> {
    return new Promise((resolve) => {
        if (typeof document === 'undefined' || typeof window === 'undefined') {
            resolve(false);
            return;
        }

        const iframe = document.createElement('iframe');
        iframe.setAttribute('aria-hidden', 'true');
        iframe.style.position = 'fixed';
        iframe.style.right = '0';
        iframe.style.bottom = '0';
        iframe.style.width = '1px';
        iframe.style.height = '1px';
        iframe.style.border = '0';
        iframe.style.opacity = '0';
        iframe.style.pointerEvents = 'none';
        document.body.appendChild(iframe);

        let cleanedUp = false;
        const cleanup = () => {
            if (cleanedUp) return;
            cleanedUp = true;
            setTimeout(() => {
                if (iframe.parentNode) {
                    iframe.parentNode.removeChild(iframe);
                }
            }, 800);
        };

        const triggerPrint = () => {
            try {
                const win = iframe.contentWindow;
                if (!win) {
                    cleanup();
                    resolve(false);
                    return;
                }
                const onAfterPrint = () => {
                    win.removeEventListener?.('afterprint', onAfterPrint);
                    cleanup();
                };
                win.addEventListener?.('afterprint', onAfterPrint);
                win.focus();
                win.print();
                // Fallback cleanup if afterprint does not fire (e.g. Android WebView/PWA)
                setTimeout(cleanup, 60000);
                resolve(true);
            } catch {
                cleanup();
                resolve(false);
            }
        };

        const doc = iframe.contentDocument || iframe.contentWindow?.document;
        if (!doc) {
            cleanup();
            resolve(false);
            return;
        }

        doc.open();
        doc.write(html);
        doc.close();

        // Wait for images inside the iframe (e.g. QR code data URL or store logo) to finish decoding
        const waitImagesAndPrint = () => {
            const imgs = Array.from(doc.images || []);
            if (imgs.length === 0) {
                setTimeout(triggerPrint, 180);
                return;
            }
            let settled = false;
            const done = () => {
                if (settled) return;
                settled = true;
                setTimeout(triggerPrint, 160);
            };
            Promise.all(
                imgs.map((img) =>
                    img.complete
                        ? Promise.resolve()
                        : new Promise<void>((res) => {
                              img.onload = () => res();
                              img.onerror = () => res();
                          })
                )
            ).then(done);
            // Guard against hung remote image URLs
            setTimeout(done, 1500);
        };

        if (doc.readyState === 'complete') {
            waitImagesAndPrint();
        } else {
            iframe.onload = waitImagesAndPrint;
            setTimeout(waitImagesAndPrint, 500);
        }
    });
}

function extractBodyAndStyles(html: string): { styles: string; bodyHtml: string } {
    const styleMatches = html.match(/<style[^>]*>[\s\S]*?<\/style>/gi) || [];
    const styles = styleMatches
        .map((tag) => tag.replace(/<style[^>]*>/i, '').replace(/<\/style>/i, ''))
        .join('\n');

    const bodyMatch = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
    const bodyHtml = bodyMatch ? bodyMatch[1] : html;
    return { styles, bodyHtml };
}

export interface DownloadHtmlAsPdfOptions {
    html: string;
    filename: string;
    orientation?: 'portrait' | 'landscape';
    /** Width in pixels used for offscreen A4 rasterization. Default 794px (~96dpi A4 portrait) or 1123px landscape. */
    renderWidthPx?: number;
    /** Try Web Share API with PDF File on mobile devices before fallback download. Default false for reliable direct download. */
    shareOnMobile?: boolean;
}

/**
 * Generates and downloads a real PDF file directly from a printable HTML document,
 * completely separated from window.print(). Uses dynamic import for jsPDF to keep initial bundle lean.
 */
export async function downloadHtmlAsPdf(
    options: DownloadHtmlAsPdfOptions
): Promise<{ ok: boolean; shared?: boolean; error?: string }> {
    const {
        html,
        filename,
        orientation = 'portrait',
        renderWidthPx,
        shareOnMobile = false,
    } = options;

    if (typeof document === 'undefined') {
        return { ok: false, error: 'Lingkungan browser tidak tersedia.' };
    }

    const safeFilename = filename.toLowerCase().endsWith('.pdf') ? filename : `${filename}.pdf`;
    const widthPx = renderWidthPx ?? (orientation === 'landscape' ? 1122 : 794);

    // Build an isolated offscreen sandbox iframe so document styles render accurately without leaking to main app
    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.position = 'fixed';
    iframe.style.left = '-10000px';
    iframe.style.top = '0';
    iframe.style.width = `${widthPx}px`;
    iframe.style.height = '1200px';
    iframe.style.border = '0';
    iframe.style.background = '#ffffff';
    document.body.appendChild(iframe);

    try {
        const doc = iframe.contentDocument || iframe.contentWindow?.document;
        if (!doc) {
            throw new Error('Gagal menyiapkan dokumen PDF.');
        }

        const { styles, bodyHtml } = extractBodyAndStyles(html);
        const sanitizedBody = bodyHtml
            .replace(/<div[^>]*class=["'][^"']*no-print[^"']*["'][^>]*>[\s\S]*?<\/div>/gi, '')
            .replace(/<script[\s\S]*?<\/script>/gi, '');

        doc.open();
        doc.write(`<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="UTF-8" />
<style>
${styles}
html, body {
  background: #ffffff !important;
  color: #111827 !important;
  margin: 0 !important;
  padding: 20px !important;
  width: ${widthPx}px !important;
  box-sizing: border-box !important;
  overflow: visible !important;
}
.no-print { display: none !important; }
</style>
</head>
<body>${sanitizedBody}</body>
</html>`);
        doc.close();

        // Wait for images inside the offscreen document
        const imgs = Array.from(doc.images || []);
        if (imgs.length > 0) {
            await Promise.race([
                Promise.all(
                    imgs.map((img) =>
                        img.complete
                            ? Promise.resolve()
                            : new Promise<void>((res) => {
                                  img.onload = () => res();
                                  img.onerror = () => res();
                              })
                    )
                ),
                new Promise<void>((res) => setTimeout(res, 1500)),
            ]);
        }

        // Allow layout settle
        await new Promise((res) => setTimeout(res, 120));

        const targetBody = doc.body;
        const contentHeight = Math.max(targetBody.scrollHeight, targetBody.offsetHeight, 600);
        iframe.style.height = `${contentHeight + 40}px`;

        const dataUrl = await toPng(targetBody, {
            cacheBust: true,
            backgroundColor: '#ffffff',
            pixelRatio: 2,
            width: widthPx,
            height: contentHeight,
        });

        const { jsPDF } = await import('jspdf');
        const pdf = new jsPDF({
            orientation,
            unit: 'mm',
            format: 'a4',
            compress: true,
        });

        const pageWidthMm = pdf.internal.pageSize.getWidth();
        const pageHeightMm = pdf.internal.pageSize.getHeight();
        const marginMm = 8;
        const usableWidthMm = pageWidthMm - marginMm * 2;
        const usableHeightMm = pageHeightMm - marginMm * 2;

        // Load rasterized image to slice cleanly across multiple A4 pages when taller than 1 page
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const el = new Image();
            el.onload = () => resolve(el);
            el.onerror = () => reject(new Error('Gagal merender halaman PDF.'));
            el.src = dataUrl;
        });

        const pxPerMm = img.width / usableWidthMm;
        const pageSliceHeightPx = Math.floor(usableHeightMm * pxPerMm);

        if (img.height <= pageSliceHeightPx) {
            const renderedHeightMm = img.height / pxPerMm;
            pdf.addImage(dataUrl, 'PNG', marginMm, marginMm, usableWidthMm, renderedHeightMm, undefined, 'FAST');
        } else {
            let offsetY = 0;
            let pageIndex = 0;
            while (offsetY < img.height) {
                const sliceHeightPx = Math.min(pageSliceHeightPx, img.height - offsetY);
                const sliceCanvas = document.createElement('canvas');
                sliceCanvas.width = img.width;
                sliceCanvas.height = sliceHeightPx;
                const ctx = sliceCanvas.getContext('2d');
                if (ctx) {
                    ctx.fillStyle = '#ffffff';
                    ctx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
                    ctx.drawImage(
                        img,
                        0,
                        offsetY,
                        img.width,
                        sliceHeightPx,
                        0,
                        0,
                        img.width,
                        sliceHeightPx
                    );
                }
                const sliceDataUrl = sliceCanvas.toDataURL('image/png');
                const sliceHeightMm = sliceHeightPx / pxPerMm;
                if (pageIndex > 0) {
                    pdf.addPage();
                }
                pdf.addImage(sliceDataUrl, 'PNG', marginMm, marginMm, usableWidthMm, sliceHeightMm, undefined, 'FAST');
                offsetY += sliceHeightPx;
                pageIndex += 1;
            }
        }

        if (shareOnMobile && isMobileViewport() && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
            try {
                const blob = pdf.output('blob');
                const file = new File([blob], safeFilename, { type: 'application/pdf' });
                if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
                    await navigator.share({
                        title: safeFilename,
                        files: [file],
                    });
                    return { ok: true, shared: true };
                }
            } catch (shareErr) {
                // If user cancelled share sheet, treat as graceful completion; otherwise fall back to download
                if (shareErr instanceof Error && shareErr.name === 'AbortError') {
                    return { ok: true, shared: false };
                }
            }
        }

        pdf.save(safeFilename);
        return { ok: true, shared: false };
    } catch (err) {
        return {
            ok: false,
            error: err instanceof Error ? err.message : 'Gagal membuat file PDF.',
        };
    } finally {
        if (iframe.parentNode) {
            iframe.parentNode.removeChild(iframe);
        }
    }
}

// ============================================================================
// Android Thermal Printing via RawBT (ESC/POS Base64 Intent)
// ============================================================================

const ESC = '\x1B';
const GS = '\x1D';
const CMD_INIT = `${ESC}@`;
const CMD_ALIGN_LEFT = `${ESC}a\x00`;
const CMD_ALIGN_CENTER = `${ESC}a\x01`;
const CMD_BOLD_ON = `${ESC}E\x01`;
const CMD_BOLD_OFF = `${ESC}E\x00`;
const CMD_DOUBLE_H = `${GS}!\x01`;
const CMD_NORMAL = `${GS}!\x00`;
const CMD_FEED_CUT = `\n\n\n${GS}V\x41\x03`;

function utf8ToBase64(input: string): string {
    const bytes = new TextEncoder().encode(input);
    let binary = '';
    for (let i = 0; i < bytes.length; i++) {
        binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
}

function padTwoCol(left: string, right: string, width: number): string {
    const cleanLeft = left.trim();
    const cleanRight = right.trim();
    const spaceCount = width - cleanLeft.length - cleanRight.length;
    if (spaceCount >= 1) {
        return `${cleanLeft}${' '.repeat(spaceCount)}${cleanRight}`;
    }
    const maxLeft = Math.max(4, width - cleanRight.length - 1);
    return `${cleanLeft.slice(0, maxLeft)} ${cleanRight}`;
}

function formatRpSimple(amount: number): string {
    return `Rp ${Math.round(amount || 0).toLocaleString('id-ID')}`;
}

/**
 * Triggers Android RawBT Print Service via rawbt:base64 intent URI.
 * Safe no-op return false on non-browser environments.
 */
export function printViaRawBT(escPosPayload: string): boolean {
    if (typeof window === 'undefined') return false;
    try {
        const b64 = utf8ToBase64(escPosPayload);
        window.location.href = `rawbt:base64,${b64}`;
        return true;
    } catch {
        return false;
    }
}

export interface EscPosSpkItem {
    description?: string;
    productName: string;
    sizeLabel?: string;
    quantity: number;
    unitLabel?: string;
    finishing?: string;
    notes?: string;
}

export interface EscPosSpkData {
    storeName: string;
    branchName?: string;
    orderId: string;
    customerName: string;
    orderDate: string;
    deadline?: string;
    items: EscPosSpkItem[];
    notes?: string;
    paperWidthChars?: number; // default 32 (58mm)
}

/**
 * Builds an ESC/POS 58mm SPK payload (strictly zero rupiah/billing info for workshop use).
 */
export function buildEscPosSpkText(data: EscPosSpkData): string {
    const w = data.paperWidthChars ?? 32;
    const hr = '-'.repeat(w);
    const lines: string[] = [];

    lines.push(CMD_INIT);
    lines.push(CMD_ALIGN_CENTER + CMD_BOLD_ON + CMD_DOUBLE_H);
    lines.push('SPK PRODUKSI');
    lines.push(CMD_NORMAL + CMD_BOLD_OFF);
    lines.push(data.storeName.toUpperCase());
    if (data.branchName) lines.push(data.branchName);
    lines.push(hr);

    lines.push(CMD_ALIGN_LEFT);
    lines.push(`${CMD_BOLD_ON}Nota : ${data.orderId}${CMD_BOLD_OFF}`);
    lines.push(`Plg  : ${data.customerName}`);
    lines.push(`Tgl  : ${data.orderDate}`);
    if (data.deadline) lines.push(`DL   : ${data.deadline}`);
    lines.push(hr);

    data.items.forEach((item, idx) => {
        const title = item.description ? `${idx + 1}. ${item.description}` : `${idx + 1}. ${item.productName}`;
        lines.push(`${CMD_BOLD_ON}${title}${CMD_BOLD_OFF}`);
        if (item.description && item.productName) {
            lines.push(`   Bahan: ${item.productName}`);
        }
        const specParts: string[] = [];
        if (item.sizeLabel) specParts.push(item.sizeLabel);
        specParts.push(`Qty: ${item.quantity}${item.unitLabel ? ` ${item.unitLabel}` : ''}`);
        lines.push(`   ${specParts.join(' | ')}`);
        if (item.finishing) lines.push(`   Fin: ${item.finishing}`);
        if (item.notes) lines.push(`   Cat: ${item.notes}`);
    });

    if (data.notes) {
        lines.push(hr);
        lines.push(`Catatan: ${data.notes}`);
    }

    lines.push(hr);
    lines.push(CMD_ALIGN_CENTER);
    lines.push(`Kode Scan: ${data.orderId}`);
    lines.push(CMD_FEED_CUT);

    return lines.join('\n');
}

export interface EscPosReceiptItem {
    name: string;
    detail?: string;
    subtotal: number;
}

export interface EscPosReceiptData {
    storeName: string;
    storeAddress?: string;
    storePhone?: string;
    orderId: string;
    customerName: string;
    orderDate: string;
    cashierName?: string;
    items: EscPosReceiptItem[];
    subtotal: number;
    discount?: number;
    tax?: number;
    total: number;
    paid: number;
    remaining: number;
    statusLabel: string;
    footerNote?: string;
    paperWidthChars?: number; // default 42 (80mm), 32 (58mm)
}

/**
 * Builds an ESC/POS 80mm/58mm thermal payment receipt for RawBT on Android.
 */
export function buildEscPosReceiptText(data: EscPosReceiptData): string {
    const w = data.paperWidthChars ?? 42;
    const hr = '-'.repeat(w);
    const lines: string[] = [];

    lines.push(CMD_INIT);
    lines.push(CMD_ALIGN_CENTER + CMD_BOLD_ON + CMD_DOUBLE_H);
    lines.push(data.storeName.toUpperCase());
    lines.push(CMD_NORMAL + CMD_BOLD_OFF);
    if (data.storeAddress) lines.push(data.storeAddress);
    if (data.storePhone) lines.push(`Telp: ${data.storePhone}`);
    lines.push(hr);

    lines.push(CMD_ALIGN_LEFT);
    lines.push(padTwoCol(`Nota: ${data.orderId}`, data.orderDate, w));
    lines.push(`Pelanggan: ${data.customerName}`);
    if (data.cashierName) lines.push(`Kasir    : ${data.cashierName}`);
    lines.push(hr);

    data.items.forEach((item) => {
        lines.push(`${CMD_BOLD_ON}${item.name}${CMD_BOLD_OFF}`);
        lines.push(padTwoCol(item.detail || '', formatRpSimple(item.subtotal), w));
    });

    lines.push(hr);
    lines.push(padTwoCol('Subtotal', formatRpSimple(data.subtotal), w));
    if (data.discount && data.discount > 0) {
        lines.push(padTwoCol('Diskon', `-${formatRpSimple(data.discount)}`, w));
    }
    if (data.tax && data.tax > 0) {
        lines.push(padTwoCol('Pajak', formatRpSimple(data.tax), w));
    }
    lines.push(CMD_BOLD_ON + padTwoCol('TOTAL', formatRpSimple(data.total), w) + CMD_BOLD_OFF);
    lines.push(padTwoCol('Dibayar', formatRpSimple(data.paid), w));
    if (data.remaining > 0) {
        lines.push(CMD_BOLD_ON + padTwoCol('Sisa Tagihan', formatRpSimple(data.remaining), w) + CMD_BOLD_OFF);
    }
    lines.push(padTwoCol('Status', data.statusLabel, w));
    lines.push(hr);

    lines.push(CMD_ALIGN_CENTER);
    if (data.footerNote) {
        lines.push(data.footerNote);
    } else {
        lines.push('Terima kasih atas kepercayaan Anda');
    }
    lines.push(`Kode Nota: ${data.orderId}`);
    lines.push(CMD_FEED_CUT);

    return lines.join('\n');
}
