import http from "node:http";
import type { AddressInfo } from "node:net";

const plain = (html: string) =>
  html.replace(/<(style|title)[^]*?<\/\1>/g, "").replace(/<\/(?:p|div|li|h\d|header|span)>|<br>/g, "\n").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
    .split("\n").map((l) => l.trim()).filter(Boolean);

/** A real, plain PDF of a page's words, one line under another. */
export function plainPdf(html: string): Buffer {
  const text = plain(html).map((l) => `(${l.replace(/–/g, "\x96").replace(/[’‘]/g, "'").replace(/[\\()]/g, "\\$&")}) Tj T*`).join("\n");
  const stream = `BT /F1 6 Tf 8 TL 20 780 Td\n${text}\nET`;
  const parts = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>", "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${Buffer.byteLength(stream, "latin1")} >>\nstream\n${stream}\nendstream`, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"];
  let out = "%PDF-1.4\n";
  const at = parts.map((p, i) => {
    const here = out.length;
    out += `${i + 1} 0 obj\n${p}\nendobj\n`;
    return here;
  });
  const xref = out.length;
  out += `xref\n0 6\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(out, "latin1");
}

/** Prints for the tests, which may start no browser (COLDDOOR_PRINT_URL). */
export class PrintStandIn {
  printed = 0;
  private server: http.Server | null = null;
  async start(): Promise<void> {
    this.server = http.createServer((req, res) => {
      const got: Buffer[] = [];
      req.on("data", (c: Buffer) => got.push(c));
      req.on("end", () => (this.printed++, res.writeHead(200, { "content-type": "application/pdf" }), res.end(plainPdf(Buffer.concat(got).toString()))));
    });
    await new Promise<void>((done) => this.server!.listen(0, "127.0.0.1", done));
    process.env.COLDDOOR_PRINT_URL = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }
  async stop(): Promise<void> {
    delete process.env.COLDDOOR_PRINT_URL;
    this.server?.closeAllConnections();
    await new Promise<void>((done) => (this.server ? this.server.close(() => done()) : done()));
  }
}
