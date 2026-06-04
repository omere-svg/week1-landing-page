const express = require('express');
const multer = require('multer');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(express.static('public'));
app.use(express.json());

// Multer setup
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, 'uploads');
  },
  filename: function (req, file, cb) {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, file.fieldname + '-' + uniqueSuffix + path.extname(file.originalname));
  }
});

const fileFilter = (req, file, cb) => {
  if (file.mimetype === 'application/pdf') {
    cb(null, true);
  } else {
    cb(new Error('Only PDF files are allowed'), false);
  }
};

const upload = multer({ storage: storage, fileFilter: fileFilter });

// Routes
app.post('/upload', upload.single('cv'), (req, res) => {
  if (!req.body.email) {
    return res.status(400).json({ error: 'Email is required' });
  }

  const userData = {
    email: req.body.email,
    loginEmail: req.body.loginEmail || 'Guest',
    fileName: req.file.filename,
    uploadDate: new Date().toISOString(),
    cv: req.file.path
  };

  fs.readFile('data/users.json', (err, data) => {
    if (err && err.code !== 'ENOENT') {
      return res.status(500).json({ error: 'Failed to read user data' });
    }

    const users = data ? JSON.parse(data) : [];
    users.push(userData);

    fs.writeFile('data/users.json', JSON.stringify(users, null, 2), (err) => {
      if (err) {
        return res.status(500).json({ error: 'Failed to save user data' });
      }

      res.json({
        message: 'File uploaded successfully',
        extractedFields: {
          name: 'John Doe',
          email: userData.email,
          position: 'Software Engineer'
        }
      });
    });
  });
});

app.listen(PORT, () => {
  console.log(`Server is running on http://localhost:${PORT}`);
});