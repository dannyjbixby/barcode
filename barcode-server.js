const express = require('express');
const Airtable = require('airtable');
const puppeteer = require('puppeteer');
const bwipjs = require('bwip-js');
require('dotenv').config();

const app = express();
app.use(express.json());

const PORT = process.env.BARCODE_SERVER_PORT || 3001;

class BarcodeServer {
  constructor() {
    this.browser = null;
  }

  async initialize() {
    try {
      this.browser = await puppeteer.launch({ 
        headless: true,
        args: ['--no-sandbox', '--disable-setuid-sandbox']
      });
      console.log('Browser initialized for barcode server');
    } catch (error) {
      console.error(`Failed to initialize browser: ${error.message}`);
      throw error;
    }
  }

  async generateBarcode(text, barcodeType = 'code128') {
    try {
      const png = await bwipjs.toBuffer({
        bcid: barcodeType,
        text: text,
        scale: 3,
        height: 10,
        includetext: false,
        textxalign: 'center'
      });
      return `data:image/png;base64,${png.toString('base64')}`;
    } catch (error) {
      console.error(`Error generating barcode: ${error.message}`);
      throw error;
    }
  }

  async generatePDF(html, width = 400, height = 300) {
    let page = null;
    try {
      if (!this.browser) {
        await this.initialize();
      }

      page = await this.browser.newPage();
      await page.setViewport({ width, height, deviceScaleFactor: 3 });
      await page.setContent(html, { waitUntil: 'networkidle0' });
      
      const physicalWidth = `${width/96}in`;
      const physicalHeight = `${height/96}in`;
      
      const pdf = await page.pdf({
        width: physicalWidth,
        height: physicalHeight,
        printBackground: true,
        margin: { top: 0, right: 0, bottom: 0, left: 0 }
      });
      
      return pdf;
    } catch (error) {
      console.error(`Error generating PDF: ${error.message}`);
      throw error;
    } finally {
      if (page) {
        await page.close();
      }
    }
  }

  async processCustomLabel(config) {
    try {
      const { baseId, tableName, recordId, fields, labelSize, apiKey } = config;
      
      // Connect to the specified Airtable base
      const base = new Airtable({ apiKey: apiKey || process.env.AIRTABLE_API_KEY }).base(baseId);
      const record = await base(tableName).find(recordId);
      const recordFields = record.fields;
      
      // Extract field values
      const barcodeText = recordFields[fields.barcode] || '';
      const displayText = recordFields[fields.text] || '';
      
      if (!barcodeText) {
        throw new Error(`Barcode field '${fields.barcode}' is empty or not found`);
      }
      
      // Generate barcode
      const barcodeDataUrl = await this.generateBarcode(barcodeText);
      
      // Create label HTML based on size
      const labelHTML = this.createLabelTemplate(barcodeDataUrl, barcodeText, displayText, labelSize);
      
      // Generate PDF
      const pdfBuffer = await this.generatePDF(labelHTML, labelSize.width, labelSize.height);
      
      return {
        success: true,
        pdf: pdfBuffer,
        barcodeText: barcodeText,
        displayText: displayText
      };
      
    } catch (error) {
      console.error(`Error processing custom label: ${error.message}`);
      throw error;
    }
  }

  createLabelTemplate(barcodeDataUrl, barcodeText, displayText, labelSize) {
    const widthInches = labelSize.width / 96;
    const heightInches = labelSize.height / 96;
    
    // Truncate description to 2 lines max (approximately 60 characters per line for landscape)
    const truncatedText = this.truncateTextToLines(displayText, 2, 60);
    
    return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8"/>
  <style>
    @page { size: ${widthInches}in ${heightInches}in; margin: 0; }
    html, body { margin: 0; padding: 0; }
    body { 
      font-family: Arial, sans-serif; 
      -webkit-print-color-adjust: exact;
      width: ${widthInches}in;
      height: ${heightInches}in;
      display: grid;
      grid-template-columns: 1fr;
      grid-template-rows: 66% 34%;
      gap: 0.05in;
      padding: 0.05in;
      box-sizing: border-box;
    }
    .barcode-section {
      display: flex;
      flex-direction: column;
      justify-content: center;
      align-items: center;
      padding: 0.02in 0.15in;
    }
    .barcode-container {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 100%;
      height: 0.6in;
      padding: 0 0.1in;
    }
    .barcode-img {
      max-width: 100%;
      max-height: 100%;
      object-fit: contain;
    }
    .barcode-text {
      font-size: 7pt;
      font-family: monospace;
      margin-top: 0.02in;
      text-align: center;
    }
    .text-section {
      display: flex;
      flex-direction: column;
      justify-content: center;
      align-items: center;
      padding: 0.02in;
      text-align: center;
    }
    .display-text {
      font-size: 8pt;
      font-weight: bold;
      line-height: 1.1;
      word-wrap: break-word;
      overflow: hidden;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      max-width: 100%;
      text-align: center;
    }
  </style>
</head>
<body>
  <div class="barcode-section">
    <div class="barcode-container">
      <img src="${barcodeDataUrl}" class="barcode-img" alt="Barcode: ${barcodeText}">
    </div>
    <div class="barcode-text">${barcodeText}</div>
  </div>
  <div class="text-section">
    <div class="display-text">${truncatedText}</div>
  </div>
</body>
</html>`;
  }

  truncateTextToLines(text, maxLines, charsPerLine) {
    if (!text) return '';
    
    const words = text.split(' ');
    const lines = [];
    let currentLine = '';
    
    for (const word of words) {
      const testLine = currentLine ? `${currentLine} ${word}` : word;
      
      if (testLine.length <= charsPerLine) {
        currentLine = testLine;
      } else {
        if (currentLine) {
          lines.push(currentLine);
          currentLine = word;
        } else {
          // Word is longer than line, truncate it
          lines.push(word.substring(0, charsPerLine - 3) + '...');
          currentLine = '';
        }
        
        if (lines.length >= maxLines) {
          break;
        }
      }
    }
    
    if (currentLine && lines.length < maxLines) {
      lines.push(currentLine);
    }
    
    // If we have more text than fits, add ellipsis to last line
    if (lines.length === maxLines && (currentLine || words.length > lines.join(' ').split(' ').length)) {
      const lastLine = lines[lines.length - 1];
      if (lastLine.length > charsPerLine - 3) {
        lines[lines.length - 1] = lastLine.substring(0, charsPerLine - 3) + '...';
      } else {
        lines[lines.length - 1] = lastLine + '...';
      }
    }
    
    return lines.join('<br>');
  }

  async shutdown() {
    if (this.browser) {
      await this.browser.close();
      console.log('Browser closed');
    }
  }
}

const barcodeServer = new BarcodeServer();

// Main endpoint for generating barcode labels
app.post('/generate-barcode-label', async (req, res) => {
  try {
    const config = req.body;
    
    // Validate required fields
    if (!config.baseId || !config.tableName || !config.recordId) {
      return res.status(400).json({ 
        error: 'Missing required fields: baseId, tableName, recordId' 
      });
    }
    
    if (!config.fields || !config.fields.barcode) {
      return res.status(400).json({ 
        error: 'Missing barcode field specification' 
      });
    }
    
    // Set default label size if not specified (2.25" x 1.25" landscape)
    if (!config.labelSize) {
      config.labelSize = { width: 216, height: 120 }; // 2.25" x 1.25" at 96 DPI
    }
    
    const result = await barcodeServer.processCustomLabel(config);
    
    // Return PDF as base64 for download
    res.json({
      success: true,
      message: 'Barcode label generated successfully',
      pdf: result.pdf.toString('base64'),
      barcodeText: result.barcodeText,
      displayText: result.displayText
    });
    
  } catch (error) {
    console.error(`API Error: ${error.message}`);
    res.status(500).json({ error: error.message });
  }
});

// Endpoint to generate and download PDF directly
app.post('/download-barcode-label', async (req, res) => {
  try {
    const config = req.body;
    const result = await barcodeServer.processCustomLabel(config);
    
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="barcode-${result.barcodeText}.pdf"`);
    res.send(result.pdf);
    
  } catch (error) {
    console.error(`API Error: ${error.message}`);
    res.status(500).json({ error: error.message });
  }
});

// Simple test endpoint
app.get('/test-barcode', async (req, res) => {
  try {
    const testConfig = {
      baseId: 'test',
      tableName: 'test',
      recordId: 'test',
      fields: { barcode: 'TEST123456789', text: 'Test Product with a Very Long Description That Should Truncate After Two Lines' },
      labelSize: { width: 216, height: 120 }
    };
    
    // Mock record data for testing
    const barcodeDataUrl = await barcodeServer.generateBarcode('TEST123456789');
    const labelHTML = barcodeServer.createLabelTemplate(barcodeDataUrl, 'TEST123456789', 'Test Product with a Very Long Description That Should Truncate After Two Lines', { width: 216, height: 120 });
    const pdfBuffer = await barcodeServer.generatePDF(labelHTML, 216, 120);
    
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="test-barcode.pdf"');
    res.send(pdfBuffer);
    
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET endpoint for URL-based barcode generation (for Airtable button fields)
app.get('/download-barcode-label', async (req, res) => {
  try {
    const { baseId, tableName, recordId, barcodeField, textField, apiKey } = req.query;
    
    if (!baseId || !tableName || !recordId || !barcodeField) {
      return res.status(400).send('Missing required parameters: baseId, tableName, recordId, barcodeField');
    }
    
    const config = {
      baseId: baseId,
      tableName: tableName,
      recordId: recordId,
      fields: {
        barcode: barcodeField,
        text: textField || 'Description'
      },
      labelSize: { width: 216, height: 120 }, // 2.25" x 1.25"
      apiKey: apiKey || process.env.AIRTABLE_API_KEY
    };
    
    const result = await barcodeServer.processCustomLabel(config);
    
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="barcode-${result.barcodeText}.pdf"`);
    res.send(result.pdf);
    
  } catch (error) {
    console.error(`GET API Error: ${error.message}`);
    res.status(500).send(`Error: ${error.message}`);
  }
});

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'OK', service: 'Barcode Generator', timestamp: new Date().toISOString() });
});

// Simple dashboard
app.get('/', (req, res) => {
  res.send(`
    <!DOCTYPE html>
    <html>
    <head>
      <title>Barcode Label Generator</title>
      <style>
        body { font-family: Arial, sans-serif; margin: 40px; background: #f5f5f5; }
        .container { max-width: 800px; margin: 0 auto; background: white; padding: 30px; border-radius: 8px; }
        h1 { color: #333; }
        .endpoint { background: #e9ecef; padding: 15px; margin: 10px 0; border-radius: 5px; }
        .method { background: #007bff; color: white; padding: 3px 8px; border-radius: 3px; font-size: 12px; }
        pre { background: #f8f9fa; padding: 10px; border-radius: 5px; overflow-x: auto; }
        button { background: #007bff; color: white; padding: 10px 15px; border: none; border-radius: 5px; cursor: pointer; }
        button:hover { background: #0056b3; }
      </style>
    </head>
    <body>
      <div class="container">
        <h1>🏷️ Barcode Label Generator API</h1>
        <p>Simple Express server for generating barcode labels from Airtable data</p>
        
        <h2>Available Endpoints:</h2>
        
        <div class="endpoint">
          <span class="method">POST</span> <strong>/generate-barcode-label</strong>
          <p>Generate barcode label and return PDF as base64</p>
        </div>
        
        <div class="endpoint">
          <span class="method">POST</span> <strong>/download-barcode-label</strong>
          <p>Generate barcode label and download PDF directly</p>
        </div>
        
        <div class="endpoint">
          <span class="method">GET</span> <strong>/test-barcode</strong>
          <p>Generate a test barcode label (no Airtable connection needed)</p>
        </div>
        
        <h2>Example Request:</h2>
        <pre>{
  "baseId": "appXXXXXXXXXXXXXX",
  "tableName": "Products",
  "recordId": "recXXXXXXXXXXXXXX",
  "fields": {
    "barcode": "Product Code",
    "text": "Product Name"
  },
  "labelSize": {
    "width": 192,
    "height": 96
  },
  "apiKey": "keyXXXXXXXXXXXXXX"
}</pre>
        
        <h2>Test the API:</h2>
        <button onclick="testBarcode()">Download Test Barcode</button>
        
        <script>
          function testBarcode() {
            window.open('/test-barcode', '_blank');
          }
        </script>
      </div>
    </body>
    </html>
  `);
});

// Graceful shutdown
process.on('SIGINT', async () => {
  console.log('Shutting down barcode server...');
  await barcodeServer.shutdown();
  process.exit(0);
});

async function startServer() {
  try {
    await barcodeServer.initialize();
    
    app.listen(PORT, () => {
      console.log(`Barcode server running on port ${PORT}`);
      console.log(`Dashboard: http://localhost:${PORT}`);
      console.log(`Health check: http://localhost:${PORT}/health`);
      console.log(`Test barcode: http://localhost:${PORT}/test-barcode`);
    });
    
  } catch (error) {
    console.error(`Failed to start server: ${error.message}`);
    process.exit(1);
  }
}

startServer();