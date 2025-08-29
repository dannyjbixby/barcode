# Barcode Label Generator Server

A simple Express server that generates barcode labels from Airtable data using any base, table, and fields.

## Features

- Generate barcodes from any Airtable base/table
- Customizable label sizes
- PDF output with high-quality barcodes
- Simple API endpoints
- Built-in test functionality

## Setup

1. **Install dependencies** (uses same packages as main server):
   ```bash
   npm install express airtable puppeteer bwip-js dotenv
   ```

2. **Configure environment** (optional - can pass API key in requests):
   ```bash
   # Add to your .env file
   AIRTABLE_API_KEY=your_airtable_api_key
   BARCODE_SERVER_PORT=3001
   ```

3. **Start the server**:
   ```bash
   node barcode-server.js
   ```

## Usage

### API Endpoints

#### POST `/generate-barcode-label`
Generates a barcode label and returns PDF as base64.

#### POST `/download-barcode-label`
Generates a barcode label and downloads PDF directly.

#### GET `/test-barcode`
Downloads a test barcode (no Airtable needed).

### Request Format

```json
{
  "baseId": "appXXXXXXXXXXXXXX",
  "tableName": "Your Table Name",
  "recordId": "recXXXXXXXXXXXXXX",
  "fields": {
    "barcode": "Field Name for Barcode Data",
    "text": "Field Name for Display Text"
  },
  "labelSize": {
    "width": 192,
    "height": 96
  },
  "apiKey": "keyXXXXXXXXXXXXXX"
}
```

### Label Sizes (width x height in pixels at 96 DPI)

- **2.25" x 1.25"**: `{ "width": 216, "height": 120 }` (default - landscape)
- **1" x 0.5"**: `{ "width": 96, "height": 48 }`
- **2" x 1"**: `{ "width": 192, "height": 96 }`
- **3" x 2"**: `{ "width": 288, "height": 192 }`
- **4" x 3"**: `{ "width": 384, "height": 288 }`

## Airtable Integration

### Option 1: Airtable Automation Script

Create an Airtable automation with a "Run script" action:

```javascript
// Airtable automation script
let config = input.config();
let record = config.record;

let response = await fetch('http://your-server-ip:3001/download-barcode-label', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    baseId: 'appXXXXXXXXXXXXXX',
    tableName: 'Products',
    recordId: record.id,
    fields: {
      barcode: 'WFS GTIN',      // Uses WFS GTIN field for barcode
      text: 'Description'       // Uses Description field (auto-truncated to 2 lines)
    },
    labelSize: { width: 216, height: 120 }, // 2.25" x 1.25" landscape
    apiKey: 'keyXXXXXXXXXXXXXX'
  })
});

console.log('Barcode generated!');
```

### Option 2: Button Field with Formula

Create a formula field for a button URL:

```
CONCATENATE(
  'http://your-server-ip:3001/download-barcode-label?',
  'baseId=appXXXXXXXXXXXXXX',
  '&tableName=Products',
  '&recordId=', RECORD_ID(),
  '&barcodeField=WFS GTIN',
  '&textField=Description'
)
```

### Option 3: Direct API Call

Use any HTTP client to call the API:

```bash
curl -X POST http://localhost:3001/download-barcode-label \
  -H "Content-Type: application/json" \
  -d '{
    "baseId": "appXXXXXXXXXXXXXX",
    "tableName": "Products", 
    "recordId": "recXXXXXXXXXXXXXX",
    "fields": {
      "barcode": "WFS GTIN",
      "text": "Description" 
    }
  }' \
  --output barcode.pdf
```

## Examples

### WFS GTIN Label (Default Configuration)
```json
{
  "baseId": "app1234567890ABCD",
  "tableName": "Products",
  "recordId": "rec1234567890ABCD",
  "fields": {
    "barcode": "WFS GTIN",
    "text": "Description"
  }
}
```

### Asset Tag Label
```json
{
  "baseId": "app1234567890ABCD", 
  "tableName": "Assets",
  "recordId": "rec1234567890ABCD",
  "fields": {
    "barcode": "Asset ID",
    "text": "Asset Description"
  },
  "labelSize": { "width": 288, "height": 96 }
}
```

## Testing

1. Visit `http://localhost:3001` for the dashboard
2. Click "Download Test Barcode" to test without Airtable
3. Use `/test-barcode` endpoint to verify server functionality

## Troubleshooting

- **Server won't start**: Check if port 3001 is available
- **Barcode generation fails**: Ensure barcode field contains valid text
- **Airtable connection fails**: Verify API key and base/table names
- **PDF issues**: Check that Puppeteer can launch (may need `--no-sandbox` flag)

## Security Notes

- API key can be passed in request body or environment variable
- Server should be run on internal network only
- Consider adding authentication for production use