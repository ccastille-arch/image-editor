const express = require('express');
const multer = require('multer');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');
const rateLimit = require('express-rate-limit');

const app = express();
const PORT = process.env.PORT || 3000;

// Ensure uploads directory exists
const UPLOADS_DIR = path.join(__dirname, 'uploads');
if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });

// Analytics data file
const ANALYTICS_FILE = path.join(__dirname, 'analytics.json');
function loadAnalytics() {
  try {
    if (fs.existsSync(ANALYTICS_FILE)) return JSON.parse(fs.readFileSync(ANALYTICS_FILE, 'utf8'));
  } catch {}
  return { uploads: 0, downloads: 0, edits: 0, filterUsage: {}, dailyActivity: {}, recentUploads: [] };
}
function saveAnalytics(data) {
  try { fs.writeFileSync(ANALYTICS_FILE, JSON.stringify(data, null, 2)); } catch {}
}
function trackEvent(type, meta = {}) {
  const data = loadAnalytics();
  const today = new Date().toISOString().split('T')[0];
  if (!data.dailyActivity[today]) data.dailyActivity[today] = { uploads: 0, downloads: 0, edits: 0 };
  if (type === 'upload') {
    data.uploads++;
    data.dailyActivity[today].uploads++;
    data.recentUploads.unshift({ file: meta.file, size: meta.size, time: new Date().toISOString() });
    if (data.recentUploads.length > 50) data.recentUploads = data.recentUploads.slice(0, 50);
  } else if (type === 'download') {
    data.downloads++;
    data.dailyActivity[today].downloads++;
  } else if (type === 'edit') {
    data.edits++;
    data.dailyActivity[today].edits++;
    if (meta.filter) {
      data.filterUsage[meta.filter] = (data.filterUsage[meta.filter] || 0) + 1;
    }
  }
  saveAnalytics(data);
}

// Rate limiting
const uploadLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 100 });

// Middleware
app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// Multer config
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOADS_DIR),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${uuidv4()}${ext}`);
  }
});
const fileFilter = (req, file, cb) => {
  const allowed = /jpeg|jpg|png|webp|gif|bmp|tiff/;
  if (allowed.test(path.extname(file.originalname).toLowerCase()) && allowed.test(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error('Only image files are allowed'));
  }
};
const upload = multer({ storage, fileFilter, limits: { fileSize: 50 * 1024 * 1024 } });

// Upload endpoint
app.post('/api/upload', uploadLimiter, upload.array('images', 20), (req, res) => {
  if (!req.files || req.files.length === 0) {
    return res.status(400).json({ error: 'No files uploaded' });
  }
  const files = req.files.map(f => {
    trackEvent('upload', { file: f.originalname, size: f.size });
    return {
      id: path.basename(f.filename, path.extname(f.filename)),
      filename: f.filename,
      originalName: f.originalname,
      size: f.size,
      url: `/uploads/${f.filename}`
    };
  });
  res.json({ success: true, files });
});

// Serve uploaded files
app.use('/uploads', express.static(UPLOADS_DIR));

// Track download
app.post('/api/track/download', (req, res) => {
  trackEvent('download');
  res.json({ ok: true });
});

// Track edit
app.post('/api/track/edit', (req, res) => {
  const { filter } = req.body;
  trackEvent('edit', { filter });
  res.json({ ok: true });
});

// Analytics endpoint
app.get('/api/analytics', (req, res) => {
  const data = loadAnalytics();
  // Build last 14 days
  const days = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const key = d.toISOString().split('T')[0];
    days.push({ date: key, ...(data.dailyActivity[key] || { uploads: 0, downloads: 0, edits: 0 }) });
  }
  res.json({ ...data, last14Days: days });
});

// Delete uploaded file
app.delete('/api/upload/:filename', (req, res) => {
  const filename = path.basename(req.params.filename);
  const filepath = path.join(UPLOADS_DIR, filename);
  if (fs.existsSync(filepath)) {
    fs.unlinkSync(filepath);
    res.json({ success: true });
  } else {
    res.status(404).json({ error: 'File not found' });
  }
});

// Sample images endpoint
app.get('/api/samples', (req, res) => {
  const samplesDir = path.join(__dirname, 'public', 'samples');
  if (!fs.existsSync(samplesDir)) return res.json({ samples: [] });
  const files = fs.readdirSync(samplesDir)
    .filter(f => /\.(jpg|jpeg|png|webp)$/i.test(f))
    .map(f => ({ name: f, url: `/samples/${f}` }));
  res.json({ samples: files });
});

// Error handler
app.use((err, req, res, next) => {
  console.error(err.message);
  res.status(err.status || 500).json({ error: err.message || 'Server error' });
});

app.listen(PORT, () => {
  console.log(`ImageEditor running on port ${PORT}`);
});
