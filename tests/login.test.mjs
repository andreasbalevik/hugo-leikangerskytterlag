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

function submitForgot(window) {
  window.document.querySelector('#forgot').dispatchEvent(new window.Event('submit', { cancelable: true }));
  return tick();
}

test('«Glemt passordet?» opnar eige skjema med e-posten frå innlogginga og sender lenka derifrå', async () => {
  const window = await page('https://example.no/login/', null, async () => null);
  let requested;
  window.__requestPasswordRecovery = async email => { requested = email; };

  window.document.querySelector('#email').value = 'skyttar@example.no';
  window.document.querySelector('#forgot-password').click();

  assert.equal(window.document.querySelector('#login').hidden, true);
  assert.equal(window.document.querySelector('#forgot').hidden, false);
  assert.equal(window.document.querySelector('#recovery-email').value, 'skyttar@example.no');
  assert.equal(window.document.activeElement, window.document.querySelector('#recovery-email'));
  assert.equal(window.document.querySelector('.hint'), null);

  await submitForgot(window);

  assert.equal(requested, 'skyttar@example.no');
  assert.match(window.document.querySelector('#message').textContent, /lenke for å tilbakestille passordet er sendt/);
  assert.match(window.document.querySelector('#message').textContent, /søppelpostmappa/);
  // Suksess skal ikkje visast med feilindikasjonen.
  assert.equal(window.document.querySelector('#message').className, 'is-success');
  assert.equal(window.document.querySelector('#message').getAttribute('role'), 'status');
  const button = window.document.querySelector('#forgot button[type="submit"]');
  assert.equal(button.disabled, false);
  assert.equal(button.textContent, 'Send lenke for nytt passord');
  window.close();
});

test('«Glemt passordet?» utan e-post i innlogginga opnar tomt skjema og sending utan e-post sender ingenting', async () => {
  const window = await page('https://example.no/login/', null, async () => null);
  let requested;
  window.__requestPasswordRecovery = async email => { requested = email; };

  window.document.querySelector('#forgot-password').click();
  assert.equal(window.document.querySelector('#recovery-email').value, '');
  await submitForgot(window);

  assert.equal(requested, undefined);
  assert.match(window.document.querySelector('#message').textContent, /Skriv e-postadressa di,/);
  assert.equal(window.document.querySelector('#message').className, 'is-info');
  assert.equal(window.document.activeElement, window.document.querySelector('#recovery-email'));
  window.close();
});

test('«Glemt passordet?» med ugyldig e-postformat sender ingenting', async () => {
  const window = await page('https://example.no/login/', null, async () => null);
  let requested;
  window.__requestPasswordRecovery = async email => { requested = email; };

  window.document.querySelector('#email').value = 'ikkje-e-post';
  window.document.querySelector('#forgot-password').click();
  await submitForgot(window);

  assert.equal(requested, undefined);
  assert.match(window.document.querySelector('#message').textContent, /ikkje gyldig/);
  assert.equal(window.document.activeElement, window.document.querySelector('#recovery-email'));
  window.close();
});

test('eige skjema viser ventetilstand og hindrar dobbel innsending under sending', async () => {
  const window = await page('https://example.no/login/', null, async () => null);
  let calls = 0;
  let resolveSend;
  window.__requestPasswordRecovery = () => { calls++; return new Promise(resolve => { resolveSend = resolve; }); };

  window.document.querySelector('#email').value = 'skyttar@example.no';
  window.document.querySelector('#forgot-password').click();
  const button = window.document.querySelector('#forgot button[type="submit"]');
  window.document.querySelector('#forgot').dispatchEvent(new window.Event('submit', { cancelable: true }));
  window.document.querySelector('#forgot').dispatchEvent(new window.Event('submit', { cancelable: true }));

  assert.equal(button.disabled, true);
  assert.match(button.textContent, /Sender lenke/);
  assert.match(window.document.querySelector('#message').textContent, /Sender lenke/);

  resolveSend();
  await tick(); await tick();

  assert.equal(calls, 1);
  assert.equal(button.disabled, false);
  assert.equal(button.textContent, 'Send lenke for nytt passord');
  assert.equal(window.document.querySelector('#message').className, 'is-success');
  window.close();
});

test('feil ved sending av gjenopprettingslenke viser feilindikasjon og gjenopprettar knappen', async () => {
  const window = await page('https://example.no/login/', null, async () => null);
  window.__requestPasswordRecovery = async () => { throw new Error('network'); };

  window.document.querySelector('#email').value = 'skyttar@example.no';
  window.document.querySelector('#forgot-password').click();
  await submitForgot(window);
  await tick();

  assert.equal(window.document.querySelector('#message').className, 'is-error');
  assert.equal(window.document.querySelector('#message').getAttribute('role'), 'alert');
  assert.match(window.document.querySelector('#message').textContent, /kontakt administratoren/);
  assert.match(window.document.querySelector('#message').textContent, /\(network\)/);
  assert.equal(window.document.querySelector('#forgot button[type="submit"]').disabled, false);
  window.close();
});

test('rate limit frå Identity fortel at lenka allereie er sendt og at brukaren må vente', async () => {
  const window = await page('https://example.no/login/', null, async () => null);
  window.__requestPasswordRecovery = async () => { throw new Error('Rate limit exceeded, try again later'); };

  window.document.querySelector('#email').value = 'skyttar@example.no';
  window.document.querySelector('#forgot-password').click();
  await submitForgot(window);
  await tick();

  assert.match(window.document.querySelector('#message').textContent, /allereie sendt til skyttar@example\.no/);
  assert.match(window.document.querySelector('#message').textContent, /15 minutt/);
  assert.doesNotMatch(window.document.querySelector('#message').textContent, /Kontroller e-postadressa/);
  assert.equal(window.document.querySelector('#message').className, 'is-info');
  window.close();
});

test('«Tilbake til innlogging» viser innloggingsskjemaet att', async () => {
  const window = await page('https://example.no/login/', null, async () => null);

  window.document.querySelector('#forgot-password').click();
  window.document.querySelector('#back-to-login').click();

  assert.equal(window.document.querySelector('#forgot').hidden, true);
  assert.equal(window.document.querySelector('#login').hidden, false);
  assert.equal(window.document.activeElement, window.document.querySelector('#forgot-password'));
  window.close();
});

test('meldingsboksen viser rett farge for kvar tilstand', async () => {
  const window = await page('https://example.no/login/', null, async () => null);
  const message = window.document.querySelector('#message');
  const expected = {
    'is-error': 'rgb(253, 236, 236)',
    'is-success': 'rgb(233, 245, 233)',
    'is-info': 'rgb(232, 239, 245)',
  };

  for (const [kind, background] of Object.entries(expected)) {
    message.className = kind;
    message.textContent = 'Testmelding';
    assert.equal(window.getComputedStyle(message).backgroundColor, background, kind);
  }
  window.close();
});

test('gjenoppretting forklarer kvifor brukaren ser passordskjemaet', async () => {
  const window = await page(
    'https://example.no/',
    { type: 'recovery', user: { roles: ['medlem'] } },
    async () => null,
  );

  assert.equal(window.document.querySelector('#invite-heading').textContent, 'Sett nytt passord');
  assert.match(window.document.querySelector('#invite-intro').textContent, /lenka frå e-post/);
  assert.equal(window.document.activeElement, window.document.querySelector('#new-password'));
  window.close();
});
