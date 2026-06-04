const express = require('express');
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const pdfParse = require('pdf-parse');

const app = express();
const PORT = 3000;

const UPLOADS_DIR = path.join(__dirname, 'uploads');
const DATA_DIR = path.join(__dirname, 'data');
const USERS_FILE = path.join(DATA_DIR, 'users.json');

// Ensure folders / files exist
if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(USERS_FILE)) fs.writeFileSync(USERS_FILE, '[]', 'utf8');

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Multer storage: save PDFs to uploads/
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOADS_DIR),
  filename: (req, file, cb) => {
    const safe = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
    cb(null, `${Date.now()}-${safe}`);
  }
});

// Reject non-PDF uploads on the backend too
const fileFilter = (req, file, cb) => {
  const isPdf =
    file.mimetype === 'application/pdf' &&
    path.extname(file.originalname).toLowerCase() === '.pdf';
  if (!isPdf) return cb(new Error('ONLY_PDF_ALLOWED'));
  cb(null, true);
};

const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: 10 * 1024 * 1024 } // 10 MB
});

// ---- Real CV extraction from the PDF text ----
// Keyword-based heuristics. Not perfect, but grounded in the actual file
// contents. The user reviews and edits everything before confirming.

// Each entry: [display label, regex to detect it in the text]
const TECHNOLOGIES = [
  ['Python', /\bpython\b/i],
  ['TypeScript', /\btypescript\b/i],
  ['JavaScript', /\bjavascript\b/i],
  ['Java', /\bjava\b(?!script)/i],
  ['C++', /\bc\+\+/i],
  ['C#', /\bc#/i],
  ['C', /(?:^|[\s,(])C(?=[\s,.)]|$)/],
  ['Go', /\b(?:golang|go)\b/i],
  ['Rust', /\brust\b/i],
  ['Ruby', /\bruby\b/i],
  ['PHP', /\bphp\b/i],
  ['Kotlin', /\bkotlin\b/i],
  ['Swift', /\bswift\b/i],
  ['SQL', /\bsql\b/i],
  ['HTML', /\bhtml\b/i],
  ['CSS', /\bcss\b/i],
  ['React', /\breact\b/i],
  ['Angular', /\bangular\b/i],
  ['Vue', /\bvue(?:\.js)?\b/i],
  ['Node.js', /\bnode(?:\.js| js)\b/i],
  ['Express', /\bexpress(?:\.js)?\b/i],
  ['Django', /\bdjango\b/i],
  ['Flask', /\bflask\b/i],
  ['Spring', /\bspring\b/i],
  ['.NET', /\.net\b/i],
  ['TensorFlow', /\btensorflow\b/i],
  ['PyTorch', /\bpytorch\b/i],
  ['Pandas', /\bpandas\b/i],
  ['NumPy', /\bnumpy\b/i],
  ['Git', /\bgit\b/i],
  ['Linux', /\blinux\b/i],
  ['Docker', /\bdocker\b/i],
  ['Kubernetes', /\b(?:kubernetes|k8s)\b/i],
  ['AWS', /\baws\b/i],
  ['Azure', /\bazure\b/i],
  ['GCP', /\b(?:gcp|google cloud)\b/i],
  ['PostgreSQL', /\b(?:postgresql|postgres)\b/i],
  ['MySQL', /\bmysql\b/i],
  ['MongoDB', /\bmongodb\b/i],
  ['Redis', /\bredis\b/i],
  ['GraphQL', /\bgraphql\b/i],
  ['REST', /\brest(?:ful)?\b/i],
  ['Cursor', /\bcursor\b/i],
  ['LLM APIs', /\bllm\b/i],
  ['Claude Code', /\bclaude code\b/i],
  ['Google Gemini', /\bgemini\b/i],
  ['SMTP', /\bsmtp\b/i],
  ['IMAP', /\bimap\b/i]
];

const SKILLS = [
  ['OOP', /\b(?:oop|object[- ]oriented)\b/i],
  ['Client-Server Architecture', /client[- ]server/i],
  ['Multi-threading', /multi[- ]?threading/i],
  ['Memory Management', /memory management/i],
  ['Data Structures', /data structures/i],
  ['Algorithms', /\balgorithms?\b/i],
  ['System Design', /system design/i],
  ['Communication', /communication/i],
  ['Problem Solving', /(?:problem[- ]solving|solving complex problems)/i],
  ['Teamwork', /\bteam ?work\b/i],
  ['Leadership', /\bleader(?:ship)?\b/i],
  ['Self-learning', /\b(?:autodidact|self[- ]learn)/i],
  ['Works under pressure', /under pressure/i]
];

const ROLES = [
  ['Software Engineer', /software engineer(?:ing)?/i],
  ['Software Developer', /software develop(?:er|ment)/i],
  ['Full Stack Developer', /full[- ]stack/i],
  ['Backend Developer', /back[- ]?end/i],
  ['Frontend Developer', /front[- ]?end/i],
  ['Data Scientist', /data scien(?:tist|ce)/i],
  ['Data Analyst', /data analyst/i],
  ['Data Engineer', /data engineer/i],
  ['Machine Learning Engineer', /machine learning|\bml engineer/i],
  ['DevOps Engineer', /devops/i],
  ['QA Engineer', /\bqa\b|quality assurance/i],
  ['Security Engineer', /\b(?:security engineer|cyber|red team)\b/i],
  ['Mobile Developer', /\b(?:android|ios|mobile) develop/i],
  ['Algorithm Developer', /algorithm develop/i]
];

const JOB_TYPES = [
  ['Full-time', /full[- ]time/i],
  ['Part-time', /part[- ]time/i],
  ['Student', /\bstudent\b/i],
  ['Internship', /\b(?:internship|intern)\b/i],
  ['Contract', /\bcontract\b/i],
  ['Freelance', /\bfreelance\b/i],
  ['Hybrid', /\bhybrid\b/i],
  ['Remote', /\bremote\b/i],
  ['On-site', /on[- ]site/i]
];

function matchLabels(text, dict) {
  const found = [];
  for (const [label, re] of dict) {
    if (re.test(text)) found.push(label);
  }
  return found;
}

function extractYears(text) {
  const patterns = [
    /(\d+)\s*\+?\s*years?\s+of\s+(?:experience|professional experience)/i,
    /(?:experience|exp)[:\s]+(\d+)\s*\+?\s*years?/i,
    /(\d+)\s*\+\s*years?\b/i
  ];
  let max = 0;
  for (const re of patterns) {
    const m = text.match(re);
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return max;
}

function extractInstitutions(text) {
  // Words that are not part of an institution name but may sit right before it
  const STOP = new Set([
    'education', 'experience', 'projects', 'project', 'skills', 'skill',
    'languages', 'language', 'summary', 'profile', 'incoming', 'student',
    'students', 'expected', 'minor', 'the', 'a', 'an', 'at', 'of', 'in',
    'and', 'negev', 'year', 'third', 'second', 'first', 'fourth'
  ]);
  // Capitalized name tokens (up to 3) immediately preceding the institution keyword
  const re =
    /([A-Z][A-Za-z'’.\-]*(?:[ ][A-Z][A-Za-z'’.\-]*){0,3})\s+(University|College|Institute of Technology|Polytechnic|Academic College)\b/g;
  const out = new Map(); // lowercase key -> display value
  let m;
  while ((m = re.exec(text)) !== null) {
    let tokens = m[1].split(/\s+/);
    while (tokens.length && STOP.has(tokens[0].toLowerCase())) tokens.shift();
    if (!tokens.length) continue;
    const inst = `${tokens.join(' ')} ${m[2]}`.replace(/\s+/g, ' ').trim();
    const key = inst.toLowerCase();
    if (inst.length <= 70 && !out.has(key)) out.set(key, inst);
  }
  return [...out.values()];
}

function extractCvFromText(text) {
  const clean = (text || '').replace(/ /g, ' ');
  return {
    yearsOfExperience: extractYears(clean),
    educationInstitution: extractInstitutions(clean).join(' | '),
    roles: matchLabels(clean, ROLES),
    skills: matchLabels(clean, SKILLS),
    technologies: matchLabels(clean, TECHNOLOGIES),
    preferredJobTypes: matchLabels(clean, JOB_TYPES)
  };
}

function readUsers() {
  try {
    return JSON.parse(fs.readFileSync(USERS_FILE, 'utf8') || '[]');
  } catch {
    return [];
  }
}

function writeUsers(users) {
  fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2), 'utf8');
}

// Upload endpoint
app.post('/api/upload', (req, res) => {
  upload.single('cv')(req, res, async (err) => {
    if (err) {
      if (err.message === 'ONLY_PDF_ALLOWED') {
        return res.status(400).json({ error: 'Only PDF files are allowed.' });
      }
      return res.status(400).json({ error: err.message });
    }

    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded.' });
    }

    const { email, loginEmail } = req.body;
    if (!loginEmail) {
      return res.status(401).json({ error: 'Please log in before submitting.' });
    }
    if (!email) {
      return res.status(400).json({ error: 'Email is required.' });
    }

    // Read the actual PDF text and extract fields from it
    let metadata;
    try {
      const dataBuffer = fs.readFileSync(req.file.path);
      const parsed = await pdfParse(dataBuffer);
      metadata = extractCvFromText(parsed.text);
    } catch (e) {
      console.error('PDF parse failed:', e.message);
      // Fall back to empty fields the user can fill in manually
      metadata = {
        yearsOfExperience: 0,
        educationInstitution: '',
        roles: [],
        skills: [],
        technologies: [],
        preferredJobTypes: []
      };
    }

    const record = {
      email,
      loginEmail,
      fileName: req.file.filename,
      originalName: req.file.originalname,
      uploadDate: new Date().toISOString(),
      cvMetadata: metadata
    };

    const users = readUsers();
    users.push(record);
    writeUsers(users);

    res.json({
      message: 'Upload successful',
      fileName: req.file.filename,
      extracted: metadata
    });
  });
});

// Confirm / save edited fields
app.post('/api/confirm', (req, res) => {
  const { loginEmail, fileName, extracted } = req.body;
  if (!loginEmail || !fileName) {
    return res.status(400).json({ error: 'Missing loginEmail or fileName.' });
  }

  const users = readUsers();
  const idx = users.findIndex(
    (u) => u.loginEmail === loginEmail && u.fileName === fileName
  );
  if (idx === -1) {
    return res.status(404).json({ error: 'Record not found.' });
  }

  users[idx].cvMetadata = extracted;
  users[idx].confirmedAt = new Date().toISOString();
  writeUsers(users);

  res.json({ message: 'CV fields confirmed and saved.' });
});

app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
