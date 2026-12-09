import { test } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import exportDistribution, { buildLog, buildRows, buildWorkbook, hasMemberAccess, parseYear } from '../netlify/functions/eksport.mts';

const siteUrl = 'https://leikanger.example/';
const handlerContext = { site: { id: 'site-1' } };
const exportUrl = `${siteUrl}.netlify/functions/eksport`;
const submissions = [
  {
    id: 'submission-1',
    created_at: '2026-03-04T09:15:00.000Z',
    data: {
      mottakar: 'Andreas Balevik',
      skyttarid: '42',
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
  const requests = [];

  globalThis.Netlify = {
    context: { url: siteUrl, cookies: { get: name => (signedIn && name === 'nf_jwt' ? sessionToken() : null) } },
    env: { get: () => 'api-token' },
  };
  globalThis.fetch = async url => {
    requests.push(String(url));
    const { origin, pathname, searchParams } = new URL(url);
    if (pathname === '/.netlify/identity/user') return Response.json({ id: 'user-1', email: 'medlem@example.no', app_metadata: { roles } });
    if (/^\/api\/v1\/sites\/[^/]+\/forms$/.test(pathname)) return Response.json(formFound ? [{ id: 'form-1', name: 'utdeling' }] : []);
    if (pathname === '/api/v1/forms/form-1/submissions') {
      const page = Number(searchParams.get('page') ?? 1);
      const headers = submissionPages[page] ? { link: `<${origin}${pathname}?per_page=100&page=${page + 1}>; rel="next"` } : undefined;

      return Response.json(submissionPages[page - 1] ?? [], { headers });
    }
    throw new Error(`Uventa førespurnad i testen: ${url}`);
  };

  return {
    restore: () => {
      globalThis.Netlify = realNetlify;
      globalThis.fetch = realFetch;
    },
    requests,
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

test('byggjer éi loggrad per utdeling, med produkta og summen, nyaste først', () => {
  const log = buildLog(submissions, 2026);

  assert.deepEqual(log.map(delivery => [delivery.date, delivery.shooter, delivery.shooterId, delivery.total]), [
    ['2026-03-04', 'Andreas Balevik', '42', 300],
    ['2026-01-01', 'Olav Skarsbø', '', 9.31],
  ]);
  assert.deepEqual(log[0].products, [
    { namn: 'Kuler 6.5x55', quantity: 1, unit: 'stk', unitPrice: 100, price: 100 },
    { namn: 'Krutt N19', quantity: 2, unit: 'kg', unitPrice: 100, price: 200 },
  ]);
  assert.equal(log[1].handedOutBy, 'medlem@example.no');
});

test('svarar med loggen som JSON når format=json', async t => {
  t.after(useNetlifyRuntime().restore);

  const response = await exportDistribution(exportRequest('year=2026&format=json'), handlerContext);
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /application\/json/);
  assert.equal(response.headers.get('content-disposition'), null);
  assert.equal(body.year, 2026);
  assert.deepEqual(body.deliveries.map(delivery => delivery.shooter), ['Andreas Balevik', 'Olav Skarsbø']);
});

test('nektar JSON-loggen utan innlogging og rører ikkje utdelingsdata', async t => {
  const runtime = useNetlifyRuntime({ signedIn: false });
  t.after(runtime.restore);

  const response = await exportDistribution(exportRequest('year=2026&format=json'), handlerContext);

  assert.equal(response.status, 401);
  assert.deepEqual(runtime.requests, []);
});

test('nektar nedlasting utan innlogging og rører ikkje utdelingsdata', async t => {
  const runtime = useNetlifyRuntime({ signedIn: false });
  t.after(runtime.restore);

  const response = await exportDistribution(exportRequest('year=2026'), handlerContext);

  assert.equal(response.status, 401);
  assert.deepEqual(runtime.requests, []);
  assert.equal((await response.text()).includes('Balevik'), false);
});

test('nektar nedlasting for brukar utan medlemsrolle', async t => {
  const runtime = useNetlifyRuntime({ roles: ['admin'] });
  t.after(runtime.restore);

  const response = await exportDistribution(exportRequest('year=2026'), handlerContext);

  assert.equal(response.status, 403);
  assert.equal((await response.text()).includes('Balevik'), false);
  assert.deepEqual(runtime.requests.filter(url => url.includes('api.netlify.com')), []);
});

test('nektar nedlasting for ugyldig årstal', async t => {
  const runtime = useNetlifyRuntime();
  t.after(runtime.restore);

  const response = await exportDistribution(exportRequest('year=2026-03'), handlerContext);

  assert.equal(response.status, 400);
  assert.deepEqual(runtime.requests.filter(url => url.includes('api.netlify.com')), []);
});

test('lastar ned regnearket for det valde året', async t => {
  t.after(useNetlifyRuntime().restore);

  const response = await exportDistribution(exportRequest('year=2026'), handlerContext);
  const sheet = await readSheet(response);

  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-disposition'), /utdeling-2026\.xlsx/);
  assert.equal(sheet.rowCount, 4);
  assert.equal(sheet.getRow(2).getCell(1).value, 'Olav Skarsbø');
});

test('tek med innsendingar frå alle sider i Forms-API-et', async t => {
  t.after(useNetlifyRuntime({ submissionPages: [[submissions[0]], [submissions[1]]] }).restore);

  const response = await exportDistribution(exportRequest('year=2026'), handlerContext);
  const sheet = await readSheet(response);

  assert.equal(response.status, 200);
  assert.equal(sheet.rowCount, 4);
  assert.deepEqual([sheet.getRow(2).getCell(1).value, sheet.getRow(4).getCell(1).value], ['Olav Skarsbø', 'Andreas Balevik']);
});

test('hentar skjemaet berre éin gong per område, men innsendingane kvar gong', async t => {
  const runtime = useNetlifyRuntime();
  t.after(runtime.restore);
  // Eigen site-ID så cachen frå andre testar ikkje tel med.
  const cacheContext = { site: { id: 'site-cache-test' } };

  const first = await exportDistribution(exportRequest('year=2026&format=json'), cacheContext);
  const second = await exportDistribution(exportRequest('year=2026&format=json'), cacheContext);

  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  assert.equal(runtime.requests.filter(url => url.includes('/sites/site-cache-test/forms')).length, 1);
  assert.equal(runtime.requests.filter(url => url.includes('/forms/form-1/submissions')).length, 2);
});

test('svarar med feilmelding når skjemaet ikkje finst', async t => {
  t.after(useNetlifyRuntime({ formFound: false }).restore);

  // Eigen site-ID; site-1 sin skjema-ID kan alt liggje i cachen frå tidlegare testar.
  const response = await exportDistribution(exportRequest('year=2026'), { site: { id: 'site-utan-skjema' } });

  assert.equal(response.status, 502);
  assert.match(await response.text(), /Kunne ikkje hente utdelingar/);
});
