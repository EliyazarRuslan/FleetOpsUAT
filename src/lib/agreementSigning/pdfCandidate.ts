/** The browser may have no MIME for a dropped file. Multipart encodes
 * that missing type as application/octet-stream. Always inspect bytes server-side. */
export function isPdfFile(file: File, multipart = false): boolean {
  const type = file.type.toLowerCase();
  return type === 'application/pdf' || ((!type || (multipart && type === 'application/octet-stream'))
    && /\.pdf$/i.test(file.name));
}
