const logTable = document.querySelector('#logg-table');
const logStatus = document.querySelector('#logg-status');
const logYear = document.querySelector('#logg-year');
const money = amount => new Intl.NumberFormat('nn-NO', { style: 'currency', currency: 'NOK' }).format(amount);

if (logTable) loadLog();

async function loadLog() {
  const year = Number(new URLSearchParams(window.location.search).get('year')) || Number(logYear.value);
  logYear.value = String(year);
  logStatus.textContent = 'Hentar utdelingar …';

  let deliveries;
  try {
    const response = await fetch(`/.netlify/functions/eksport?year=${year}&format=json`);
    if (!response.ok) throw new Error(`tenaren svara ${response.status}`);
    deliveries = (await response.json()).deliveries ?? [];
  } catch (error) {
    console.error('Kunne ikkje hente utdelingane', error);
    logStatus.textContent = 'Kunne ikkje hente utdelingane. Prøv att seinare, eller meld frå til administratoren.';
    return;
  }

  renderLog(deliveries, year);
}

function renderLog(deliveries, year) {
  if (!deliveries.length) {
    logStatus.textContent = `Ingen utdelingar registrerte i ${year}.`;
    return;
  }

  logTable.tBodies[0].replaceChildren(...deliveries.map(deliveryRow));
  logTable.tFoot.replaceChildren(totalRow(deliveries));
  logTable.hidden = false;
  logStatus.textContent = `${deliveries.length} ${deliveries.length === 1 ? 'utdeling' : 'utdelingar'} i ${year}.`;
}

function deliveryRow(delivery) {
  const row = document.createElement('tr');
  row.append(
    cell(dateText(delivery.date)),
    cell(shooterText(delivery)),
    productCell(delivery.products),
    cell(money(delivery.total), 'num'),
    cell(delivery.handedOutBy),
  );

  return row;
}

function totalRow(deliveries) {
  const label = cell('Sum');
  label.colSpan = 3;

  const row = document.createElement('tr');
  row.append(label, cell(money(deliveries.reduce((sum, delivery) => sum + delivery.total, 0)), 'num'), cell(''));

  return row;
}

function productCell(products) {
  const element = document.createElement('td');
  for (const product of products) {
    const line = document.createElement('div');
    line.textContent = `${product.namn}: ${product.quantity} ${product.unit} × ${money(product.unitPrice)} = ${money(product.price)}`;
    element.append(line);
  }

  return element;
}

function cell(text, className) {
  const element = document.createElement('td');
  if (className) element.className = className;
  element.textContent = text;

  return element;
}

function shooterText(delivery) {
  return delivery.shooterId ? `${delivery.shooter} (${delivery.shooterId})` : delivery.shooter;
}

function dateText(date) {
  return date.split('-').reverse().join('.');
}
