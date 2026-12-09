export const MAX_UPLOAD_BYTES = 12 * 1024 * 1024;
export const MAX_PDF_PAGES = 20;
export const MAX_OCR_PAGES = 10;

export function validateUploadedFile(file: Pick<File, 'name' | 'type' | 'size'>): string | null {
  const extension = file.name.toLowerCase().split('.').pop();
  if (!extension || !['pdf', 'jpg', 'jpeg', 'png'].includes(extension)) {
    return 'Choose a PDF, JPG, JPEG, or PNG file.';
  }
  if (file.size > MAX_UPLOAD_BYTES) return 'Files must be 12 MB or smaller.';

  const expectedType = extension === 'pdf'
    ? 'application/pdf'
    : extension === 'png'
      ? 'image/png'
      : 'image/jpeg';
  if (file.type && file.type !== expectedType && file.type !== 'application/octet-stream') {
    return 'The file type does not match its extension.';
  }
  return null;
}
