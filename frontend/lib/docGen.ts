import zlib from "zlib";

// Transliterate Polish diacritics safely for built-in PDF Type1 Helvetica (WinAnsi/ASCII)
// so PDF viewers never show garbled characters without embedding a 400KB TTF font.
function toPdfSafe(text: string): string {
  const map: Record<string, string> = {
    ą: "a", ć: "c", ę: "e", ł: "l", ń: "n", ó: "o", ś: "s", ź: "z", ż: "z",
    Ą: "A", Ć: "C", Ę: "E", Ł: "L", Ń: "N", Ó: "O", Ś: "S", Ź: "Z", Ż: "Z",
    "—": "-", "–": "-", "„": '"', "”": '"', "·": "-", "×": "x", "≥": ">=", "≤": "<=",
  };
  return text
    .replace(/[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ—–„”·×≥≤]/g, (ch) => map[ch] ?? ch)
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

function wrapLine(text: string, maxChars: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const w of words) {
    if (!current) current = w;
    else if (current.length + 1 + w.length <= maxChars) current += " " + w;
    else {
      lines.push(current);
      current = w;
    }
  }
  if (current) lines.push(current);
  return lines;
}

export interface PrintableDoc {
  number: string;
  date: string;
  recipient: string;
  subject: string;
  body: string[];
  evidence: { label: string; value: string }[];
  horizons: { horizon: string; items: string[] }[];
  sources: string[];
  limitations: string[];
}

/**
 * Generates a 100% valid, spec-compliant binary PDF 1.4 document (A4)
 * that opens cleanly in Chrome, Edge, Adobe Reader, and Preview.
 */
export function generateValidPdf(doc: PrintableDoc): Buffer {
  const ops: string[] = [];
  let y = 795;

  const line = (txt: string, size: number, bold = false, gap = 15) => {
    if (y < 60) return;
    ops.push(`BT /${bold ? "F2" : "F1"} ${size} Tf 50 ${y} Td (${toPdfSafe(txt)}) Tj ET`);
    y -= gap;
  };

  const rule = () => {
    if (y < 60) return;
    ops.push(`0.82 0.81 0.78 RG 0.8 w 50 ${y + 6} m 545 ${y + 6} l S`);
    y -= 10;
  };

  line("URZAD MIASTA POZNANIA - RADAR BRD", 9, true, 14);
  line(`Znak sprawy: ${doc.number}   |   Poznan, ${doc.date}`, 9, false, 14);
  rule();

  line("ADRESAT:", 8, true, 12);
  line(doc.recipient, 11, true, 20);

  for (const l of wrapLine(doc.subject, 66)) {
    line(l, 13, true, 17);
  }
  y -= 6;

  for (const para of doc.body) {
    for (const l of wrapLine(para, 86)) {
      line(l, 9.5, false, 13);
    }
    y -= 6;
  }

  rule();
  line("ZESTAWIENIE DOWODOWE:", 9.5, true, 14);
  for (const ev of doc.evidence) {
    for (const l of wrapLine(`- ${ev.label}: ${ev.value}`, 86)) {
      line(l, 9, false, 12.5);
    }
  }
  y -= 6;

  line("REKOMENDOWANE DZIALANIA (3 HORYZONTY):", 9.5, true, 14);
  for (const h of doc.horizons) {
    if (!h.items.length) continue;
    line(h.horizon, 9, true, 12.5);
    for (const it of h.items) {
      for (const l of wrapLine(`  * ${it}`, 84)) {
        line(l, 8.5, false, 11.5);
      }
    }
    y -= 3;
  }

  y -= 14;
  line("................................................", 9, false, 12);
  line("Podpis i pieczec osoby uprawnionej", 8.5, false, 12);

  const streamContent = ops.join("\n");
  const streamBuf = Buffer.from(streamContent, "ascii");

  const objects: string[] = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n",
    "4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n",
    `6 0 obj\n<< /Length ${streamBuf.length} >>\nstream\n${streamContent}\nendstream\nendobj\n`,
  ];

  const chunks: Buffer[] = [Buffer.from("%PDF-1.4\n", "ascii")];
  const offsets: number[] = [0];
  let currentOffset = chunks[0].length;

  for (const obj of objects) {
    offsets.push(currentOffset);
    const b = Buffer.from(obj, "ascii");
    chunks.push(b);
    currentOffset += b.length;
  }

  const xrefOffset = currentOffset;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    xref += String(offsets[i]).padStart(10, "0") + " 00000 n \n";
  }
  xref += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  chunks.push(Buffer.from(xref, "ascii"));

  return Buffer.concat(chunks);
}

// --- Minimal valid ZIP (OOXML .docx) generator with full UTF-8 Polish support ---

const crcTable = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function buildZip(entries: { name: string; content: string }[]): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, "utf8");
    const raw = Buffer.from(entry.content, "utf8");
    const compressed = zlib.deflateRawSync(raw);
    const crc = crc32(raw);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(8, 8); // deflate
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(raw.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(raw.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

function xmlEsc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function wPara(text: string, bold = false, sizeHalfPt = 22): string {
  return `<w:p><w:r><w:rPr>${bold ? "<w:b/>" : ""}<w:sz w:val="${sizeHalfPt}"/></w:rPr><w:t xml:space="preserve">${xmlEsc(text)}</w:t></w:r></w:p>`;
}

/**
 * Generates a 100% valid binary OOXML .docx Word file with full Polish UTF-8 characters.
 */
export function generateValidDocx(doc: PrintableDoc): Buffer {
  const paragraphs: string[] = [
    wPara("URZĄD MIASTA POZNANIA · RADAR BRD", true, 20),
    wPara(`Znak sprawy: ${doc.number}   |   Poznań, ${doc.date}`, false, 20),
    wPara("", false, 16),
    wPara(`Adresat: ${doc.recipient}`, true, 22),
    wPara(doc.subject, true, 28),
    wPara("", false, 16),
    ...doc.body.map((b) => wPara(b, false, 22)),
    wPara("", false, 16),
    wPara("Zestawienie dowodowe", true, 24),
    ...doc.evidence.map((e) => wPara(`• ${e.label}: ${e.value}`, false, 20)),
    wPara("", false, 16),
    wPara("Rekomendowane działania (3 horyzonty)", true, 24),
    ...doc.horizons.flatMap((h) =>
      h.items.length
        ? [wPara(h.horizon, true, 21), ...h.items.map((i) => wPara(`  – ${i}`, false, 20))]
        : [],
    ),
    wPara("", false, 24),
    wPara("..................................................", false, 20),
    wPara("Podpis osoby uprawnionej", false, 18),
  ];

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${paragraphs.join("\n    ")}
    <w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr>
  </w:body>
</w:document>`;

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  return buildZip([
    { name: "[Content_Types].xml", content: contentTypes },
    { name: "_rels/.rels", content: rels },
    { name: "word/document.xml", content: documentXml },
  ]);
}
