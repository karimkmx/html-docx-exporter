import express from "express";
import fs from "fs";
import { exec } from "child_process";
import { promisify } from "util";
import { pipeline } from "stream/promises";
import nodemailer from "nodemailer";

const execAsync = promisify(exec);
const app = express();
const PORT = 3010;

// Configuration for field filtering
const serviceMode = true;
const restrictedFields = [
  "Section", "Department", "Old Structure - Main Service", "Service Name",
  "Unique Transaction ID", "Agency", "Main Service", "KPI",
  "Main Service Description", "Outsourced Services", "Target Group",
  "Customer Segment", "New Transaction ID", "iDos ID", "Service Category",
  "Service Category Type", "Design Principles", "Shared Services",
  "Service Partner", "H1", "Meta Description", "Meta Title",
  "Services Group", "Test - Field", "Most Popular"
];

// SMTP Configuration
const transporter = nodemailer.createTransport({
  service: 'gmail',
  secure: true,
  auth: {
    user: "alternative.owner@gmail.com",
    pass: "mevpsrahuttgfuqf"
  }
});

app.use(express.json({ limit: '100mb' }));

async function cleanupLibreOffice() {
  try {
    await execAsync('pkill -f "soffice.*headless" || true');
    await execAsync('pkill -f "libreoffice.*headless" || true');
  } catch (error) {
    // Silent cleanup
  }
}

function shouldRestrictFields(record) {
  if (!serviceMode) return false;
  const serviceName = record['Service Name'] || "";
  return serviceName.includes('-');
}

async function* generateHtmlStream(records) {
  yield `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<style>
  * { line-height: 100% !important; margin: 0 !important; padding: 0 !important; }
  body { font-family: "Times New Roman", Times, serif; font-size: 11pt; padding: 20px; }
  .toc-link { color: #0000FF; text-decoration: underline; line-height: 1.2 !important; }
  h1 { font-size: 16pt !important; font-weight: bold; margin-bottom: 12px !important; }
  h2 { font-size: 14pt !important; font-weight: bold; margin-top: 16px !important; margin-bottom: 8px !important; }
  h3 { font-size: 12pt !important; font-weight: bold; margin-top: 12px !important; margin-bottom: 6px !important; }
  .page-break { page-break-before: always; }
  table { border-collapse: collapse; width: 100%; margin: 10px 0 !important; border: 1px solid black; }
  td, th { border: 1px solid black !important; padding: 5px !important; }
</style>
</head>
<body>
  <h1>Services Export</h1>
  <p>Generated: ${new Date().toLocaleString()}</p>
  <hr style="margin: 10px 0 !important;">
  <h2>Table of Contents</h2>
  <div style="margin-bottom: 20px;">`;

  for (let i = 0; i < records.length; i++) {
    const title = getRecordTitle(records[i]);
    yield `<a href="#service${i}" class="toc-link">${i + 1}. ${title}</a><br>`;
  }

  yield `</div><div class="page-break"></div>`;

  for (let i = 0; i < records.length; i++) {
    const record = records[i];
    const isRestricted = shouldRestrictFields(record);
    yield `<div><a name="service${i}"></a>`;
    yield `<h2>${i + 1}. ${getRecordTitle(record)}</h2>`;
    yield renderRecord(record, isRestricted);
    yield `</div>`;
    if (i < records.length - 1) yield '<div class="page-break"></div>';
  }

  yield `</body></html>`;
}

function getRecordTitle(record) {
  return record['Service Name']?.replace(/<[^>]*>/g, '').trim() ||
    record['H1']?.replace(/<[^>]*>/g, '').trim() || "Untitled";
}

function renderRecord(record, isRestricted) {
  const chunks = [];
  for (const [field, value] of Object.entries(record)) {
    if (isRestricted && restrictedFields.includes(field)) continue;
    if (!value || value.toString().trim() === '') continue;
    chunks.push(`<h3>${field}</h3>`);
    chunks.push(processHtmlValue(value.toString()));
  }
  return chunks.join('\n');
}

function processHtmlValue(html) {
  if (!html) return '';
  let processed = html;
  processed = processed.replace(/(\w)(<(strong|em|b|i|a)\b)/gi, '$1 $2').replace(/(<\/(strong|em|b|i|a)>)(\w)/gi, '$1 $3');
  processed = processed
    .replace(/<table([^>]*)>/gi, '<table border="1" cellpadding="5" cellspacing="0" style="border-collapse: collapse; width: 100%; border: 1px solid black;">')
    .replace(/<td([^>]*)>/gi, '<td style="border: 1px solid black; padding: 5px; line-height: 100%;">')
    .replace(/<th([^>]*)>/gi, '<th style="border: 1px solid black; padding: 5px; font-weight: bold; line-height: 100%;">');

  const tags = ['p', 'ul', 'ol', 'li', 'div', 'span', 'h3'];
  tags.forEach(tag => {
    const regex = new RegExp(`<${tag}([^>]*)>`, 'gi');
    processed = processed.replace(regex, (match, attrs) => {
      const style = 'margin: 0; padding: 0; line-height: 100%;';
      return attrs.includes('style="') ? match.replace('style="', `style="${style} `) : `<${tag} style="${style}"${attrs}>`;
    });
  });
  return processed;
}

app.post("/export", async (req, res) => {
  const { records, email } = req.body;
  const timestamp = Date.now();
  const tmpDir = "/app/tmp";
  const htmlPath = `${tmpDir}/export-${timestamp}.html`;
  const odtPath = `${tmpDir}/export-${timestamp}.odt`;
  const docxPath = `${tmpDir}/export-${timestamp}.docx`;

  if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true });

  let mode = "STREAM";
  const watchdog = setTimeout(() => {
    mode = "EMAIL";
    if (!res.headersSent) {
      res.status(202).json({
        message: "Processing started. Large file will be sent to your email."
      });
    }
  }, 4500);

  try {
    if (!Array.isArray(records)) {
      clearTimeout(watchdog);
      return res.status(400).send("Invalid data format.");
    }

    const writeStream = fs.createWriteStream(htmlPath);
    for await (const chunk of generateHtmlStream(records)) {
      writeStream.write(chunk);
    }
    writeStream.end();
    await new Promise(r => writeStream.on('finish', r));

    await execAsync(`libreoffice --headless --convert-to odt --outdir "${tmpDir}" "${htmlPath}"`);
    await execAsync(`libreoffice --headless --convert-to docx --outdir "${tmpDir}" "${odtPath}"`);

    clearTimeout(watchdog);

    if (mode === "EMAIL") {
      await transporter.sendMail({
        from: '"RTA Exports" <your-email@gmail.com>',
        to: email,
        subject: "Your Export is Ready",
        text: "Your requested document is ready and attached.",
        attachments: [{ filename: 'services-export.docx', path: docxPath }]
      });
    } else {
      res.setHeader('Content-Disposition', 'attachment; filename="export.docx"');
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
      await pipeline(fs.createReadStream(docxPath), res);
    }

  } catch (err) {
    if (!res.headersSent) res.status(500).send(err.message);
  } finally {
    [htmlPath, odtPath, docxPath].forEach(p => { if (fs.existsSync(p)) try { fs.unlinkSync(p); } catch (e) { } });
    await cleanupLibreOffice();
  }
});

app.listen(PORT, '0.0.0.0', () => console.log(`🚀 Processor on port ${PORT}`));