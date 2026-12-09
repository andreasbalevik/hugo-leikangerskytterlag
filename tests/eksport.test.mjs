import { test } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import exportDistribution, { buildRows, buildWorkbook, hasMemberAccess, parseYear } from '../netlify/functions/eksport.mts';

const siteUrl = 'https://leikanger.example/';
const handlerContext = { site: { id: 'site-1' } };
const exportUrl = `${siteUrl}.netlify/functions/eksport`;
const submissions = [
  {
    id: 'submission-1',
    created_at: '2026-03-04T09:15:00.000Z',
    data: {
      mottakar: 'Andreas Balevik',
      utdelar: 'medlem@example.no',
      produkt: JSON.stringify([
        { namn: 'Kuler 6.5x55', pris: 100, eining: 'stk', tal: 1 },
        { namn: 'Krutt N19', pris: 100, eining: 'kg', tal: 2 },
      ]),
    },
  },
  {
    id: 'submission-2',
    created_at: '2025-12-31T23:30:00.000Z',
    data: {
      mottakar: 'Olav Skarsbø',
      utdelar: 'medlem@example.no',
      produkt: JSON.stringify([{ namn: 'Geco 22LR', pris: 1.33, eining: 'stk', tal: 7 }]),
    },
  },
];

// Netlify-runtime og Forms-API-et står utanfor testen: berre svara er etterlikna.
function useNetlifyRuntime({ signedIn = true, roles = ['medlem'], formFound = true, submissionPages = [submissions] } = {}) {
  const realNetlify = globalThis.Netlify;
  const realFetch = globalThis.fetch;

  globalThis.Netlify = {
    context: { url: siteUrl, cookies: { get: name => (signedIn && name === 'nf_jwt' ? sessionToken() : null) } },
    env: { get: () => 'api-token' },
  };
  globalThis.fetch = async url => {
    const { origin, pathname, searchParams } = new URL(url);
    if (pathname === '/.netlify/identity/user') return Response.json({ id: 'user-1', email: 'medlem@example.no', app_metadata: { roles } });
    if (pathname === '/api/v1/sites/site-1/forms') return Response.json(formFound ? [{ id: 'form-1', name: 'utdeling' }] : []);
    if (pathname === '/api/v1/forms/form-1/submissions') {
      const page = Number(searchParams.get('page') ?? 1);
      const headers = submissionPages[page] ? { link: `<${origin}${pathname}?per_page=100&page=${page + 1}>; rel="next"` } : undefined;

      return Response.json(submissionPages[page - 1] ?? [], { headers });
    }
    throw new Error(`Uventa førespurnad i testen: ${url}`);
  };

  return () => {
    globalThis.Netlify = realNetlify;
    globalThis.fetch = realFetch;
  };
}

function sessionToken() {
  const payload = Buffer.from(JSON.stringify({ sub: 'user-1', email: 'medlem@example.no', exp: 4102444800 })).toString('base64url');

  return `header.${payload}.signature`;
}

function exportRequest(query) {
  return new Request(`${exportUrl}?${query}`);
}

async function readSheet(response) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(await response.arrayBuffer()));

  return workbook.worksheets[0];
}

test('gir tilgang berre til brukarar med medlemsrolla', () => {
  assert.equal(hasMemberAccess({ roles: ['medlem'] }), true);
  assert.equal(hasMemberAccess({ roles: ['admin'] }), false);
  assert.equal(hasMemberAccess({ roles: [] }), false);
  assert.equal(hasMemberAccess({}), false);
  assert.equal(hasMemberAccess(null), false);
});

test('godtek berre fire-sifra årstal i gyldig område', () => {
  assert.equal(parseYear('2026'), 2026);
  assert.equal(parseYear('26'), null);
  assert.equal(parseYear(''), null);
  assert.equal(parseYear(null), null);
  assert.equal(parseYear('1899'), null);
});

test('byggjer éi rad per produkt med skyttar, mengd, stk pris, pris og utdelar', () => {
  const rows = buildRows([submissions[0]], 2026);

  assert.deepEqual(rows.map(row => [row.shooter, row.date, row.type, row.quantity, row.unitPrice, row.price, row.handedOutBy]), [
    ['Andreas Balevik', '2026-03-04', 'Kuler 6.5x55', 1, 100, 100, 'medlem@example.no'],
    ['Andreas Balevik', '2026-03-04', 'Krutt N19', 2, 100, 200, 'medlem@example.no'],
  ]);
});

test('plasserer utdelinga på nyttårsnatta i det nye året', () => {
  const rows = buildRows(submissions, 2026);

  assert.equal(rows.length, 3);
  assert.equal(rows[0].shooter, 'Olav Skarsbø');
  assert.equal(rows[0].date, '2026-01-01');
  assert.equal(buildRows(submissions, 2025).length, 0);
});

test('rundar radprisen til øre', () => {
  const rows = buildRows([submissions[1]], 2026);

  assert.equal(rows[0].price, 9.31);
});

test('skriv regnearket med kolonnane og verdiane frå radene', async () => {
  const sheet = await readSheet(new Response(await buildWorkbook(buildRows([submissions[0]], 2026), 2026)));

  assert.equal(sheet.name, 'Utdeling 2026');
  assert.deepEqual(sheet.getRow(1).values.slice(1), ['Skyttar', 'Dato', 'Type', 'Antall', 'Stk pris', 'Pris', 'Utdelar']);
  assert.deepEqual(sheet.getRow(2).values.slice(1), ['Andreas Balevik', new Date('2026-03-04T00:00:00.000Z'), 'Kuler 6.5x55', 1, 100, 100, 'medlem@example.no']);
});

test('nektar nedlasting utan innlogging', async t => {
  t.after(useNetlifyRuntime({ signedIn: false }));

  const response = await exportDistribution(exportRequest('year=2026'), handlerContext);

  assert.equal(response.status, 401);
});

test('nektar nedlasting for brukar utan medlemsrolle', async t => {
  t.after(useNetlifyRuntime({ roles: ['admin'] }));

  const response = await exportDistribution(exportRequest('year=2026'), handlerContext);

  assert.equal(response.status, 403);
  assert.equal((await response.text()).includes('Balevik'), false);
});

test('nektar nedlasting for ugyldig årstal', async t => {
  t.after(useNetlifyRuntime());

  const response = await exportDistribution(exportRequest('year=2026-03'), handlerContext);

  assert.equal(response.status, 400);
});

test('lastar ned regnearket for det valde året', async t => {
  t.after(useNetlifyRuntime());

  const response = await exportDistribution(exportRequest('year=2026'), handlerContext);
  const sheet = await readSheet(response);

  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-disposition'), /utdeling-2026\.xlsx/);
  assert.equal(sheet.rowCount, 4);
  assert.equal(sheet.getRow(2).getCell(1).value, 'Olav Skarsbø');
});

test('tek med innsendingar frå alle sider i Forms-API-et', async t => {
  t.after(useNetlifyRuntime({ submissionPages: [[submissions[0]], [submissions[1]]] }));

  const response = await exportDistribution(exportRequest('year=2026'), handlerContext);
  const sheet = await readSheet(response);

  assert.equal(response.status, 200);
  assert.equal(sheet.rowCount, 4);
  assert.deepEqual([sheet.getRow(2).getCell(1).value, sheet.getRow(4).getCell(1).value], ['Olav Skarsbø', 'Andreas Balevik']);
});

test('svarar med feilmelding når skjemaet ikkje finst', async t => {
  t.after(useNetlifyRuntime({ formFound: false }));

  const response = await exportDistribution(exportRequest('year=2026'), handlerContext);

  assert.equal(response.status, 502);
  assert.match(await response.text(), /Kunne ikkje hente utdelingar/);
});
