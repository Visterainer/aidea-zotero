export function pdfFixture(text: string): string {
  const stream = `BT /F1 12 Tf 24 50 Td (${text}) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 280 100] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
  ];
  let raw = "%PDF-1.4\n";
  const offsets = ["0000000000 65535 f "];
  for (const [i, obj] of objects.entries()) {
    offsets.push(`${String(raw.length).padStart(10, "0")} 00000 n `);
    raw += `${i + 1} 0 obj\n${obj}\nendobj\n`;
  }
  return (
    raw +
    `xref\n0 ${offsets.length}\n${offsets.join("\n")}\ntrailer\n<< /Root 1 0 R /Size ${offsets.length} >>\nstartxref\n${raw.length}\n%%EOF\n`
  );
}
