import { getUser } from '@netlify/identity';

const apiBase = 'https://api.netlify.com/api/v1';
const formName = 'utdeling';
// sv-SE gir YYYY-MM-DD, så datocella vert eintydig same kva nettlesaren viser
const osloDateFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Oslo', year: 'numeric', month: '2-digit', day: '2-digit' });
// Skjema-IDen for eit område endrar seg ikkje; cachen lever så lenge instansen er varm.
const formIdBySite = new Map();
const productDataMessage = 'Ei innsending har ugyldig produktdata, så utdelingane kan ikkje reknast ut. Meld frå til administratoren.';

export default async function exportDistribution(req, context) {
  const user = await getUser();

  if (!user) return textResponse('Logg inn for å laste ned utdelingar.', 401);
  if (!hasMemberAccess(user)) return textResponse('Kontoen manglar tilgang til utdelingar.', 403);

  const url = new URL(req.url);
  const year = parseYear(url.searchParams.get('year'));
  if (year === null) return textResponse('Oppgi eit årstal mellom 2000 og 2100, til dømes ?year=2026.', 400);

  const token = Netlify.env.get('NETLIFY_API_TOKEN');
  if (!token) return textResponse('Eksporten er ikkje sett opp: miljøvariabelen NETLIFY_API_TOKEN manglar.', 500);

  let submissions;
  try {
    submissions = await fetchSubmissions(context.site.id, token);
  } catch (error) {
    console.error('Kunne ikkje hente forminnsendingar', error);
    return textResponse('Kunne ikkje hente utdelingar frå Netlify. Prøv att seinare.', 502);
  }

  if (url.searchParams.get('format') === 'json') {
    try {
      return jsonResponse(buildLog(submissions, year), year);
    } catch (error) {
      console.error('Kunne ikkje byggje loggen', error);
      return textResponse(productDataMessage, 500);
    }
  }

  let file;
  try {
    file = await buildWorkbook(buildRows(submissions, year), year);
  } catch (error) {
    console.error('Kunne ikkje byggje eksporten', error);
    return textResponse(productDataMessage, 500);
  }

  return new Response(file, {
    headers: {
      'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'content-disposition': `attachment; filename="utdeling-${year}.xlsx"`,
      'cache-control': 'no-store',
    },
  });
}

export function hasMemberAccess(user) {
  return Array.isArray(user?.roles) && user.roles.includes('medlem');
}

export function parseYear(value) {
  if (!/^\d{4}$/.test(value ?? '')) return null;

  const year = Number(value);

  return year >= 2000 && year <= 2100 ? year : null;
}

export function buildRows(submissions, year) {
  const rows = [];

  for (const { submission, date, products } of datedSubmissions(submissions, year)) {
    for (const line of products) {
      rows.push({
        shooter: String(submission.data?.mottakar ?? ''),
        date,
        type: String(line.namn ?? ''),
        quantity: line.tal,
        unitPrice: line.pris,
        price: roundToOre(line.pris * line.tal),
        handedOutBy: String(submission.data?.utdelar ?? ''),
      });
    }
  }

  return rows.sort((first, second) => first.date.localeCompare(second.date));
}

export function buildLog(submissions, year) {
  return datedSubmissions(submissions, year)
    .map(({ submission, date, products }) => ({
      date,
      shooter: String(submission.data?.mottakar ?? ''),
      shooterId: String(submission.data?.skyttarid ?? ''),
      handedOutBy: String(submission.data?.utdelar ?? ''),
      products: products.map(line => ({
        namn: String(line.namn ?? ''),
        quantity: line.tal,
        unit: String(line.eining ?? 'stk'),
        unitPrice: line.pris,
        price: roundToOre(line.pris * line.tal),
      })),
      total: roundToOre(products.reduce((sum, line) => sum + line.pris * line.tal, 0)),
    }))
    .sort((first, second) => second.date.localeCompare(first.date));
}

function datedSubmissions(submissions, year) {
  const dated = [];

  for (const submission of submissions) {
    const date = osloDate(submission?.created_at);
    if (!date || !date.startsWith(`${year}-`)) continue;

    dated.push({ submission, date, products: readProductLines(submission) });
  }

  return dated;
}

export async function buildWorkbook(rows, year) {
  // ExcelJS er tungt (megabyte) og trengst berre ved nedlasting; last det først då,
  // så JSON-loggen held kaldstarten liten.
  const { default: ExcelJS } = await import('exceljs');
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(`Utdeling ${year}`);
  sheet.columns = columnDefinitions();
  sheet.getRow(1).font = { bold: true };
  sheet.addRows(rows.map(row => ({ ...row, date: new Date(`${row.date}T00:00:00Z`) })));

  return Buffer.from(await workbook.xlsx.writeBuffer());
}

async function fetchSubmissions(siteId, token) {
  const form = await fetchForm(siteId, token);
  const submissions = [];
  let page = `${apiBase}/forms/${form.id}/submissions?per_page=100`;

  while (page) {
    const { body, next } = await fetchJson(page, token);
    submissions.push(...body);
    page = next;
  }

  return submissions;
}

async function fetchForm(siteId, token) {
  const cachedId = formIdBySite.get(siteId);

  if (cachedId) return { id: cachedId };

  const { body: forms } = await fetchJson(`${apiBase}/sites/${siteId}/forms`, token);
  const form = forms.find(candidate => candidate.name === formName);

  if (!form) throw new Error(`Fann ikkje skjemaet ${formName}`);

  formIdBySite.set(siteId, form.id);

  return form;
}

async function fetchJson(url, token) {
  const response = await fetch(url, { headers: { authorization: `Bearer ${token}` } });

  if (!response.ok) throw new Error(`${url} svara ${response.status}`);

  return { body: await response.json(), next: nextPage(response.headers.get('link')) };
}

function nextPage(linkHeader) {
  const next = (linkHeader ?? '').split(',').find(part => part.includes('rel="next"'));
  const match = next?.match(/<([^>]+)>/);

  return match ? match[1] : null;
}

function readProductLines(submission) {
  const reference = `innsending ${submission?.id ?? '(ukjend id)'}`;
  let lines;

  try {
    lines = JSON.parse(submission.data?.produkt ?? '');
  } catch {
    throw new Error(`Ugyldig produktdata i ${reference}`);
  }

  if (!Array.isArray(lines)) throw new Error(`Ugyldig produktdata i ${reference}`);

  return lines.map(line => {
    const quantity = Number(line?.tal);
    const unitPrice = Number(line?.pris);

    if (!Number.isInteger(quantity) || !Number.isFinite(unitPrice)) {
      throw new Error(`Ugyldig produktlinje i ${reference}`);
    }

    return { namn: line.namn, tal: quantity, pris: unitPrice, eining: line.eining };
  });
}

function osloDate(value) {
  const timestamp = new Date(value);
  if (Number.isNaN(timestamp.getTime())) return null;

  return osloDateFormat.format(timestamp);
}

function roundToOre(amount) {
  return Math.round(amount * 100) / 100;
}

function columnDefinitions() {
  return [
    { header: 'Skyttar', key: 'shooter', width: 24 },
    { header: 'Dato', key: 'date', width: 12, style: { numFmt: 'dd.mm.yyyy' } },
    { header: 'Type', key: 'type', width: 34 },
    { header: 'Antall', key: 'quantity', width: 10, style: { numFmt: '#,##0' } },
    { header: 'Stk pris', key: 'unitPrice', width: 12, style: { numFmt: '#,##0.00' } },
    { header: 'Pris', key: 'price', width: 12, style: { numFmt: '#,##0.00' } },
    { header: 'Utdelar', key: 'handedOutBy', width: 24 },
  ];
}

function jsonResponse(deliveries, year) {
  return new Response(JSON.stringify({ year, deliveries }), {
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

function textResponse(message, status) {
  return new Response(message, {
    status,
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
  });
}
