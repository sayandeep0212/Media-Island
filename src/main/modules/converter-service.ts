import { execFile } from "child_process";
import fs from "fs";
import path from "path";
import os from "os";
import { PDFDocument, StandardFonts, degrees, rgb } from "pdf-lib";
import zlib from "zlib";

export interface ConverterRecord {
  id: string;
  operation: "word-to-pdf" | "pdf-to-word" | "edit-pdf" | "merge-pdf" | "split-pdf";
  sourceName: string;
  outputPath: string;
  outputName: string;
  sizeBytes: number;
  engine: string;
  createdAt: number;
}

export interface PdfInspectInfo {
  filePath: string;
  fileName: string;
  pageCount: number;
  sizeBytes: number;
}

export interface PdfEditRequest {
  operation: "transform" | "merge" | "split";
  filePath: string;
  extraPaths?: string[];
  pages?: Array<{ index: number; rotateDeg?: number }>;
  watermarkText?: string;
}

const LIBREOFFICE_CANDIDATES = [
  "soffice",
  "C:\\Program Files\\LibreOffice\\program\\soffice.exe",
  "C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe",
  "/usr/bin/soffice",
  "/usr/local/bin/soffice",
];

function findLibreOffice(): string | null {
  for (const cand of LIBREOFFICE_CANDIDATES) {
    if (cand === "soffice") continue;
    if (fs.existsSync(cand)) return cand;
  }
  return null;
}

function uniqueOutputPath(targetPath: string): string {
  if (!fs.existsSync(targetPath)) return targetPath;
  const dir = path.dirname(targetPath);
  const ext = path.extname(targetPath);
  const base = path.basename(targetPath, ext);
  for (let i = 1; i < 100; i++) {
    const cand = path.join(dir, `${base} (${i})${ext}`);
    if (!fs.existsSync(cand)) return cand;
  }
  return path.join(dir, `${base}-${Date.now()}${ext}`);
}

function runExec(cmd: string, args: string[], timeoutMs = 45_000): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    execFile(cmd, args, { windowsHide: true, timeout: timeoutMs }, (err, stdout, stderr) => {
      resolve({ ok: !err, stdout: stdout || "", stderr: stderr || "" });
    });
  });
}

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function buildZipBuffer(entries: Array<{ name: string; data: Buffer }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, "utf8");
    const deflated = zlib.deflateRawSync(entry.data);
    const crc = crc32(entry.data);

    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(deflated.length, 18);
    local.writeUInt32LE(entry.data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    nameBuf.copy(local, 30);

    localParts.push(local, deflated);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(deflated.length, 20);
    central.writeUInt32LE(entry.data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);
    centralParts.push(central);

    offset += local.length + deflated.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

function xmlEscape(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function createMinimalDocxBuffer(paragraphs: string[]): Buffer {
  const safeParas = paragraphs.length > 0 ? paragraphs : ["(No extractable text found in document)"];
  const bodyXml = safeParas
    .map((line) => `<w:p><w:r><w:t xml:space="preserve">${xmlEscape(line)}</w:t></w:r></w:p>`)
    .join("");

  const contentTypes =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>` +
    `</Types>`;

  const rels =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>` +
    `</Relationships>`;

  const documentXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">` +
    `<w:body>${bodyXml}<w:sectPr/></w:body></w:document>`;

  return buildZipBuffer([
    { name: "[Content_Types].xml", data: Buffer.from(contentTypes, "utf8") },
    { name: "_rels/.rels", data: Buffer.from(rels, "utf8") },
    { name: "word/document.xml", data: Buffer.from(documentXml, "utf8") },
  ]);
}

function extractReadableTextFromPdfBytes(buf: Buffer): string[] {
  const raw = buf.toString("latin1");
  const lines: string[] = [];
  // Extract literal PDF text strings inside (...) Tj / TJ operators or uncompressed streams
  const textMatches = raw.matchAll(/\(([^()\\]{2,240})\)\s*(?:Tj|'|")/g);
  for (const m of textMatches) {
    const cleaned = m[1].replace(/[^\x20-\x7E\n\r\t]/g, "").trim();
    if (cleaned.length > 0) lines.push(cleaned);
  }
  if (lines.length === 0) {
    // Also inspect FlateDecode streams
    const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
    let sm: RegExpExecArray | null;
    while ((sm = streamRegex.exec(raw)) !== null) {
      try {
        const inflated = zlib.inflateSync(Buffer.from(sm[1], "latin1")).toString("latin1");
        const inner = inflated.matchAll(/\(([^()\\]{1,240})\)\s*(?:Tj|'|")/g);
        let curLine = "";
        for (const im of inner) {
          curLine += im[1].replace(/[^\x20-\x7E ]/g, "");
          if (curLine.length > 90) {
            lines.push(curLine.trim());
            curLine = "";
          }
        }
        if (curLine.trim()) lines.push(curLine.trim());
      } catch {
        // non-flate or encrypted stream
      }
    }
  }
  return lines;
}

export type HtmlToPdfFn = (html: string, outPath: string) => Promise<void>;

export class ConverterService {
  private recentFile: string;
  private recent: ConverterRecord[] = [];
  private libreOfficePath: string | null;

  constructor(
    private readonly userDataDir: string,
    private readonly htmlToPdfFn?: HtmlToPdfFn
  ) {
    this.recentFile = path.join(userDataDir, "converter-recent.json");
    this.libreOfficePath = findLibreOffice();
    this.loadRecent();
  }

  private loadRecent(): void {
    try {
      if (!fs.existsSync(this.recentFile)) return;
      const list = JSON.parse(fs.readFileSync(this.recentFile, "utf8")) as ConverterRecord[];
      if (Array.isArray(list)) {
        this.recent = list.filter((r) => r?.outputPath && fs.existsSync(r.outputPath)).slice(0, 30);
      }
    } catch {
      this.recent = [];
    }
  }

  private saveRecent(): void {
    try {
      fs.mkdirSync(path.dirname(this.recentFile), { recursive: true });
      fs.writeFileSync(this.recentFile, JSON.stringify(this.recent, null, 2), "utf8");
    } catch {
      // ignore
    }
  }

  private pushRecord(rec: Omit<ConverterRecord, "id" | "createdAt" | "sizeBytes">): ConverterRecord {
    const stat = fs.statSync(rec.outputPath);
    const full: ConverterRecord = {
      ...rec,
      id: `conv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      sizeBytes: stat.size,
      createdAt: Date.now(),
    };
    this.recent = [full, ...this.recent.filter((r) => r.outputPath !== full.outputPath)].slice(0, 25);
    this.saveRecent();
    return full;
  }

  getStatus(): { engine: string; recent: ConverterRecord[] } {
    this.recent = this.recent.filter((r) => fs.existsSync(r.outputPath));
    return {
      engine: this.libreOfficePath ? "LibreOffice" : process.platform === "win32" ? "Word / Offline Engine" : "Offline Engine",
      recent: this.recent,
    };
  }

  clearRecent(): ConverterRecord[] {
    this.recent = [];
    this.saveRecent();
    return [];
  }

  async convertToPdf(inputPath: string): Promise<ConverterRecord> {
    if (!fs.existsSync(inputPath)) throw new Error("Source file not found");
    const ext = path.extname(inputPath).toLowerCase();
    const outDir = path.dirname(inputPath);
    const baseName = path.basename(inputPath, ext);
    const outPath = uniqueOutputPath(path.join(outDir, `${baseName}.pdf`));
    let usedEngine = "Offline Engine";

    // Image -> PDF directly with pdf-lib
    if (ext === ".png" || ext === ".jpg" || ext === ".jpeg") {
      const pdfDoc = await PDFDocument.create();
      const bytes = fs.readFileSync(inputPath);
      const img = ext === ".png" ? await pdfDoc.embedPng(bytes) : await pdfDoc.embedJpg(bytes);
      const page = pdfDoc.addPage([img.width, img.height]);
      page.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height });
      fs.writeFileSync(outPath, await pdfDoc.save());
      usedEngine = "Built-in PDF Engine";
      return this.pushRecord({
        operation: "word-to-pdf",
        sourceName: path.basename(inputPath),
        outputPath: outPath,
        outputName: path.basename(outPath),
        engine: usedEngine,
      });
    }

    // Text / Markdown / HTML -> PrintToPDF
    if (ext === ".txt" || ext === ".md" || ext === ".html" || ext === ".htm") {
      const raw = fs.readFileSync(inputPath, "utf8");
      const html =
        ext === ".html" || ext === ".htm"
          ? raw
          : `<html><body style="font-family:Segoe UI, sans-serif;padding:36px;line-height:1.6;color:#111;white-space:pre-wrap;">${xmlEscape(raw)}</body></html>`;
      if (this.htmlToPdfFn) {
        await this.htmlToPdfFn(html, outPath);
      } else {
        throw new Error("HTML to PDF renderer unavailable");
      }
      return this.pushRecord({
        operation: "word-to-pdf",
        sourceName: path.basename(inputPath),
        outputPath: outPath,
        outputName: path.basename(outPath),
        engine: "Chromium PrintToPDF",
      });
    }

    // Try LibreOffice first if present
    if (this.libreOfficePath) {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mi-conv-"));
      try {
        const res = await runExec(this.libreOfficePath, ["--headless", "--convert-to", "pdf", "--outdir", tmpDir, inputPath]);
        const genPdf = path.join(tmpDir, `${baseName}.pdf`);
        if (res.ok && fs.existsSync(genPdf)) {
          fs.copyFileSync(genPdf, outPath);
          return this.pushRecord({
            operation: "word-to-pdf",
            sourceName: path.basename(inputPath),
            outputPath: outPath,
            outputName: path.basename(outPath),
            engine: "LibreOffice",
          });
        }
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    }

    // Try Word COM on Windows
    if (process.platform === "win32" && [".docx", ".doc", ".rtf", ".odt"].includes(ext)) {
      const psScript = [
        "$ErrorActionPreference = 'Stop'",
        "$word = New-Object -ComObject Word.Application",
        "$word.Visible = $false",
        `$doc = $word.Documents.Open('${inputPath.replace(/'/g, "''")}', $false, $true)`,
        `$doc.SaveAs2('${outPath.replace(/'/g, "''")}', 17)`,
        "$doc.Close($false)",
        "$word.Quit()",
      ].join("; ");
      const res = await runExec("powershell.exe", ["-NoProfile", "-Command", psScript]);
      if (res.ok && fs.existsSync(outPath)) {
        return this.pushRecord({
          operation: "word-to-pdf",
          sourceName: path.basename(inputPath),
          outputPath: outPath,
          outputName: path.basename(outPath),
          engine: "Microsoft Word",
        });
      }
    }

    // Fallback for .docx without Word/LibreOffice: extract XML text and printToPDF
    if (ext === ".docx") {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mi-docx-"));
      try {
        await runExec("powershell.exe", [
          "-NoProfile",
          "-Command",
          `Expand-Archive -Path '${inputPath.replace(/'/g, "''")}' -DestinationPath '${tmpDir.replace(/'/g, "''")}' -Force`,
        ]);
        const xmlPath = path.join(tmpDir, "word", "document.xml");
        if (fs.existsSync(xmlPath)) {
          const xml = fs.readFileSync(xmlPath, "utf8");
          const paras = Array.from(xml.matchAll(/<w:p\b[\s\S]*?<\/w:p>/g)).map((pm) =>
            Array.from(pm[0].matchAll(/<w:t[^>]*>([\s\S]*?)<\/w:t>/g))
              .map((tm) => tm[1])
              .join("")
          );
          const html = `<html><body style="font-family:Segoe UI,sans-serif;padding:40px;line-height:1.65;color:#111;">${paras
            .map((p) => `<p style="margin:0 0 10px 0;">${xmlEscape(p) || "&nbsp;"}</p>`)
            .join("")}</body></html>`;
          if (this.htmlToPdfFn) {
            await this.htmlToPdfFn(html, outPath);
          } else {
            throw new Error("HTML to PDF renderer unavailable");
          }
          return this.pushRecord({
            operation: "word-to-pdf",
            sourceName: path.basename(inputPath),
            outputPath: outPath,
            outputName: path.basename(outPath),
            engine: "Built-in DOCX Reader",
          });
        }
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    }

    throw new Error(`Could not convert ${path.basename(inputPath)}. Install LibreOffice or Word for ${ext} files.`);
  }

  async convertPdfToWord(inputPath: string): Promise<ConverterRecord> {
    if (!fs.existsSync(inputPath)) throw new Error("PDF file not found");
    const ext = path.extname(inputPath).toLowerCase();
    if (ext !== ".pdf") throw new Error("Please select a .pdf file");
    const outDir = path.dirname(inputPath);
    const baseName = path.basename(inputPath, ext);
    const outPath = uniqueOutputPath(path.join(outDir, `${baseName}.docx`));

    if (this.libreOfficePath) {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mi-conv-"));
      try {
        const res = await runExec(this.libreOfficePath, [
          "--headless",
          "--infilter=writer_pdf_import",
          "--convert-to",
          "docx",
          "--outdir",
          tmpDir,
          inputPath,
        ]);
        const genDocx = path.join(tmpDir, `${baseName}.docx`);
        if (res.ok && fs.existsSync(genDocx)) {
          fs.copyFileSync(genDocx, outPath);
          return this.pushRecord({
            operation: "pdf-to-word",
            sourceName: path.basename(inputPath),
            outputPath: outPath,
            outputName: path.basename(outPath),
            engine: "LibreOffice",
          });
        }
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    }

    if (process.platform === "win32") {
      const psScript = [
        "$ErrorActionPreference = 'Stop'",
        "$word = New-Object -ComObject Word.Application",
        "$word.Visible = $false",
        "$word.DisplayAlerts = 0",
        `$doc = $word.Documents.Open('${inputPath.replace(/'/g, "''")}', $false, $true)`,
        `$doc.SaveAs2('${outPath.replace(/'/g, "''")}', 16)`,
        "$doc.Close($false)",
        "$word.Quit()",
      ].join("; ");
      const res = await runExec("powershell.exe", ["-NoProfile", "-Command", psScript]);
      if (res.ok && fs.existsSync(outPath)) {
        return this.pushRecord({
          operation: "pdf-to-word",
          sourceName: path.basename(inputPath),
          outputPath: outPath,
          outputName: path.basename(outPath),
          engine: "Microsoft Word",
        });
      }
    }

    // Pure Node fallback: extract text streams and build a valid .docx
    const pdfBytes = fs.readFileSync(inputPath);
    const lines = extractReadableTextFromPdfBytes(pdfBytes);
    const docxBuf = createMinimalDocxBuffer(lines);
    fs.writeFileSync(outPath, docxBuf);
    return this.pushRecord({
      operation: "pdf-to-word",
      sourceName: path.basename(inputPath),
      outputPath: outPath,
      outputName: path.basename(outPath),
      engine: "Built-in PDF Extractor",
    });
  }

  async inspectPdf(filePath: string): Promise<PdfInspectInfo> {
    if (!fs.existsSync(filePath)) throw new Error("PDF not found");
    const bytes = fs.readFileSync(filePath);
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
    return {
      filePath,
      fileName: path.basename(filePath),
      pageCount: doc.getPageCount(),
      sizeBytes: bytes.length,
    };
  }

  async editPdf(req: PdfEditRequest): Promise<ConverterRecord> {
    if (!fs.existsSync(req.filePath)) throw new Error("PDF not found");
    const dir = path.dirname(req.filePath);
    const base = path.basename(req.filePath, ".pdf");

    if (req.operation === "merge") {
      const allPaths = [req.filePath, ...(req.extraPaths || [])].filter((p) => fs.existsSync(p));
      if (allPaths.length < 2) throw new Error("Select at least 2 PDFs to merge");
      const outDoc = await PDFDocument.create();
      for (const p of allPaths) {
        const src = await PDFDocument.load(fs.readFileSync(p), { ignoreEncryption: true });
        const copied = await outDoc.copyPages(src, src.getPageIndices());
        copied.forEach((pg) => outDoc.addPage(pg));
      }
      const outPath = uniqueOutputPath(path.join(dir, `${base}-merged.pdf`));
      fs.writeFileSync(outPath, await outDoc.save());
      return this.pushRecord({
        operation: "merge-pdf",
        sourceName: `${allPaths.length} PDFs`,
        outputPath: outPath,
        outputName: path.basename(outPath),
        engine: "pdf-lib",
      });
    }

    const srcDoc = await PDFDocument.load(fs.readFileSync(req.filePath), { ignoreEncryption: true });

    if (req.operation === "split") {
      const indices = srcDoc.getPageIndices();
      let firstOut = "";
      for (const idx of indices) {
        const single = await PDFDocument.create();
        const [pg] = await single.copyPages(srcDoc, [idx]);
        single.addPage(pg);
        const pageOut = uniqueOutputPath(path.join(dir, `${base}-page-${idx + 1}.pdf`));
        fs.writeFileSync(pageOut, await single.save());
        if (!firstOut) firstOut = pageOut;
      }
      return this.pushRecord({
        operation: "split-pdf",
        sourceName: path.basename(req.filePath),
        outputPath: firstOut,
        outputName: `${base} (${indices.length} split pages)`,
        engine: "pdf-lib",
      });
    }

    // Reorder / delete / rotate / watermark
    const targetSpecs =
      req.pages && req.pages.length > 0
        ? req.pages
        : srcDoc.getPageIndices().map((index) => ({ index, rotateDeg: 0 }));

    const outDoc = await PDFDocument.create();
    const font = req.watermarkText?.trim()
      ? await outDoc.embedFont(StandardFonts.HelveticaBold)
      : null;

    for (const spec of targetSpecs) {
      if (spec.index < 0 || spec.index >= srcDoc.getPageCount()) continue;
      const [copied] = await outDoc.copyPages(srcDoc, [spec.index]);
      if (spec.rotateDeg && spec.rotateDeg % 360 !== 0) {
        const existingAngle = copied.getRotation().angle;
        copied.setRotation(degrees((existingAngle + spec.rotateDeg) % 360));
      }
      if (font && req.watermarkText?.trim()) {
        const { height } = copied.getSize();
        copied.drawText(req.watermarkText.trim(), {
          x: 28,
          y: Math.max(24, height - 34),
          size: 13,
          font,
          color: rgb(0.45, 0.55, 0.72),
          opacity: 0.65,
        });
      }
      outDoc.addPage(copied);
    }

    const outPath = uniqueOutputPath(path.join(dir, `${base}-edited.pdf`));
    fs.writeFileSync(outPath, await outDoc.save());
    return this.pushRecord({
      operation: "edit-pdf",
      sourceName: path.basename(req.filePath),
      outputPath: outPath,
      outputName: path.basename(outPath),
      engine: "pdf-lib",
    });
  }
}
