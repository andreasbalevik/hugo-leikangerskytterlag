import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('tilgangsreglane krev medlemsrolle for alle andre stiar enn innlogginga', async () => {
  const config = await readFile('netlify.toml', 'utf8');
  const login = config.indexOf('from = "/login/*"');
  const protectedRoute = config.indexOf('conditions = {Role = ["medlem"]}');
  const fallback = config.indexOf('status = 401');
  assert.ok(login >= 0 && protectedRoute > login && fallback > protectedRoute);
  assert.match(config, /Cache-Control = "private, no-store"/);
});

test('skjemaet oppgir felta Zapier treng', async () => {
  const html = await readFile('public/handlekorg/index.html', 'utf8');
  assert.match(html, /name=utdeling/);
  for (const field of ['mottakar', 'epost', 'skyttarid', 'produkt', 'total', 'utdelar']) {
    assert.ok(html.includes(`name=${field}`), `manglar ${field}`);
  }
});
