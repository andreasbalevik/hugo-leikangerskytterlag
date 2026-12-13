import { test } from 'node:test';
import assert from 'node:assert/strict';
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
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

test('berre innloggingssida slepp gjennom før medlemsporten', async () => {
  const config = await readFile('netlify.toml', 'utf8');
  const rules = config.split('[[redirects]]').slice(1);
  const gate = rules.findIndex(rule => rule.includes('Role = ["medlem"]'));
  const ungated = rules.slice(0, gate).map(rule => rule.match(/from = "[^"]+"/)[0]);
  assert.deepEqual(ungated, ['from = "/login"', 'from = "/login/*"']);
});

test('alle sidene ber søkjemotorar om ikkje å indeksere', async () => {
  const config = await readFile('netlify.toml', 'utf8');
  assert.match(config, /X-Robots-Tag = "noindex, nofollow, noarchive, nosnippet, noimageindex"/);
  const robotsTxt = await readFile('public/robots.txt', 'utf8');
  assert.match(robotsTxt, /User-agent: \*/);
  assert.match(robotsTxt, /Disallow: \//);
  for (const path of ['public/index.html', 'public/handlekorg/index.html', 'public/eksport/index.html', 'public/logg/index.html', 'public/404.html', 'public/login/index.html', 'public/admin/index.html']) {
    const html = await readFile(path, 'utf8');
    const dom = new JSDOM(html);
    const tags = [...dom.window.document.querySelectorAll('meta[name="robots"]')];
    assert.ok(tags.length > 0, `manglar robots-direktiv i ${path}`);
    assert.ok(tags.every(tag => tag.content.includes('noindex')), `motstridande robots-direktiv i ${path}`);
    dom.window.close();
  }
});

test('CMS-en lastar config.yml frå absolutt sti uavhengig av om adressa har skråstrek', async () => {
  const dom = new JSDOM(await readFile('public/admin/index.html', 'utf8'));
  const link = dom.window.document.querySelector('link[rel="cms-config-url"]');
  assert.equal(link.getAttribute('href'), '/admin/config.yml');
  assert.equal(link.type, 'text/yaml');
  dom.window.close();
});

test('reint bygg utelèt nettstadkart og publiserer logo til innlogging', async () => {
  const destination = await mkdtemp(join(tmpdir(), 'leikanger-hugo-'));
  try {
    execFileSync('hugo', ['--minify', '--destination', destination], { stdio: 'pipe' });
    await assert.rejects(access(join(destination, 'sitemap.xml')), { code: 'ENOENT' });
    await access(join(destination, 'login/logo.webp'));
    for (const size of [16, 32, 48, 96, 144, 192, 512]) {
      await access(join(destination, `login/favicon-${size}x${size}.png`));
    }
    await access(join(destination, 'login/apple-touch-icon.png'));
  } finally {
    await rm(destination, { recursive: true, force: true });
  }
});

test('logoen er tilgjengeleg på innlogging og i toppteksten', async () => {
  const login = new JSDOM(await readFile('public/login/index.html', 'utf8'));
  assert.equal(login.window.document.querySelector('img.logo').getAttribute('src'), '/login/logo.webp');
  assert.ok(login.window.document.querySelector('#login #email[required]'));
  assert.ok(login.window.document.querySelector('#login #password[required]'));
  assert.ok(login.window.document.querySelector('#invite[hidden] #new-password[required]'));
  await access('public/login/logo.webp');
  const home = new JSDOM(await readFile('public/index.html', 'utf8'));
  const brand = home.window.document.querySelector('header a');
  const logoPath = brand.querySelector('img').getAttribute('src');
  assert.ok(brand.textContent.includes('Leikanger skyttarlag'));
  assert.ok(logoPath.startsWith('/'));
  await access(join('public', logoPath.slice(1)));
  login.window.close();
  home.window.close();
});

test('kontaktinformasjon til administrator er berre i footeren på verna sider', async () => {
  for (const path of ['public/index.html', 'public/handlekorg/index.html', 'public/eksport/index.html', 'public/logg/index.html']) {
    const dom = new JSDOM(await readFile(path, 'utf8'));
    const footer = dom.window.document.querySelector('footer');
    assert.ok(footer.textContent.includes('Administrator'));
    assert.ok(footer.querySelector('a[href="mailto:andreasbalevik@gmail.com"]'));
    assert.ok(footer.querySelector('a[href="tel:+4795127723"]'));
    dom.window.close();
  }
  const login = new JSDOM(await readFile('public/login/index.html', 'utf8'));
  const credit = login.window.document.querySelector('footer');
  assert.equal(credit.textContent.includes('Administrator'), false);
  assert.equal(credit.querySelector('a[href^="mailto:"], a[href^="tel:"]'), null);
  assert.ok(credit.textContent.includes('Nettside levert av Balevik IT'));
  login.window.close();
});

test('eksportsida ligg i footeren og hentar regnearket for valt år', async () => {
  const dom = new JSDOM(await readFile('public/eksport/index.html', 'utf8'));
  const document = dom.window.document;
  const form = document.querySelector('#export');
  assert.equal(form.getAttribute('action'), '/.netlify/functions/eksport');
  assert.equal(form.getAttribute('method'), 'get');
  assert.ok(form.querySelector('input[name="year"][required]'));
  assert.ok(document.querySelector('footer a[href="/eksport/"]'));
  assert.ok(document.querySelector('a[href="/logg/"]'));
  dom.window.close();
});

test('loggsida ligg i footeren, har eige årstal og hentar loggen som JSON', async () => {
  const dom = new JSDOM(await readFile('public/logg/index.html', 'utf8'));
  const document = dom.window.document;
  const form = document.querySelector('#logg');
  assert.equal(form.getAttribute('action'), '/logg/');
  assert.equal(form.getAttribute('method'), 'get');
  assert.ok(form.querySelector('input[name="year"][required]'));
  assert.ok(document.querySelector('footer a[href="/logg/"]'));
  assert.ok(document.querySelector('script[src="/logg.js"]'));
  assert.ok(document.querySelector('thead th'));
  dom.window.close();
});

test('feilmeldingar kjem før felta dei gjeld', async () => {
  for (const [path, pairs] of [
    ['public/login/index.html', [['#message', '#login'], ['#message', '#invite']]],
    ['public/index.html', [['#quantity-error', '#product-quantity']]],
    ['public/handlekorg/index.html', [['#status', '#search'], ['#search-error', '#search']]],
  ]) {
    const dom = new JSDOM(await readFile(path, 'utf8'));
    for (const [message, field] of pairs) {
      const document = dom.window.document;
      assert.ok(document.querySelector(message).compareDocumentPosition(document.querySelector(field)) & 4);
    }
    dom.window.close();
  }
});

function parseProducts(yaml) {
  return yaml.split(/^ *- namn: /m).slice(1).map(block => {
    const unquote = value => value.replace(/^['"]|['"]$/g, '');
    const field = key => {
      const match = block.match(new RegExp(`^ +${key}: *(.*)$`, 'm'));
      return match ? unquote(match[1].trim()) : '';
    };
    return { name: unquote(block.split('\n')[0].trim()), category: field('kategori'), unit: field('eining'), price: field('pris'), adjusted: field('sist_justert') };
  });
}

test('prislista viser kategoriar, einingar og produkt utan pris', async () => {
  const products = parseProducts(await readFile('data/produkt.yml', 'utf8'));
  const dom = new JSDOM(await readFile('public/index.html', 'utf8'));
  const document = dom.window.document;
  const squeezed = text => text.replace(/\s+/g, '');
  assert.deepEqual([...document.querySelectorAll('.product-category > h2')].map(element => element.textContent), [...new Set(products.map(product => product.category))]);
  const cards = [...document.querySelectorAll('.product-card')];
  assert.equal(cards.length, products.length);
  const card = name => cards.find(card => card.querySelector('h3').textContent === name);
  const unpriced = products.filter(product => !product.price);
  assert.equal(document.querySelectorAll('.price-missing').length, unpriced.length);
  for (const product of products) {
    const element = card(product.name);
    assert.ok(element, `manglar kort for ${product.name}`);
    if (!product.price) {
      assert.match(element.textContent, /Pris manglar/, `${product.name}: manglande pris skal forklarast`);
      assert.equal(element.querySelector('button'), null, `${product.name}: produkt utan pris skal ikkje kunne veljast`);
      continue;
    }
    const price = `${Number(product.price).toFixed(2).replace('.', ',')} kr / ${product.unit} inkl. mva`;
    assert.equal(squeezed(element.querySelector('.product-price').textContent), squeezed(price), `${product.name}: prisen skal visast med eining`);
    const button = element.querySelector('.add-product');
    assert.equal(Number(button.dataset.price), Number(product.price), `${product.name}: knappen skal ha prisen`);
    assert.equal(button.dataset.unit, product.unit, `${product.name}: knappen skal ha eininga`);
    if (product.adjusted) assert.ok(element.textContent.includes(product.adjusted), `${product.name}: datoen for prisjusteringa skal visast`);
  }
  dom.window.close();
});

test('produkt i kvar kategori er sorterte etter pris, med manglande pris til slutt', async () => {
  const dom = new JSDOM(await readFile('public/index.html', 'utf8'));
  for (const category of dom.window.document.querySelectorAll('.product-category')) {
    let previous = -Infinity;
    let missingPrice = false;
    for (const card of category.querySelectorAll('.product-card')) {
      const button = card.querySelector('.add-product');
      if (!button) {
        missingPrice = true;
        continue;
      }
      assert.equal(missingPrice, false, `${category.getAttribute('aria-label')}: pris etter manglande pris`);
      const price = Number(button.dataset.price);
      assert.ok(Number.isFinite(price) && price >= previous, `${category.getAttribute('aria-label')}: prisane er ikkje sorterte`);
      previous = price;
    }
  }
  dom.window.close();
});

test('skjemaet oppgir felta Zapier treng', async () => {
  const html = await readFile('public/handlekorg/index.html', 'utf8');
  assert.match(html, /name=utdeling/);
  for (const field of ['mottakar', 'epost', 'skyttarid', 'fodselsdato', 'produkt', 'produkttekst', 'total', 'utdelar']) {
    assert.ok(html.includes(`name=${field}`), `manglar ${field}`);
  }
});

test('prislista viser lager, prisjustering og varetelling nederst i kortet', async () => {
  const path = 'data/produkt.yml';
  const original = await readFile(path, 'utf8');
  // Produkta vert plukka frå registeret, ikkje hardkoda, slik at eit namnebytte
  // eller ei datoredigering i CMS-et ikkje brest testen.
  const products = parseProducts(original);
  const priced = products.filter(product => product.price && product.adjusted);
  const [withStock, outOfStock, withoutStock] = priced;
  const withoutPrice = products.find(product => !product.price && !product.adjusted);
  assert.ok(withStock && outOfStock && withoutStock, 'testen krev tre prislagde produkt med sist_justert i data/produkt.yml');
  assert.ok(withoutPrice, 'testen krev eitt produkt utan pris og sist_justert i data/produkt.yml');
  const destination = await mkdtemp(join(tmpdir(), 'leikanger-lager-'));
  try {
    assert.equal(/^\s+(lager|varetelling):/m.test(original), false, 'testen krev at lager og varetelling ikkje er sette i data/produkt.yml');
    const addField = (yaml, name, line) => yaml.replace(
      new RegExp(`^( *- namn: "?${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"?)$`, 'm'),
      `$1\n    ${line}`);
    const setStock = (yaml, name, amount) => addField(yaml, name, `lager: ${amount}`);
    await writeFile(path, addField(setStock(setStock(original, withStock.name, 12), outOfStock.name, 0), withStock.name, 'varetelling: 01.02.2026'));
    execFileSync('hugo', ['--minify', '--destination', destination], { stdio: 'pipe' });
    const dom = new JSDOM(await readFile(join(destination, 'index.html'), 'utf8'));
    const cards = [...dom.window.document.querySelectorAll('.product-card')];
    const card = name => cards.find(card => card.querySelector('h3').textContent === name);
    const stock = name => card(name).querySelector('.product-stock');
    const stockText = name => stock(name).textContent.replace(/\s+/g, ' ').trim();
    const meta = name => card(name).querySelector('.product-meta');
    const literal = value => new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    assert.equal(cards.length, [...cards].filter(card => card.querySelector('.product-stock')).length, 'alle kort skal vise lager');
    assert.equal(stockText(withStock.name), `12 ${withStock.unit} på lager`, `${withStock.name}: lageret skal visast`);
    assert.equal(stock(withStock.name).classList.contains('is-out'), false, `${withStock.name}: produkt på lager skal ikkje markerast som tomt`);
    assert.equal(stockText(outOfStock.name), `0 ${outOfStock.unit} på lager`, `${outOfStock.name}: tomt lager skal visast som null`);
    assert.equal(stock(outOfStock.name).classList.contains('is-out'), true, `${outOfStock.name}: tomt lager skal markerast`);
    assert.equal(stockText(withoutStock.name), `0 ${withoutStock.unit} på lager`, `${withoutStock.name}: manglande lager skal telje som null`);
    assert.equal(stock(withoutStock.name).classList.contains('is-out'), true, `${withoutStock.name}: manglande lager skal markerast som tomt`);
    assert.match(meta(withStock.name).textContent, literal(`Pris justert: ${withStock.adjusted}`), `${withStock.name}: justeringsdatoen frå registeret skal visast`);
    assert.match(meta(withStock.name).textContent, /Varetelling: 01\.02\.2026/, 'vareteljinga skal visast');
    // Foten heng saman med datoane, ikkje prisen: her er produktet utan både pris og
    // datoar, så det skal korkje ha fot eller kunne leggjast i handlekorga.
    // (Den generelle sjekken for alle prislause produkt ligg i testen ovanfor.)
    assert.equal(meta(withoutPrice.name), null, `${withoutPrice.name}: kort utan pris og datoar skal ikkje ha fot`);
    assert.equal(card(withoutPrice.name).querySelector('button'), null, `${withoutPrice.name}: produkt utan pris skal ikkje kunne veljast`);
    assert.ok(card(withStock.name).querySelector('.product-content').compareDocumentPosition(meta(withStock.name)) & 4, 'datoane skal stå nederst i kortet');
    dom.window.close();
  } finally {
    await writeFile(path, original);
    await rm(destination, { recursive: true, force: true });
  }
});

test('CMS-en krev fødselsdato og lèt varelager bli registrert per produkt', async () => {
  const config = await readFile('static/admin/config.yml', 'utf8');
  assert.match(config, /name: fodselsdato, widget: datetime, date_format: 'YYYY-MM-DD', time_format: false, default: '', required: true/);
  assert.equal(await readFile('public/admin/config.yml', 'utf8'), config, 'bygget skal publisere CMS-konfigurasjonen');
  assert.match(config, /name: lager, widget: number, value_type: int, min: 0, required: false/);
  assert.match(config, /name: varetelling, widget: string, required: false/);
});

test('CMS-en viser ikkje førehandsvising for innhaldet', async () => {
  const config = await readFile('static/admin/config.yml', 'utf8');
  assert.match(config, /editor:\n\s+preview: false/);
});

test('kategorivalet i CMS-et er ei liste over kategoriane som er i bruk', async () => {
  const config = await readFile('static/admin/config.yml', 'utf8');
  const options = config.match(/name: kategori, widget: select, options: \[(.*)\]/)[1];
  const selectable = options.split(/',\s*'/).map(option => option.replace(/^'|'$/g, ''));
  const products = await readFile('data/produkt.yml', 'utf8');
  const used = [...new Set([...products.matchAll(/^\s+kategori: (.+)$/gm)].map(match => match[1].trim().replace(/^['"]|['"]$/g, '')))];
  assert.deepEqual(selectable.slice().sort(), used.sort());
});
