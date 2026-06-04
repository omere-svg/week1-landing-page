const express = require('express');
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const pdfParse = require('pdf-parse');
const mammoth = require('mammoth');

const app = express();
const PORT = process.env.PORT || 3000;

const ROOT_DIR = __dirname;
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const UPLOAD_DIR = path.join(ROOT_DIR, 'uploads');
const USERS_FILE = path.join(DATA_DIR, 'users.json');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

if (!fs.existsSync(USERS_FILE)) {
  fs.writeFileSync(USERS_FILE, '[]', 'utf8');
}

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(express.static(PUBLIC_DIR));

function safeFilename(name) {
  return String(name || 'cv')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 120) || 'cv';
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const random = crypto.randomBytes(6).toString('hex');
    const original = safeFilename(file.originalname);
    cb(null, `${Date.now()}-${random}-${original}`);
  }
});

const allowedExtensions = new Set(['.pdf', '.docx', '.txt', '.md']);

const upload = multer({
  storage,
  limits: {
    fileSize: 8 * 1024 * 1024,
    files: 1
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();

    if (!allowedExtensions.has(ext)) {
      return cb(new Error('Only PDF, DOCX, TXT, and MD files are supported.'));
    }

    cb(null, true);
  }
});

function readUsers() {
  try {
    return JSON.parse(fs.readFileSync(USERS_FILE, 'utf8'));
  } catch (error) {
    console.error('Failed to read users.json:', error);
    return [];
  }
}

function writeUsers(users) {
  fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2), 'utf8');
}

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function normalizePhone(phone) {
  return String(phone || '').trim();
}

function validateEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function validatePhone(phone) {
  return /^[+]?[-\d\s()]{7,20}$/.test(phone);
}

function validateAuthProvider(provider) {
  return ['google', 'apple'].includes(provider);
}

function getOrCreateUser({ email, phone }) {
  const users = readUsers();
  const now = new Date().toISOString();

  let user = users.find((item) => item.email === email);

  if (!user) {
    user = {
      id: crypto.randomUUID(),
      email,
      phone,
      telegramTarget: phone,
      auth: {
        isLoggedIn: false,
        provider: null,
        loggedInAt: null
      },
      createdAt: now,
      updatedAt: now,
      cv: null
    };
    users.push(user);
  } else {
    user.phone = phone;
    user.telegramTarget = phone;
    user.updatedAt = now;

    if (!user.auth) {
      user.auth = { isLoggedIn: false, provider: null, loggedInAt: null };
    }
  }

  return { users, user };
}

async function extractTextFromFile(filePath, originalName) {
  const ext = path.extname(originalName || filePath).toLowerCase();

  if (ext === '.pdf') {
    const buffer = fs.readFileSync(filePath);
    const parsed = await pdfParse(buffer);
    return parsed.text || '';
  }

  if (ext === '.docx') {
    const result = await mammoth.extractRawText({ path: filePath });
    return result.value || '';
  }

  if (ext === '.txt' || ext === '.md') {
    return fs.readFileSync(filePath, 'utf8');
  }

  return '';
}

const skillTerms = [
  'JavaScript', 'TypeScript', 'Node.js', 'Express', 'React', 'Angular', 'Vue', 'Next.js',
  'HTML', 'CSS', 'Python', 'Django', 'Flask', 'Java', 'Spring', 'C#', '.NET', 'Go',
  'Golang', 'Rust', 'Ruby', 'Rails', 'PHP', 'Laravel', 'SQL', 'PostgreSQL', 'MySQL',
  'MongoDB', 'Redis', 'Elasticsearch', 'AWS', 'Azure', 'GCP', 'Docker', 'Kubernetes',
  'Terraform', 'CI/CD', 'Git', 'Linux', 'Kafka', 'RabbitMQ', 'GraphQL', 'REST',
  'Microservices', 'Machine Learning', 'Deep Learning', 'NLP', 'PyTorch', 'TensorFlow',
  'Pandas', 'Spark', 'Airflow', 'Tableau', 'Power BI', 'Selenium', 'Cypress', 'Playwright',
  'Jest', 'Jenkins', 'Swift', 'Kotlin', 'Android', 'iOS'
];

const rolePatterns = [
  ['Frontend Developer', /front[-\s]?end|react developer|angular developer|vue developer/i],
  ['Backend Developer', /back[-\s]?end|server[-\s]?side|api developer/i],
  ['Full Stack Developer', /full[-\s]?stack/i],
  ['DevOps Engineer', /devops|site reliability|sre|platform engineer/i],
  ['Data Scientist', /data scientist|machine learning scientist/i],
  ['Data Engineer', /data engineer|etl|data pipeline/i],
  ['Machine Learning Engineer', /machine learning engineer|ml engineer|ai engineer/i],
  ['QA / Automation Engineer', /qa|quality assurance|automation engineer|test engineer/i],
  ['Product Manager', /product manager|product owner/i],
  ['UX/UI Designer', /ux|ui designer|product designer/i],
  ['Cybersecurity Engineer', /cyber|security engineer|infosec|application security/i],
  ['Mobile Developer', /mobile developer|android developer|ios developer/i],
  ['Software Architect', /software architect|solution architect/i],
  ['Team Lead', /team lead|tech lead|technical lead/i],
  ['Engineering Manager', /engineering manager|r&d manager|development manager/i]
];

const educationPatterns = [
  ['Technion', /technion|israel institute of technology|טכניון/i],
  ['Tel Aviv University', /tel aviv university|tau|אוניברסיטת תל אביב/i],
  ['Hebrew University of Jerusalem', /hebrew university|האוניברסיטה העברית/i],
  ['Ben-Gurion University', /ben[-\s]?gurion|bgu|בן גוריון/i],
  ['Bar-Ilan University', /bar[-\s]?ilan|biu|בר אילן/i],
  ['Reichman University', /reichman|idc herzliya|interdisciplinary center|רייכמן/i],
  ['Open University of Israel', /open university|האוניברסיטה הפתוחה/i],
  ['Weizmann Institute', /weizmann|ויצמן/i],
  ['Ariel University', /ariel university|אוניברסיטת אריאל/i],
  ['HIT - Holon Institute of Technology', /holon institute|\bHIT\b|המכון הטכנולוגי חולון/i],
  ['Afeka College', /afeka|אפקה/i],
  ['Shenkar', /shenkar|שנקר/i]
];

function unique(items) {
  return [...new Set(items.filter(Boolean))];
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function estimateYearsOfExperience(text) {
  const explicit =
    text.match(/(\d{1,2})\s*\+?\s*(?:years|yrs|שנים|שנות)\s+(?:of\s+)?(?:experience|ניסיון)/i) ||
    text.match(/(?:experience|ניסיון)\D{0,20}(\d{1,2})\s*\+?\s*(?:years|yrs|שנים|שנות)/i);

  if (explicit) return Number(explicit[1]);

  const currentYear = new Date().getFullYear();
  const years = unique(
    (text.match(/\b(20\d{2}|19\d{2})\b/g) || [])
      .map(Number)
      .filter((year) => year >= 1990 && year <= currentYear)
  );

  if (years.length >= 2) {
    const min = Math.min(...years);
    const max = Math.max(...years, currentYear);
    return Math.max(0, Math.min(40, max - min));
  }

  return 0;
}

function buildShortSummary(metadata) {
  const years = metadata.yearsOfExperience
    ? `${metadata.yearsOfExperience}+ years of experience`
    : 'Experience level not clearly detected';

  const role = metadata.roles?.[0] || metadata.preferredJobTypes?.[0] || 'tech roles';
  const tech = metadata.skills?.slice(0, 5).join(', ') || 'relevant technologies';

  return `${years}; likely fit for ${role}; key stack: ${tech}.`;
}

function extractMetadata(text) {
  const compactText = text.replace(/\s+/g, ' ').trim();

  const skills = unique(
    skillTerms.filter((term) => {
      const normalized = term === 'C#' ? 'C#|C Sharp' : escapeRegExp(term).replace(/\\\./g, '[.]?');
      return new RegExp(`(?:^|[^a-zA-Z0-9+#])(${normalized})(?:$|[^a-zA-Z0-9+#])`, 'i').test(compactText);
    })
  );

  const roles = unique(
    rolePatterns
      .filter(([, pattern]) => pattern.test(compactText))
      .map(([role]) => role)
  );

  const educationInstitution =
    educationPatterns.find(([, pattern]) => pattern.test(compactText))?.[0] ||
    (/(B\.?Sc|M\.?Sc|Bachelor|Master|Computer Science|Software Engineering|מדעי המחשב|הנדסת תוכנה)/i.test(compactText)
      ? 'Degree or technical education detected'
      : 'Not detected');

  const preferredJobTypes = unique([
    ...roles,
    skills.includes('React') || skills.includes('Angular') || skills.includes('Vue') ? 'Frontend roles' : '',
    skills.includes('Node.js') || skills.includes('Java') || skills.includes('Python') || skills.includes('Go') ? 'Backend roles' : '',
    skills.includes('AWS') || skills.includes('Docker') || skills.includes('Kubernetes') ? 'Cloud / DevOps roles' : '',
    skills.includes('TensorFlow') || skills.includes('PyTorch') || skills.includes('Machine Learning') ? 'AI / ML roles' : '',
    skills.includes('Android') || skills.includes('iOS') || skills.includes('Swift') || skills.includes('Kotlin') ? 'Mobile roles' : ''
  ]).slice(0, 8);

  const yearsOfExperience = estimateYearsOfExperience(compactText);

  const metadata = {
    yearsOfExperience,
    educationInstitution,
    roles,
    skills,
    technologies: skills,
    preferredJobTypes
  };

  return {
    ...metadata,
    summary: buildShortSummary(metadata)
  };
}

function parseEditableMetadata(raw) {
  const metadata = typeof raw === 'string' ? JSON.parse(raw) : raw;

  const asArray = (value) => {
    if (Array.isArray(value)) return value.map(String).map((item) => item.trim()).filter(Boolean);
    return String(value || '').split(',').map((item) => item.trim()).filter(Boolean);
  };

  return {
    yearsOfExperience: Number(metadata.yearsOfExperience || 0),
    educationInstitution: String(metadata.educationInstitution || 'Not detected').trim(),
    roles: asArray(metadata.roles),
    skills: asArray(metadata.skills),
    technologies: asArray(metadata.technologies),
    preferredJobTypes: asArray(metadata.preferredJobTypes),
    summary: String(metadata.summary || '').trim()
  };
}

async function replaceUserCv(user, file) {
  const extractedText = await extractTextFromFile(file.path, file.originalname);
  const extracted = extractMetadata(extractedText);

  user.cv = {
    id: crypto.randomUUID(),
    originalName: file.originalname,
    storedName: file.filename,
    path: path.relative(ROOT_DIR, file.path),
    mimetype: file.mimetype,
    size: file.size,
    uploadedAt: new Date().toISOString(),
    status: 'extracted',
    extracted,
    confirmedMetadata: null,
    confirmedAt: null
  };

  return user.cv;
}

app.post('/api/cv', upload.single('cv'), async (req, res, next) => {
  try {
    const email = normalizeEmail(req.body.email);
    const phone = normalizePhone(req.body.phone);

    if (!validateEmail(email)) {
      return res.status(400).json({ error: 'Please provide a valid email address.' });
    }

    if (!validatePhone(phone)) {
      return res.status(400).json({ error: 'Please provide a valid phone number for Telegram alerts.' });
    }

    if (!req.file) {
      return res.status(400).json({ error: 'Please upload exactly one CV file.' });
    }

    const { users, user } = getOrCreateUser({ email, phone });
    const cv = await replaceUserCv(user, req.file);

    user.updatedAt = new Date().toISOString();
    writeUsers(users);

    res.json({
      message: 'CV uploaded/updated and fields extracted. Log in before confirming fields.',
      user: {
        id: user.id,
        email: user.email,
        phone: user.phone,
        telegramTarget: user.telegramTarget,
        auth: user.auth,
        cv
      }
    });
  } catch (error) {
    next(error);
  }
});

app.post('/api/login', (req, res) => {
  const email = normalizeEmail(req.body.email);
  const provider = String(req.body.provider || '').trim().toLowerCase();

  if (!validateEmail(email)) {
    return res.status(400).json({ error: 'Please provide a valid email address before logging in.' });
  }

  if (!validateAuthProvider(provider)) {
    return res.status(400).json({ error: 'Login provider must be google or apple.' });
  }

  const users = readUsers();
  let user = users.find((item) => item.email === email);
  const now = new Date().toISOString();

  if (!user) {
    user = {
      id: crypto.randomUUID(),
      email,
      phone: '',
      telegramTarget: '',
      auth: { isLoggedIn: true, provider, loggedInAt: now },
      createdAt: now,
      updatedAt: now,
      cv: null
    };
    users.push(user);
  } else {
    user.auth = { isLoggedIn: true, provider, loggedInAt: now };
    user.updatedAt = now;
  }

  writeUsers(users);

  res.json({
    message: `Logged in with ${provider}.`,
    user
  });
});

app.post('/api/logout', (req, res) => {
  const email = normalizeEmail(req.body.email);
  const users = readUsers();
  const user = users.find((item) => item.email === email);

  if (!user) return res.json({ message: 'Guest mode active.' });

  user.auth = { isLoggedIn: false, provider: null, loggedInAt: null };
  user.updatedAt = new Date().toISOString();
  writeUsers(users);

  res.json({ message: 'Logged out. Guest mode active.', user });
});

app.patch('/api/cv/confirm', (req, res) => {
  const email = normalizeEmail(req.body.email);

  if (!validateEmail(email)) {
    return res.status(400).json({ error: 'Please provide a valid email address.' });
  }

  let metadata;

  try {
    metadata = parseEditableMetadata(req.body.metadata);
  } catch (_error) {
    return res.status(400).json({ error: 'Metadata must be valid JSON.' });
  }

  const users = readUsers();
  const user = users.find((item) => item.email === email);

  if (!user) {
    return res.status(404).json({ error: 'User not found. Upload a CV first.' });
  }

  if (!user.auth?.isLoggedIn) {
    return res.status(401).json({ error: 'Please log in with Google or Apple before confirming fields.' });
  }

  if (!user.cv) {
    return res.status(404).json({ error: 'No CV found. Upload or update your CV first.' });
  }

  user.cv.confirmedMetadata = metadata;
  user.cv.status = 'confirmed';
  user.cv.confirmedAt = new Date().toISOString();
  user.updatedAt = user.cv.confirmedAt;

  writeUsers(users);

  res.json({
    message: 'CV metadata confirmed and saved.',
    user
  });
});

app.get('/api/users/:email', (req, res) => {
  const email = normalizeEmail(req.params.email);
  const users = readUsers();
  const user = users.find((item) => item.email === email);

  if (!user) {
    return res.status(404).json({ error: 'User not found.' });
  }

  res.json(user);
});

app.use((error, _req, res, _next) => {
  console.error(error);

  if (error instanceof multer.MulterError) {
    return res.status(400).json({ error: error.message });
  }

  res.status(500).json({ error: error.message || 'Something went wrong.' });
});

app.listen(PORT, () => {
  console.log(`Telegram job alert landing page running at http://localhost:${PORT}`);
});