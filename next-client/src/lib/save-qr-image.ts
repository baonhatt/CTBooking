/**
 * Saves the VietQR image of an order as a PNG, so a customer paying from the same phone can pick it in the banking
 * app's "scan from image". Phones get the share sheet (it has "Save image"); other browsers get a file download.
 */

// White border around the code in the saved picture, in source pixels: scanners need a quiet zone
const QR_IMAGE_PADDING = 40;

// The saved picture is drawn at this multiple of the source size, so it stays sharp when zoomed
const QR_IMAGE_SCALE = 2;

/**
 * img.vietqr.io answers a .png address with a redirect to the same image as .svg. Only the .svg answer carries the
 * CORS header, and a CORS fetch fails on a redirect without one, so the .svg is asked for directly.
 */
export function vietQrSvgUrl(qrUrl: string): string {
  return qrUrl.replace(/\.png(\?|$)/, '.svg$1');
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('QR image could not be decoded'));
    image.src = src;
  });
}

/** Downloads the QR, draws it on a white canvas with a border and returns it as a PNG file. */
export async function buildQrPngFile(qrUrl: string, fileName: string): Promise<File> {
  const response = await fetch(vietQrSvgUrl(qrUrl));
  if (!response.ok) throw new Error(`QR image answered ${response.status}`);
  const svgText = await response.text();

  const objectUrl = URL.createObjectURL(new Blob([svgText], { type: 'image/svg+xml' }));
  try {
    const image = await loadImage(objectUrl);
    const width = image.naturalWidth || 540;
    const height = image.naturalHeight || 640;

    const canvas = document.createElement('canvas');
    canvas.width = (width + QR_IMAGE_PADDING * 2) * QR_IMAGE_SCALE;
    canvas.height = (height + QR_IMAGE_PADDING * 2) * QR_IMAGE_SCALE;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No 2D canvas');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(
      image,
      QR_IMAGE_PADDING * QR_IMAGE_SCALE,
      QR_IMAGE_PADDING * QR_IMAGE_SCALE,
      width * QR_IMAGE_SCALE,
      height * QR_IMAGE_SCALE
    );

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((result) => (result ? resolve(result) : reject(new Error('Canvas gave no PNG'))), 'image/png');
    });
    return new File([blob], fileName, { type: 'image/png' });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function downloadFile(file: File) {
  const objectUrl = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = file.name;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  // Give the browser time to start the download before the address is released
  setTimeout(() => URL.revokeObjectURL(objectUrl), 10000);
}

/**
 * Hands the PNG to the phone's share sheet when it can take files, else downloads it. Call it straight from the
 * click (with the file already built) where possible: Safari only opens the share sheet right after a tap.
 * Returns 'cancelled' when the customer closed the share sheet.
 */
export async function saveQrFile(file: File): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const isTouchPhone = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
  if (isTouchPhone && typeof navigator.share === 'function' && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return 'shared';
    } catch (error) {
      if ((error as Error)?.name === 'AbortError') return 'cancelled';
      // Share refused (for example no recent tap): fall back to a download
    }
  }
  downloadFile(file);
  return 'downloaded';
}
