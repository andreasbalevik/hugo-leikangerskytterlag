import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';

const script = (await readFile('src/login.js', 'utf8')).replace(
  "import { login, acceptInvite, handleAuthCallback, getUser, updateUser, requestPasswordRecovery } from '@netlify/identity';",
  'const login = async () => null; const acceptInvite = (...args) => window.__acceptInvite(...args); const handleAuthCallback = async () => window.__authResult; const getUser = async () => window.__getUser(); const updateUser = (...args) => window.__updateUser(...args); const requestPasswordRecovery = (...args) => window.__requestPasswordRecovery(...args);',
);

const tick = () => new Promise(resolve => setTimeout(resolve, 0));

async function page(url, authResult, acceptInviteImpl, updateUserImpl) {
  const html = await readFile('public/login/index.html', 'utf8');
  const dom = new JSDOM(html, { url, runScripts: 'outside-only' });
  dom.window.__authResult = authResult;
  dom.window.__acceptInvite = acceptInviteImpl;
  dom.window.__getUser = async () => null;
  dom.window.__updateUser = updateUserImpl ?? (async () => ({ roles: ['medlem'] }));
  dom.window.__requestPasswordRecovery = async () => null;
  await dom.window.eval(`(async () => { ${script} })()`);
  return dom.window;
}

test('utløpt invitasjon ved aktivering ber brukaren be om ny invitasjon', async () => {
  const window = await page('https://example.no/login/', { type: 'invite', token: 'token-1' }, async () => {
    throw new Error('Token has expired or is invalid');
  });

  window.document.querySelector('#new-password').value = 'password123';
  window.document.querySelector('#invite').dispatchEvent(new window.Event('submit', { cancelable: true }));
  await tick();

  assert.match(window.document.querySelector('#message').textContent, /utløpt eller allereie brukt/);
  assert.match(window.document.querySelector('#message').textContent, /ny invitasjon/);
  window.close();
});

test('passordfeil ved aktivering ber brukaren bruke minst 8 teikn', async () => {
  const window = await page('https://example.no/login/', { type: 'invite', token: 'token-1' }, async () => {
    throw new Error('Password should be at least 8 characters');
  });

  window.document.querySelector('#new-password').value = 'password123';
  window.document.querySelector('#invite').dispatchEvent(new window.Event('submit', { cancelable: true }));
  await tick();

  assert.match(window.document.querySelector('#message').textContent, /minst 8 teikn/);
  window.close();
});

test('ukjend aktiveringsfeil viser serverens feilmelding', async () => {
  const window = await page('https://example.no/login/', { type: 'invite', token: 'token-1' }, async () => {
    throw new Error('A user with this email address has already been registered');
  });

  window.document.querySelector('#new-password').value = 'password123';
  window.document.querySelector('#invite').dispatchEvent(new window.Event('submit', { cancelable: true }));
  await tick();

  assert.match(window.document.querySelector('#message').textContent, /already been registered/);
  window.close();
});

test('lenkefeil i adressa blir vist i staden for ei stum innloggingsside', async () => {
  const window = await page('https://example.no/login/#error_description=Email+link+is+invalid+or+has+expired', null, async () => null);

  assert.match(window.document.querySelector('#message').textContent, /utløpt eller allereie brukt/);
  assert.equal(window.document.querySelector('#login').hidden, false);
  window.close();
});

test('gjenoppretting viser passordskjema og set nytt passord før brukaren slepp inn', async () => {
  let updated;
  const window = await page(
    'https://example.no/',
    { type: 'recovery', user: { roles: ['medlem'] } },
    async () => null,
    async update => { updated = update; return { roles: ['medlem'] }; },
  );

  assert.equal(window.document.querySelector('#login').hidden, true);
  assert.equal(window.document.querySelector('#invite').hidden, false);
  assert.equal(window.document.querySelector('#invite button').textContent, 'Sett nytt passord');

  window.document.querySelector('#new-password').value = 'nytt-passord-123';
  window.document.querySelector('#invite').dispatchEvent(new window.Event('submit', { cancelable: true }));
  await tick();

  assert.equal(updated.password, 'nytt-passord-123');
  window.close();
});

test('stadfesting utan medlemsrolle ber brukaren kontakte administratoren', async () => {
  const window = await page(
    'https://example.no/',
    { type: 'confirmation', user: { roles: [] } },
    async () => null,
  );

  assert.match(window.document.querySelector('#message').textContent, /manglar tilgang/);
  window.close();
});

test('utløpt gjenopprettingslenke blir forklart som gjenoppretting, ikkje invitasjon', async () => {
  const window = await page(
    'https://example.no/',
    { type: 'recovery', user: { roles: ['medlem'] } },
    async () => null,
    async () => { throw new Error('Token has expired or is invalid'); },
  );

  window.document.querySelector('#new-password').value = 'nytt-passord-123';
  window.document.querySelector('#invite').dispatchEvent(new window.Event('submit', { cancelable: true }));
  await tick();

  assert.match(window.document.querySelector('#message').textContent, /Gjenopprettingslenken er utløpt/);
  assert.doesNotMatch(window.document.querySelector('#message').textContent, /invitasjon/i);
  window.close();
});

test('«Glemt passordet?» sender gjenopprettingslenke til e-posten brukaren har skrive', async () => {
  const window = await page('https://example.no/login/', null, async () => null);
  let requested;
  window.__requestPasswordRecovery = async email => { requested = email; };

  window.document.querySelector('#email').value = 'skyttar@example.no';
  window.document.querySelector('#forgot-password').click();
  await tick();

  assert.equal(requested, 'skyttar@example.no');
  assert.match(window.document.querySelector('#message').textContent, /lenke for å tilbakestille passordet er sendt/);
  window.close();
});
