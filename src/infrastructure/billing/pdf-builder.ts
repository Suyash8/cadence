// src/infrastructure/billing/pdf-builder.ts
// Minimal zero-dependency spec-compliant 1-page PDF 1.4 generator (Helvetica / Courier).
// Used for GST Tax Invoices (SAC 999293) and Elite Verified Skill Transcripts.

function escapePdfText(input: string): string {
  return input
    .replace(/[^\x20-\x7E]/g, (ch) => {
      if (ch === "₹") return "INR ";
      if (ch === "·") return "-";
      if (ch === "—") return "-";
      return " ";
    })
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

export function buildSinglePagePdf(title: string, lines: readonly string[]): Uint8Array {
  const ops: string[] = [
    "BT",
    "/F1 16 Tf",
    "54 760 Td",
    `(${escapePdfText(title)}) Tj`,
    "/F2 10 Tf",
    "0 -26 Td",
  ];

  for (const line of lines.slice(0, 48)) {
    ops.push(`(${escapePdfText(line)}) Tj`);
    ops.push("0 -14 Td");
  }
  ops.push("ET");

  const streamContent = ops.join("\n");
  const streamBytes = Buffer.byteLength(streamContent, "utf8");

  const objects = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>\nendobj\n",
    `4 0 obj\n<< /Length ${streamBytes} >>\nstream\n${streamContent}\nendstream\nendobj\n`,
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n",
    "6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>\nendobj\n",
  ];

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, "utf8"));
    pdf += obj;
  }

  const xrefOffset = Buffer.byteLength(pdf, "utf8");
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += "0000000000 65535 f \n";
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return new Uint8Array(Buffer.from(pdf, "utf8"));
}
