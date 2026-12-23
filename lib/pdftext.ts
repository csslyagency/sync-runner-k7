/** A resume or a LinkedIn export has a few pages; reading a book would hold up the server. */
export const PDF_PAGES = 40;

/** Text from a PDF (LinkedIn "Save to PDF" export or a resume), using pdf.js via unpdf; none from one with more than PDF_PAGES pages. */
export async function pdfText(bytes: Uint8Array): Promise<{ pages: number; text: string }> {
  const { extractText, getDocumentProxy } = await import("unpdf");
  // pdf.js takes over (detaches) the buffer it is given; hand it a copy so the caller's bytes stay intact
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  if (pdf.numPages > PDF_PAGES) return { pages: pdf.numPages, text: "" };
  const { totalPages, text } = await extractText(pdf, { mergePages: true });
  const clean = String(text)
    .replace(/\r/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { pages: totalPages, text: clean };
}
