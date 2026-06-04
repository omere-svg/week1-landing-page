// ---- Login state (fake login for the homework) ----
const LOGIN_KEY = 'jobAlerts.loginEmail';

const loginStatus = document.getElementById('loginStatus');
const googleBtn = document.getElementById('googleBtn');
const appleBtn = document.getElementById('appleBtn');
const logoutBtn = document.getElementById('logoutBtn');

const signupForm = document.getElementById('signupForm');
const emailInput = document.getElementById('email');
const cvInput = document.getElementById('cv');

const extractedSection = document.getElementById('extractedSection');
const confirmBtn = document.getElementById('confirmBtn');

let uploadedFileName = null; // tracks the single uploaded CV

function getLoginEmail() {
  return localStorage.getItem(LOGIN_KEY);
}

function renderLoginStatus() {
  const email = getLoginEmail();
  if (email) {
    loginStatus.textContent = `Logged in as ${email}`;
    loginStatus.classList.add('logged-in');
    googleBtn.classList.add('hidden');
    appleBtn.classList.add('hidden');
    logoutBtn.classList.remove('hidden');
  } else {
    loginStatus.textContent = 'Guest';
    loginStatus.classList.remove('logged-in');
    googleBtn.classList.remove('hidden');
    appleBtn.classList.remove('hidden');
    logoutBtn.classList.add('hidden');
  }
}

function fakeLogin(provider) {
  const email = prompt(`Enter your email to login with ${provider}:`);
  if (!email) return;
  if (!/^\S+@\S+\.\S+$/.test(email)) {
    alert('Please enter a valid email address.');
    return;
  }
  localStorage.setItem(LOGIN_KEY, email);
  renderLoginStatus();
}

googleBtn.addEventListener('click', () => fakeLogin('Google'));
appleBtn.addEventListener('click', () => fakeLogin('Apple'));
logoutBtn.addEventListener('click', () => {
  localStorage.removeItem(LOGIN_KEY);
  renderLoginStatus();
});

// ---- PDF validation: block non-PDF immediately on selection ----
cvInput.addEventListener('change', () => {
  const file = cvInput.files[0];
  if (!file) return;
  if (!isPdf(file)) {
    alert('Only PDF files are allowed.');
    cvInput.value = '';
  }
});

function isPdf(file) {
  const okType = file.type === 'application/pdf';
  const okExt = file.name.toLowerCase().endsWith('.pdf');
  return okType && okExt;
}

// ---- Signup submit ----
signupForm.addEventListener('submit', async (e) => {
  e.preventDefault();

  // Require login before submit
  const loginEmail = getLoginEmail();
  if (!loginEmail) {
    alert('Please log in before submitting');
    return;
  }

  // Only one CV per user
  if (uploadedFileName) {
    alert('You can upload only one CV.');
    return;
  }

  const file = cvInput.files[0];
  if (!file) {
    alert('Please select a PDF CV to upload.');
    return;
  }
  if (!isPdf(file)) {
    alert('Only PDF files are allowed.');
    cvInput.value = '';
    return;
  }

  const formData = new FormData();
  formData.append('email', emailInput.value);
  formData.append('loginEmail', loginEmail);
  formData.append('cv', file);

  try {
    const res = await fetch('/api/upload', { method: 'POST', body: formData });
    const data = await res.json();
    if (!res.ok) {
      alert(data.error || 'Upload failed.');
      return;
    }
    uploadedFileName = data.fileName;
    fillExtractedFields(data.extracted);
    extractedSection.classList.remove('hidden');
    // lock the form so a second CV can't be uploaded
    cvInput.disabled = true;
    signupForm.querySelector('button[type="submit"]').disabled = true;
    extractedSection.scrollIntoView({ behavior: 'smooth' });
  } catch (err) {
    alert('Network error: ' + err.message);
  }
});

// ---- Extracted fields (editable) ----
function fillExtractedFields(d) {
  document.getElementById('yearsOfExperience').value = d.yearsOfExperience;
  document.getElementById('educationInstitution').value = d.educationInstitution;
  document.getElementById('roles').value = (d.roles || []).join(', ');
  document.getElementById('skills').value = (d.skills || []).join(', ');
  document.getElementById('technologies').value = (d.technologies || []).join(', ');
  document.getElementById('preferredJobTypes').value = (d.preferredJobTypes || []).join(', ');
}

function toList(str) {
  return str.split(',').map((s) => s.trim()).filter(Boolean);
}

confirmBtn.addEventListener('click', async () => {
  const extracted = {
    yearsOfExperience: Number(document.getElementById('yearsOfExperience').value) || 0,
    educationInstitution: document.getElementById('educationInstitution').value.trim(),
    roles: toList(document.getElementById('roles').value),
    skills: toList(document.getElementById('skills').value),
    technologies: toList(document.getElementById('technologies').value),
    preferredJobTypes: toList(document.getElementById('preferredJobTypes').value)
  };

  try {
    const res = await fetch('/api/confirm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        loginEmail: getLoginEmail(),
        fileName: uploadedFileName,
        extracted
      })
    });
    const data = await res.json();
    if (!res.ok) {
      alert(data.error || 'Save failed.');
      return;
    }
    alert('Your CV details were saved. You\'ll start getting Telegram alerts soon!');
  } catch (err) {
    alert('Network error: ' + err.message);
  }
});

// init
renderLoginStatus();
