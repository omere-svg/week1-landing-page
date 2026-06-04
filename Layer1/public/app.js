const demoButton = document.querySelector('#demoButton');
const demoPanel = document.querySelector('#demoPanel');
const cvForm = document.querySelector('#cvForm');
const statusMessage = document.querySelector('#statusMessage');
const cvResults = document.querySelector('#cvResults');
const cvCardTemplate = document.querySelector('#cvCardTemplate');
const authDot = document.querySelector('#authDot');
const authText = document.querySelector('#authText');
const openLoginButton = document.querySelector('#openLoginButton');
const logoutButton = document.querySelector('#logoutButton');
const loginModal = document.querySelector('#loginModal');
const loginEmail = document.querySelector('#loginEmail');
const googleLoginButton = document.querySelector('#googleLoginButton');
const appleLoginButton = document.querySelector('#appleLoginButton');

const state = {
  email: localStorage.getItem('techJobPingEmail') || '',
  isLoggedIn: localStorage.getItem('techJobPingLoggedIn') === 'true',
  provider: localStorage.getItem('techJobPingProvider') || null,
  currentUser: null
};

function setStatus(message, isError = false) {
  statusMessage.textContent = message;
  statusMessage.style.color = isError ? '#f87171' : '#facc15';
}

function updateAuthUi() {
  authDot.classList.toggle('logged-in', state.isLoggedIn);
  authDot.classList.toggle('guest', !state.isLoggedIn);

  if (state.isLoggedIn) {
    authText.textContent = state.provider ? `Logged in: ${state.provider}` : 'Logged in';
    openLoginButton.classList.add('hidden');
    logoutButton.classList.remove('hidden');
  } else {
    authText.textContent = 'Guest';
    openLoginButton.classList.remove('hidden');
    logoutButton.classList.add('hidden');
  }
}

function asCsv(value) {
  if (Array.isArray(value)) return value.join(', ');
  return value || '';
}

function csvToArray(value) {
  return String(value || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function metadataFromCard(card) {
  return {
    yearsOfExperience: Number(card.querySelector('[data-field="yearsOfExperience"]').value || 0),
    educationInstitution: card.querySelector('[data-field="educationInstitution"]').value.trim(),
    roles: csvToArray(card.querySelector('[data-field="roles"]').value),
    skills: csvToArray(card.querySelector('[data-field="skills"]').value),
    technologies: csvToArray(card.querySelector('[data-field="technologies"]').value),
    preferredJobTypes: csvToArray(card.querySelector('[data-field="preferredJobTypes"]').value),
    summary: card.querySelector('[data-summary]').textContent.trim()
  };
}

function fillCardFields(card, metadata) {
  card.querySelector('[data-field="yearsOfExperience"]').value = metadata.yearsOfExperience || 0;
  card.querySelector('[data-field="educationInstitution"]').value = metadata.educationInstitution || 'Not detected';
  card.querySelector('[data-field="roles"]').value = asCsv(metadata.roles);
  card.querySelector('[data-field="skills"]').value = asCsv(metadata.skills);
  card.querySelector('[data-field="technologies"]').value = asCsv(metadata.technologies);
  card.querySelector('[data-field="preferredJobTypes"]').value = asCsv(metadata.preferredJobTypes);
  card.querySelector('[data-summary]').textContent = metadata.summary || 'Review the extracted fields below.';
}

function renderCvCard(user) {
  cvResults.innerHTML = '';

  if (!user.cv) return;

  const fragment = cvCardTemplate.content.cloneNode(true);
  const card = fragment.querySelector('.cv-card');
  const metadata = user.cv.confirmedMetadata || user.cv.extracted || {};

  card.querySelector('[data-file-name]').textContent = user.cv.originalName;
  card.querySelector('[data-status]').textContent = user.cv.status === 'confirmed' ? 'Confirmed' : 'Extracted';
  card.querySelector('[data-email]').textContent = `Email: ${user.email}`;
  card.querySelector('[data-phone]').textContent = `Telegram phone: ${user.phone || 'Missing'}`;

  fillCardFields(card, metadata);

  const confirmButton = card.querySelector('.confirm-button');
  confirmButton.addEventListener('click', async () => {
    if (!state.isLoggedIn) {
      setStatus('Please log in with Google or Apple before confirming fields.', true);
      loginEmail.value = state.email || user.email || '';
      loginModal.showModal();
      return;
    }

    confirmButton.disabled = true;
    confirmButton.textContent = 'Saving...';

    try {
      const response = await fetch('/api/cv/confirm', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: user.email,
          metadata: metadataFromCard(card)
        })
      });

      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not confirm metadata.');

      state.currentUser = result.user;
      card.querySelector('[data-status]').textContent = 'Confirmed';
      setStatus('CV metadata confirmed and saved to data/users.json.');
    } catch (error) {
      setStatus(error.message, true);
    } finally {
      confirmButton.disabled = false;
      confirmButton.textContent = 'Confirm these fields';
    }
  });

  cvResults.appendChild(fragment);
}

async function login(provider) {
  const emailFromForm = cvForm.email.value.trim();
  const email = loginEmail.value.trim() || emailFromForm || state.email;

  if (!email) {
    setStatus('Enter your email before logging in.', true);
    return;
  }

  try {
    const response = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, provider })
    });

    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Login failed.');

    state.email = result.user.email;
    state.isLoggedIn = true;
    state.provider = provider;
    state.currentUser = result.user;

    localStorage.setItem('techJobPingEmail', state.email);
    localStorage.setItem('techJobPingLoggedIn', 'true');
    localStorage.setItem('techJobPingProvider', provider);

    updateAuthUi();
    loginModal.close();
    setStatus(`Logged in with ${provider}. You can now confirm CV fields.`);
  } catch (error) {
    setStatus(error.message, true);
  }
}

demoButton.addEventListener('click', () => {
  const isHidden = demoPanel.hasAttribute('hidden');
  demoPanel.toggleAttribute('hidden');
  demoButton.textContent = isHidden ? 'Hide walkthrough' : 'See how it works';
});

cvForm.addEventListener('submit', async (event) => {
  event.preventDefault();

  const button = cvForm.querySelector('button[type="submit"]');
  button.disabled = true;
  button.textContent = 'Uploading...';
  setStatus('Uploading/updating CV and extracting fields...');

  try {
    const formData = new FormData(cvForm);
    const response = await fetch('/api/cv', { method: 'POST', body: formData });
    const result = await response.json();

    if (!response.ok) throw new Error(result.error || 'Upload failed.');

    state.email = result.user.email;
    state.currentUser = result.user;
    localStorage.setItem('techJobPingEmail', state.email);

    renderCvCard(result.user);
    setStatus(result.message);
    document.querySelector('.results').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (error) {
    setStatus(error.message, true);
  } finally {
    button.disabled = false;
    button.textContent = 'Upload / update CV';
  }
});

openLoginButton.addEventListener('click', () => {
  loginEmail.value = cvForm.email.value.trim() || state.email || '';
  loginModal.showModal();
});

googleLoginButton.addEventListener('click', () => login('google'));
appleLoginButton.addEventListener('click', () => login('apple'));

logoutButton.addEventListener('click', async () => {
  const email = state.email || cvForm.email.value.trim();

  if (email) {
    await fetch('/api/logout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email })
    }).catch(() => {});
  }

  state.isLoggedIn = false;
  state.provider = null;
  localStorage.setItem('techJobPingLoggedIn', 'false');
  localStorage.removeItem('techJobPingProvider');
  updateAuthUi();
  setStatus('Guest mode active. Log in again before confirming fields.');
});

updateAuthUi();
