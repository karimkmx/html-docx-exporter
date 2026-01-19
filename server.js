import express from "express";
import fs from "fs";
import { exec } from "child_process";
import { promisify } from "util";
import { pipeline } from "stream/promises";
import os from 'os';

const execAsync = promisify(exec);
const app = express();
const PORT = 3010;

app.use(express.json({ limit: '50mb' }));

let activeLibreOfficePids = new Set();

async function cleanupLibreOffice() {
  try {
    await execAsync('pkill -f "soffice.*headless" || true');
    await execAsync('pkill -f "libreoffice.*headless" || true');
    activeLibreOfficePids.clear();
  } catch (error) {
    console.warn('Cleanup warning:', error.message);
  }
}

// HTML generation with Times New Roman font, 11pt size, and ZERO line spacing
async function* generateHtmlStream(records, batchSize = 100) {
  yield `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<style>
* {
  line-height: 100% !important;
  margin-top: 0 !important;
  margin-bottom: 0 !important;
  padding-top: 0 !important;
  padding-bottom: 0 !important;
}

body {
  font-family: "Times New Roman", Times, serif;
  font-size: 11pt;
  margin: 0;
  padding: 20px;
}

h1 {
  font-size: 16pt !important;
  font-weight: bold;
  margin-top: 0;
  margin-bottom: 12px;
  page-break-before: always;
}

h1:first-of-type {
  page-break-before: avoid;
}

h2 {
  font-size: 14pt !important;
  font-weight: bold;
  margin-top: 16px;
  margin-bottom: 8px;
}

h3 {
  font-size: 12pt !important;
  font-weight: bold;
  margin-top: 12px;
  margin-bottom: 6px;
}

/* ABSOLUTE ZERO spacing for lists */
ul, ol {
  margin-top: 0 !important;
  margin-bottom: 0 !important;
  padding-top: 0 !important;
  padding-bottom: 0 !important;
  padding-left: 24px !important;
}

li {
  margin-top: 0 !important;
  margin-bottom: 0 !important;
  padding-top: 0 !important;
  padding-bottom: 0 !important;
  line-height: 100% !important;
}

p {
  margin-top: 0 !important;
  margin-bottom: 0 !important;
  line-height: 100% !important;
}

table { 
  border-collapse: collapse; 
  width: 100%; 
  margin: 6px 0;
  font-size: 11pt;
}

td, th { 
  border: 1px solid #000; 
  padding: 4px;
  font-family: "Times New Roman", Times, serif;
  line-height: 100% !important;
}

th {
  font-weight: bold;
  font-size: 11pt;
}
</style>
</head>
<body>
<div class="header">
<h1>Services Export</h1>
<p style="margin: 0 0 4px 0; line-height: 100%;">Generated: ${new Date().toLocaleString()}</p>
<p style="margin: 0 0 4px 0; line-height: 100%;">Total Records: ${records.length}</p>
<hr>
</div>`;

  for (let i = 0; i < records.length; i++) {
    const record = records[i];
    
    yield `<div style="margin: 0; padding: 0;">`;
    yield `<h2>${i + 1}. ${getRecordTitle(record)}</h2>`;
    yield renderRecord(record);
    yield `</div>`;
    
    if (i < records.length - 1) {
      yield '<div style="page-break-before: always; margin: 0; padding: 0;"></div>';
    }
    
    if (i > 0 && i % batchSize === 0 && global.gc) {
      global.gc();
    }
  }

  yield `<hr><p style="margin: 0; line-height: 100%;">End of Document - ${records.length} records</p>`;
  yield `</body></html>`;
}

function getRecordTitle(record) {
  return record['Service Name']?.replace(/<[^>]*>/g, '').trim() || 
         record['H1']?.replace(/<[^>]*>/g, '').trim() || 
         record['Unique Transaction ID']?.replace(/<[^>]*>/g, '').trim() || 
         'Untitled Record';
}

function renderRecord(record) {
  const chunks = [];
  const fieldOrder = [
    'Section', 'Department', 'Service Name', 'Unique Transaction ID', 
    'Main Service', 'Service Description', 'Main Service Description',
    'H1', 'Meta Title', 'Meta Description',
    'Target Group', 'Customer Segment', 'Eligible Categories',
    'Service Requirements', 'Fees', 'Payment Methods',
    'Output', 'Important to Know',
    'Service Time - Website / Website', 'Process - Website / Website',
    'Start Now Link', 'FAQs', 'Terms and Conditions',
    'Related Services', 'Channels - Website / Website'
  ];
  
  const allFields = new Set([...fieldOrder, ...Object.keys(record)]);
  
  for (const field of allFields) {
    if (!record.hasOwnProperty(field)) continue;
    
    const value = record[field];
    if (!value || value.toString().trim() === '') continue;
    
    chunks.push(`<h3>${field}</h3>`);
    chunks.push(processHtmlValue(value.toString()));
  }
  
  return chunks.join('\n');
}

function processHtmlValue(html) {
  if (!html) return '';

  let processed = html;

  // 1. Fix missing spaces around inline tags
  processed = processed
    .replace(/(\w)(<(strong|em|b|i|a)\b)/gi, '$1 $2')
    .replace(/(<\/(strong|em|b|i|a)>)(\w)/gi, '$1 $3');

  // 2. Force ZERO spacing for all paragraphs
  processed = processed.replace(
    /<p([^>]*)>/gi,
    '<p$1 style="margin: 0; padding: 0; line-height: 100%;">'
  );

  // 3. Force ABSOLUTE ZERO spacing for lists
  // Replace UL tags
  processed = processed.replace(
    /<ul([^>]*)>/gi,
    '<ul$1 style="margin: 0; padding: 0 0 0 24px; line-height: 100%;">'
  );

  // Replace OL tags
  processed = processed.replace(
    /<ol([^>]*)>/gi,
    '<ol$1 style="margin: 0; padding: 0 0 0 24px; line-height: 100%;">'
  );

  // Replace LI tags with inline styling
  processed = processed.replace(
    /<li([^>]*)>/gi,
    '<li$1 style="margin: 0; padding: 0; line-height: 100%;">'
  );

  // Wrap list item content in span with zero spacing
  processed = processed.replace(
    /<li[^>]*>([\s\S]*?)<\/li>/gi,
    (match, content) => {
      const trimmedContent = content.trim();
      if (!trimmedContent.startsWith('<p') && !trimmedContent.startsWith('<span') && !trimmedContent.startsWith('<div')) {
        return `<li style="margin: 0; padding: 0; line-height: 100%;"><span style="display: block; margin: 0; padding: 0; line-height: 100%;">${content}</span></li>`;
      }
      return match;
    }
  );

  // 4. Fix tables with zero line spacing
  if (processed.includes('<table')) {
    processed = processed
      .replace(/<table[^>]*>/g, '<table border="1" cellpadding="4" cellspacing="0" style="border-collapse: collapse; width: 100%; font-size: 11pt; font-family: \'Times New Roman\', Times, serif; line-height: 100%;">')
      .replace(/<td[^>]*>/g, '<td style="border: 1px solid #000; padding: 4px; font-size: 11pt; line-height: 100%;">')
      .replace(/<th[^>]*>/g, '<th style="border: 1px solid #000; padding: 4px; font-weight: bold; font-size: 11pt; line-height: 100%;">');
  }

  // 5. Apply zero spacing to ALL elements
  const tagsToStyle = ['div', 'span', 'strong', 'em', 'b', 'i', 'a', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'];
  
  tagsToStyle.forEach(tag => {
    const regex = new RegExp(`<${tag}([^>]*)>`, 'gi');
    processed = processed.replace(regex, (match, attributes) => {
      if (attributes.includes('style="')) {
        return match.replace('style="', 'style="margin: 0; padding: 0; line-height: 100%; ');
      } else {
        return `<${tag} style="margin: 0; padding: 0; line-height: 100%;"${attributes}>`;
      }
    });
  });

  return processed;
}

class MemoryTracker {
  constructor() {
    this.startTime = Date.now();
    this.startMem = process.memoryUsage();
    this.peakHeap = this.startMem.heapUsed;
    this.intervals = [];
  }

  startMonitoring(interval = 2000) {
    const intervalId = setInterval(() => {
      const current = process.memoryUsage().heapUsed;
      this.peakHeap = Math.max(this.peakHeap, current);
    }, interval);
    
    this.intervals.push(intervalId);
    return intervalId;
  }

  stop() {
    this.intervals.forEach(clearInterval);
  }

  getSummary() {
    const endMem = process.memoryUsage();
    const duration = (Date.now() - this.startTime) / 1000;

    return {
      duration,
      heapDelta: `${((endMem.heapUsed - this.startMem.heapUsed) / 1024 / 1024).toFixed(2)} MB`,
      peakHeap: `${(this.peakHeap / 1024 / 1024).toFixed(2)} MB`
    };
  }

  formatMemory(mem) {
    return {
      rss: `${(mem.rss / 1024 / 1024).toFixed(2)} MB`,
      heapUsed: `${(mem.heapUsed / 1024 / 1024).toFixed(2)} MB`
    };
  }
}

async function convertWithLibreOffice(inputPath, outputFormat, outputDir) {
  const startTime = Date.now();

await execAsync(`
  libreoffice --headless \
    --convert-to ${outputFormat} \
    --outdir "${outputDir}" \
    "${inputPath}"
`);

  const duration = (Date.now() - startTime) / 1000;
  console.log(`  ✓ ${outputFormat.toUpperCase()} conversion: ${duration.toFixed(1)}s`);
  
  return duration;
}

app.post("/export", async (req, res) => {
  const tracker = new MemoryTracker();
  tracker.startMonitoring(2000);
  
  const timestamp = Date.now();
  const tmpDir = "/app/tmp";
  const htmlPath = `${tmpDir}/export-${timestamp}.html`;
  const odtPath = `${tmpDir}/export-${timestamp}.odt`;
  const docxPath = `${tmpDir}/export-${timestamp}.docx`;
  
  if (!fs.existsSync(tmpDir)) {
    fs.mkdirSync(tmpDir, { recursive: true });
  }

  console.log('=== Export Started ===');

  try {
    // Load data
    const data = fs.readFileSync("./data2.json", "utf8");
    const records = JSON.parse(data);
    console.log(`Records: ${records.length}`);
    
    if (global.gc) global.gc();

    // Generate HTML
    const writeStream = fs.createWriteStream(htmlPath, { encoding: 'utf8' });
    const htmlGenerator = generateHtmlStream(records, 100);
    
    let chunkCount = 0;
    for await (const chunk of htmlGenerator) {
      writeStream.write(chunk);
      chunkCount++;
      
      if (records.length > 100 && chunkCount % 100 === 0) {
        const progress = Math.min(100, Math.round((chunkCount / (records.length * 2)) * 100));
        console.log(`  Progress: ${progress}%`);
      }
    }
    
    writeStream.end();
    await new Promise(resolve => writeStream.on('finish', resolve));
    
    const htmlSize = fs.statSync(htmlPath).size;
    console.log(`✓ HTML: ${(htmlSize / 1024 / 1024).toFixed(2)} MB`);

    // Convert
    await convertWithLibreOffice(htmlPath, 'odt', tmpDir);
    await convertWithLibreOffice(odtPath, 'docx', tmpDir);

    // Summary
    tracker.stop();
    const summary = tracker.getSummary();
    const docxSize = fs.statSync(docxPath).size;
    
    console.log(`\n✅ Completed in ${summary.duration.toFixed(1)}s`);
    console.log(`   Speed: ${(records.length / summary.duration).toFixed(1)} records/sec`);
    console.log(`   DOCX: ${(docxSize / 1024 / 1024).toFixed(2)} MB`);

    // Stream response
    const readStream = fs.createReadStream(docxPath);
    
    res.setHeader('Content-Disposition', 'attachment; filename="services-export.docx"');
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    res.setHeader('Content-Length', docxSize);
    
    await pipeline(readStream, res);
    
  } catch (err) {
    tracker.stop();
    console.error('❌ Error:', err.message);
    
    res.status(500).json({ 
      error: "Export failed", 
      message: err.message
    });
    
  } finally {
    // Cleanup
    [htmlPath, odtPath, docxPath].forEach(path => {
      if (fs.existsSync(path)) {
        try { fs.unlinkSync(path); } catch {}
      }
    });
    
    await cleanupLibreOffice();
    console.log('=== Cleanup Complete ===\n');
  }
});

app.get("/health", (req, res) => {
  const mem = process.memoryUsage();
  res.json({
    status: "ok",
    memory: {
      rss: `${(mem.rss / 1024 / 1024).toFixed(2)} MB`,
      heap: `${(mem.heapUsed / 1024 / 1024).toFixed(2)} MB`
    },
    uptime: `${(process.uptime() / 60).toFixed(1)} min`
  });
});

process.on('SIGTERM', cleanupLibreOffice);
process.on('SIGINT', cleanupLibreOffice);

app.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT}`);
  const mem = process.memoryUsage();
  console.log(`💾 Initial memory: ${(mem.rss / 1024 / 1024).toFixed(2)} MB`);
});