const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(data: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ data[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function escapePdfText(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

export function createValidPdfBuffer(title = 'Xjobs Candidate CV'): Buffer {
  const safeTitle = escapePdfText(title);
  const streamContent = `BT /F1 12 Tf 72 720 Td (${safeTitle}) Tj ET`;

  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${Buffer.byteLength(streamContent, 'utf8')} >>\nstream\n${streamContent}\nendstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ];

  const header = '%PDF-1.4\n';
  const chunks: string[] = [header];
  const offsets: number[] = [];
  let cursor = Buffer.byteLength(header, 'utf8');

  for (const obj of objects) {
    offsets.push(cursor);
    chunks.push(obj);
    cursor += Buffer.byteLength(obj, 'utf8');
  }

  const xrefOffset = cursor;
  const xrefLines = [
    `xref\n0 ${objects.length + 1}\n`,
    '0000000000 65535 f \n',
    ...offsets.map((off) => `${off.toString().padStart(10, '0')} 00000 n \n`),
  ];

  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  chunks.push(...xrefLines, trailer);

  return Buffer.from(chunks.join(''), 'utf8');
}

interface ZipEntry {
  name: string;
  data: Buffer;
}

function buildZipArchive(entries: ZipEntry[]): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const dataBuf = entry.data;
    const checksum = crc32(dataBuf);

    // Local file header (30 bytes + name)
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0); // PK\x03\x04
    localHeader.writeUInt16LE(20, 4); // Version needed to extract
    localHeader.writeUInt16LE(0, 6); // Flags
    localHeader.writeUInt16LE(0, 8); // Compression: STORE (0)
    localHeader.writeUInt16LE(0, 10); // Mod time
    localHeader.writeUInt16LE(0x5421, 12); // Mod date
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(dataBuf.length, 18);
    localHeader.writeUInt32LE(dataBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28); // Extra length

    localParts.push(localHeader, nameBuf, dataBuf);

    // Central directory header (46 bytes + name)
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0); // PK\x01\x02
    centralHeader.writeUInt16LE(20, 4); // Version made by
    centralHeader.writeUInt16LE(20, 6); // Version needed
    centralHeader.writeUInt16LE(0, 8); // Flags
    centralHeader.writeUInt16LE(0, 10); // Compression: STORE (0)
    centralHeader.writeUInt16LE(0, 12); // Mod time
    centralHeader.writeUInt16LE(0x5421, 14); // Mod date
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(dataBuf.length, 20);
    centralHeader.writeUInt32LE(dataBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30); // Extra length
    centralHeader.writeUInt16LE(0, 32); // Comment length
    centralHeader.writeUInt16LE(0, 34); // Disk start
    centralHeader.writeUInt16LE(0, 36); // Internal attrs
    centralHeader.writeUInt32LE(0, 38); // External attrs
    centralHeader.writeUInt32LE(offset, 42); // Local header offset

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + dataBuf.length;
  }

  const centralDirBuf = Buffer.concat(centralParts);

  // End of Central Directory (22 bytes)
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); // PK\x05\x06
  eocd.writeUInt16LE(0, 4); // Disk number
  eocd.writeUInt16LE(0, 6); // Central dir start disk
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDirBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20); // Comment length

  return Buffer.concat([...localParts, centralDirBuf, eocd]);
}

function escapeXml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function createValidDocxBuffer(text = 'Xjobs Candidate Resume'): Buffer {
  const contentTypesXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
    '</Types>';

  const relsXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
    '</Relationships>';

  const documentXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    `<w:body><w:p><w:r><w:t>${escapeXml(text)}</w:t></w:r></w:p></w:body>` +
    '</w:document>';

  return buildZipArchive([
    { name: '[Content_Types].xml', data: Buffer.from(contentTypesXml, 'utf8') },
    { name: '_rels/.rels', data: Buffer.from(relsXml, 'utf8') },
    { name: 'word/document.xml', data: Buffer.from(documentXml, 'utf8') },
  ]);
}

export function createExactBoundaryPdfBuffer(
  sizeBytes: number = 5 * 1024 * 1024,
): Buffer {
  if (!Number.isInteger(sizeBytes) || sizeBytes < 0) {
    throw new RangeError(`Invalid PDF sizeBytes: ${sizeBytes}`);
  }

  const basePdf = createValidPdfBuffer('Xjobs Exact Size Boundary CV');
  if (sizeBytes < basePdf.length) {
    throw new RangeError(
      `Requested PDF sizeBytes (${sizeBytes}) is smaller than minimum valid PDF size (${basePdf.length})`,
    );
  }
  if (sizeBytes === basePdf.length) {
    return basePdf;
  }

  const eofMarker = Buffer.from('%%EOF\n', 'utf8');
  const eofIdx = basePdf.lastIndexOf(eofMarker);
  const head = eofIdx !== -1 ? basePdf.subarray(0, eofIdx) : basePdf;
  const gap = sizeBytes - head.length - eofMarker.length;

  if (gap === 1) {
    return Buffer.concat([head, Buffer.from('\n', 'utf8'), eofMarker]);
  }

  const commentPrefix = Buffer.from('%', 'utf8');
  const fillerLen = gap - commentPrefix.length - 1;
  const filler = Buffer.alloc(fillerLen, 0x41); // 'A'
  const newline = Buffer.from('\n', 'utf8');

  return Buffer.concat([head, commentPrefix, filler, newline, eofMarker]);
}

export function createOversizedPdfBuffer(
  sizeBytes: number = 5 * 1024 * 1024 + 4096,
): Buffer {
  return createExactBoundaryPdfBuffer(sizeBytes);
}

export type DisguisedFileKind = 'exe' | 'elf' | 'png' | 'script';

export function createDisguisedFileBuffer(kind: DisguisedFileKind): Buffer {
  switch (kind) {
    case 'exe': {
      const buf = Buffer.alloc(256, 0);
      buf[0] = 0x4d; // 'M'
      buf[1] = 0x5a; // 'Z'
      buf[2] = 0x90;
      buf[3] = 0x00;
      Buffer.from('This program cannot be run in DOS mode', 'ascii').copy(buf, 64);
      return buf;
    }
    case 'elf': {
      const buf = Buffer.alloc(128, 0);
      buf[0] = 0x7f;
      buf[1] = 0x45; // 'E'
      buf[2] = 0x4c; // 'L'
      buf[3] = 0x46; // 'F'
      buf[4] = 2; // 64-bit
      buf[5] = 1; // little-endian
      return buf;
    }
    case 'png': {
      return Buffer.from([
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
        0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
      ]);
    }
    case 'script': {
      return Buffer.from('#!/bin/sh\necho "disguised payload"\n', 'utf8');
    }
  }
}
