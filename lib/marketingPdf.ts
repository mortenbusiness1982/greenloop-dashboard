export const MAX_LOCAL_PDF_BYTES = 10 * 1024 * 1024;
export async function verifyLocalMarketingPdf(bytes: ArrayBuffer, expectedSha256: string): Promise<string> {
  if (!/^[a-f0-9]{64}$/.test(expectedSha256)) throw Error('Candidate PDF hash is missing or invalid.');
  if (bytes.byteLength < 100 || bytes.byteLength > MAX_LOCAL_PDF_BYTES) throw Error('Select a PDF between 100 bytes and 10 MB.');
  if (new TextDecoder().decode(bytes.slice(0,5)) !== '%PDF-') throw Error('The selected file is not a PDF.');
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const actual = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2,'0')).join('');
  if (actual !== expectedSha256) throw Error('PDF SHA-256 mismatch. This file does not match the selected draft.');
  return actual;
}
