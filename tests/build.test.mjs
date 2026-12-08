import { test } from 'node:test';
import assert from 'node:assert/strict';
import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { JSDOM } from 'jsdom';

test('tilgangsreglane krev medlemsrolle for alle andre stiar enn innlogginga', async () => {
  const config = await readFile('netlify.toml', 'utf8');
  const login = config.indexOf('from = "/login/*"');
  const protectedRoute = config.indexOf('conditions = {Role = ["medlem"]}');
  const fallback = config.indexOf('status = 401');
  assert.ok(login >= 0 && protectedRoute > login && fallback > protectedRoute);
  assert.match(config, /Cache-Control = "private, no-store"/);
});

test('alle sidene ber søkjemotorar om ikkje å indeksere', async () => {
  const config = await readFile('netlify.toml', 'utf8');
  assert.match(config, /X-Robots-Tag = "noindex, nofollow, noarchive"/);
  for (const path of ['public/index.html', 'public/handlekorg/index.html', 'public/404.html', 'public/login/index.html', 'public/admin/index.html']) {
    const html = await readFile(path, 'utf8');
    const dom = new JSDOM(html);
    const tags = [...dom.window.document.querySelectorAll('meta[name="robots"]')];
    assert.ok(tags.length > 0, `manglar robots-direktiv i ${path}`);
    assert.ok(tags.every(tag => tag.content.includes('noindex')), `motstridande robots-direktiv i ${path}`);
    dom.window.close();
  }
});

test('nettstadkart blir ikkje generert i eit reint bygg', async () => {
  const destination = await mkdtemp(join(tmpdir(), 'leikanger-hugo-'));
  try {
    execFileSync('hugo', ['--minify', '--destination', destination], { stdio: 'pipe' });
    await assert.rejects(access(join(destination, 'sitemap.xml')), { code: 'ENOENT' });
  } finally {
    await rm(destination, { recursive: true, force: true });
  }
});

test('skjemaet oppgir felta Zapier treng', async () => {
  const html = await readFile('public/handlekorg/index.html', 'utf8');
  assert.match(html, /name=utdeling/);
  for (const field of ['mottakar', 'epost', 'skyttarid', 'produkt', 'total', 'utdelar']) {
    assert.ok(html.includes(`name=${field}`), `manglar ${field}`);
  }
});
