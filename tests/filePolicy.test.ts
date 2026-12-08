import { describe, expect, it } from 'vitest';
import { MAX_UPLOAD_BYTES, validateUploadedFile } from '../src/workspace/filePolicy';

describe('document upload policy', () => {
  it('accepts PDF, JPG, JPEG, and PNG files', () => {
    expect(validateUploadedFile({ name: 'policy.pdf', type: 'application/pdf', size: 200 })).toBeNull();
    expect(validateUploadedFile({ name: 'scan.JPG', type: 'image/jpeg', size: 200 })).toBeNull();
    expect(validateUploadedFile({ name: 'scan.jpeg', type: 'image/jpeg', size: 200 })).toBeNull();
    expect(validateUploadedFile({ name: 'scan.png', type: 'image/png', size: 200 })).toBeNull();
  });

  it('rejects unsupported types, MIME mismatches, and oversized uploads', () => {
    expect(validateUploadedFile({ name: 'payload.exe', type: 'application/pdf', size: 200 })).toMatch(/Choose a PDF/i);
    expect(validateUploadedFile({ name: 'scan.png', type: 'image/jpeg', size: 200 })).toMatch(/does not match/i);
    expect(validateUploadedFile({ name: 'large.pdf', type: 'application/pdf', size: MAX_UPLOAD_BYTES + 1 })).toMatch(/12 MB/i);
  });
});
