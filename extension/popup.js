const DEFAULT_SM_SITES = [
  'facebook.com', 'instagram.com', 'twitter.com', 'x.com',
  'tiktok.com', 'reddit.com', 'youtube.com', 'snapchat.com',
  'linkedin.com', 'pinterest.com',
];

let buddyVerified = false;

async function getBackendUrl() {
  const { backendUrl } = await chrome.storage.local.get({ backendUrl: 'http://localhost:8080' });
  return backendUrl;
}

async function load() {
  const config = await chrome.storage.local.get({
    smSites: DEFAULT_SM_SITES,
    buddyUsername: '',
    backendUrl: 'http://localhost:8080',
    timerMinutes: 5,
    maxSessionsPerDay: 0,
    maxDailyMinutes: 0,
  });

  document.getElementById('buddyUsername').value = config.buddyUsername;
  document.getElementById('backendUrl').value = config.backendUrl;
  document.getElementById('timerMinutes').value = config.timerMinutes;
  document.getElementById('maxSessionsPerDay').value = config.maxSessionsPerDay;
  document.getElementById('maxDailyMinutes').value = config.maxDailyMinutes;
  document.getElementById('smSites').value = config.smSites.join('\n');

  // If a username is already saved, mark it as verified
  if (config.buddyUsername) {
    buddyVerified = true;
    const statusEl = document.getElementById('buddyStatus');
    statusEl.style.color = '#4caf50';
    statusEl.textContent = `✓ @${config.buddyUsername} is registered.`;
  }
}

// Reset verified state if the user edits the username
document.getElementById('buddyUsername').addEventListener('input', () => {
  buddyVerified = false;
  const statusEl = document.getElementById('buddyStatus');
  statusEl.textContent = '';
});

document.getElementById('verifyBuddy').addEventListener('click', async () => {
  const username = document.getElementById('buddyUsername').value.trim().replace(/^@/, '');
  const statusEl = document.getElementById('buddyStatus');

  if (!username) {
    buddyVerified = false;
    statusEl.style.color = '#e63946';
    statusEl.textContent = 'Enter a username first.';
    return;
  }

  statusEl.style.color = '#888';
  statusEl.textContent = 'Checking…';

  try {
    const backendUrl = await getBackendUrl();
    const res = await fetch(`${backendUrl}/buddy/lookup?username=${encodeURIComponent(username)}`);
    const data = await res.json();

    if (data.found) {
      buddyVerified = true;
      statusEl.style.color = '#4caf50';
      statusEl.textContent = `✓ @${username} is registered.`;
    } else {
      buddyVerified = false;
      statusEl.style.color = '#e63946';
      statusEl.textContent = `@${username} hasn't started the bot yet. Ask them to message your bot.`;
    }
  } catch (e) {
    buddyVerified = false;
    statusEl.style.color = '#e63946';
    statusEl.textContent = 'Could not reach backend.';
  }
});

function validate() {
  const errors = [];

  if (!buddyVerified) {
    errors.push('Buddy username must be verified before saving.');
  }

  const backendUrl = document.getElementById('backendUrl').value.trim();
  try {
    if (!backendUrl) throw new Error();
    new URL(backendUrl);
  } catch {
    errors.push('Backend URL must be a valid URL (e.g. http://localhost:8080).');
  }

  const timer = Number(document.getElementById('timerMinutes').value);
  if (!Number.isInteger(timer) || timer < 1 || timer > 180) {
    errors.push('Default timer must be a whole number between 1 and 180.');
  }

  const maxSessions = Number(document.getElementById('maxSessionsPerDay').value);
  if (!Number.isInteger(maxSessions) || maxSessions < 0) {
    errors.push('Max sessions per day must be 0 or a positive whole number.');
  }

  const maxMinutes = Number(document.getElementById('maxDailyMinutes').value);
  if (!Number.isInteger(maxMinutes) || maxMinutes < 0) {
    errors.push('Max daily minutes must be 0 or a positive whole number.');
  }

  const smSites = document.getElementById('smSites').value
    .split('\n').map(s => s.trim()).filter(Boolean);
  if (smSites.length === 0) {
    errors.push('Add at least one blocked social media site.');
  }

  return errors;
}

document.getElementById('save').addEventListener('click', async () => {
  const saveError = document.getElementById('saveError');
  const errors = validate();

  if (errors.length > 0) {
    saveError.textContent = errors[0];
    return;
  }

  saveError.textContent = '';

  const smSites = document.getElementById('smSites').value
    .split('\n').map(s => s.trim()).filter(Boolean);

  await chrome.storage.local.set({
    buddyUsername: document.getElementById('buddyUsername').value.trim().replace(/^@/, ''),
    backendUrl: document.getElementById('backendUrl').value.trim(),
    timerMinutes: parseInt(document.getElementById('timerMinutes').value, 10),
    maxSessionsPerDay: parseInt(document.getElementById('maxSessionsPerDay').value, 10),
    maxDailyMinutes: parseInt(document.getElementById('maxDailyMinutes').value, 10),
    smSites,
  });

  const status = document.getElementById('status');
  status.textContent = 'Saved!';
  setTimeout(() => { status.textContent = ''; }, 2000);
});

load();
