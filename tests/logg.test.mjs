import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';

const script = await readFile('src/logg.js', 'utf8');
const money = amount => new Intl.NumberFormat('nn-NO', { style: 'currency', currency: 'NOK' }).format(amount);
const productLine = product => `${product.namn}: ${product.quantity} ${product.unit} × ${money(product.unitPrice)} = ${money(product.price)}`;
const deliveries = [
  {
    date: '2026-03-04',
    shooter: 'Andreas Balevik',
    shooterId: '42',
    handedOutBy: 'medlem@example.no',
    total: 300,
    products: [
      { namn: 'Kuler 6.5x55', quantity: 1, unit: 'stk', unitPrice: 100, price: 100 },
      { namn: 'Krutt N19', quantity: 2, unit: 'kg', unitPrice: 100, price: 200 },
    ],
  },
  {
    date: '2026-01-01',
    shooter: 'Olav Skarsbø',
    shooterId: '',
    handedOutBy: 'medlem@example.no',
    total: 9.31,
    products: [{ namn: 'Geco 22LR', quantity: 7, unit: 'stk', unitPrice: 1.33, price: 9.31 }],
  },
];

const tick = () => new Promise(resolve => setTimeout(resolve, 0));

async function page({ ok = true, status = 200, body = { year: 2026, deliveries } } = {}, url = 'https://example.no/logg/?year=2026') {
  const html = await readFile('public/logg/index.html', 'utf8');
  const dom = new JSDOM(html, { url, runScripts: 'outside-only' });
  const requested = [];
  dom.window.fetch = async requestUrl => {
    requested.push(requestUrl);

    return { ok, status, json: async () => body };
  };
  dom.window.eval(script);
  await tick();

  return { window: dom.window, requested };
}

test('visar éi rad per utdeling med produkta, summen og utdelaren', async () => {
  const { window } = await page();
  const document = window.document;
  const rows = [...document.querySelectorAll('#logg-table tbody tr')];

  assert.equal(document.querySelector('#logg-table').hidden, false);
  assert.equal(rows.length, 2);
  assert.deepEqual([...rows[0].cells].map(cell => cell.textContent), ['04.03.2026', 'Andreas Balevik (42)', deliveries[0].products.map(productLine).join(''), money(300), 'medlem@example.no']);
  assert.equal(rows[1].cells[1].textContent, 'Olav Skarsbø');
  assert.equal(document.querySelector('#logg-table tfoot').textContent, `Sum${money(309.31)}`);
  assert.equal(document.querySelector('#logg-status').textContent, '2 utdelingar i 2026.');
  window.close();
});

test('hentar loggen for året i adressa og viser det i årfeltet', async () => {
  const { window, requested } = await page({ body: { year: 2025, deliveries: [] } }, 'https://example.no/logg/?year=2025');

  assert.deepEqual(requested, ['/.netlify/functions/eksport?year=2025&format=json']);
  assert.equal(window.document.querySelector('#logg-year').value, '2025');
  window.close();
});

test('forklarar tomt år i staden for å vise ein tom tabell', async () => {
  const { window } = await page({ body: { year: 2026, deliveries: [] } });
  const document = window.document;

  assert.equal(document.querySelector('#logg-status').textContent, 'Ingen utdelingar registrerte i 2026.');
  assert.equal(document.querySelector('#logg-table').hidden, true);
  assert.equal(document.querySelectorAll('#logg-table tbody tr').length, 0);
  window.close();
});

test('seier frå når loggen ikkje kan hentast og viser ingen utdelingar', async () => {
  const { window } = await page({ ok: false, status: 401 });
  const document = window.document;

  assert.match(document.querySelector('#logg-status').textContent, /Kunne ikkje hente utdelingane/);
  assert.equal(document.querySelector('#logg-table').hidden, true);
  assert.equal(document.querySelectorAll('#logg-table tbody tr').length, 0);
  window.close();
});
