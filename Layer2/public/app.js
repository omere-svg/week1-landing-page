document.addEventListener('DOMContentLoaded', () => {
    const loginStatus = document.getElementById('login-status');
    const emailInput = document.getElementById('email');
    const cvInput = document.getElementById('cv');
    const uploadForm = document.getElementById('upload-form');
    const extractedFieldsSection = document.getElementById('extracted-fields');
    const extractedName = document.getElementById('extracted-name');
    const extractedEmail = document.getElementById('extracted-email');
    const extractedPosition = document.getElementById('extracted-position');

    const login = (provider) => {
        const email = prompt(`Please enter your email to login with ${provider}`);
        if (email) {
            localStorage.setItem('loginEmail', email);
            loginStatus.textContent = `Logged in as: ${email}`;
        }
    };

    uploadForm.addEventListener('submit', (event) => {
        event.preventDefault();

        const loginEmail = localStorage.getItem('loginEmail');
        if (!loginEmail) {
            alert('You must be logged in to submit your CV.');
            return;
        }

        const file = cvInput.files[0];
        if (!file || file.type !== 'application/pdf') {
            alert('Only PDF files are allowed.');
            return;
        }

        const formData = new FormData();
        formData.append('email', emailInput.value);
        formData.append('loginEmail', loginEmail);
        formData.append('cv', file);

        fetch('/upload', {
            method: 'POST',
            body: formData
        })
        .then(response => response.json())
        .then(data => {
            if (data.error) {
                alert(data.error);
            } else {
                extractedFieldsSection.style.display = 'block';
                extractedName.textContent = data.extractedFields.name;
                extractedEmail.textContent = data.extractedFields.email;
                extractedPosition.textContent = data.extractedFields.position;
            }
        })
        .catch(error => {
            console.error('Error:', error);
        });
    });
});