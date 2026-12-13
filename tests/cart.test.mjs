import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';

const script = (await readFile('src/app.js', 'utf8')).replace(
  "import { getUser, logout } from '@netlify/identity';",
  "const getUser = async () => ({ email: 'utdelar@example.no' }); const logout = async () => {};",
).replace("window.location.assign('/')", "window.__destination = '/'");

function installDialogSupport(window) {
  window.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  window.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); this.dispatchEvent(new window.Event('close')); };
}

async function page(path, cart, people) {
  const html = await readFile(path, 'utf8');
  const dom = new JSDOM(html, { url: 'https://example.no/', runScripts: 'outside-only' });
  if (cart) dom.window.sessionStorage.setItem('handlekorg', cart);
  if (people) dom.window.document.querySelector('#people').innerHTML = people;
  installDialogSupport(dom.window);
  dom.window.eval(script);
  return dom.window;
}

const tick = () => new Promise(resolve => setTimeout(resolve, 0));

function addProduct(window, button, amount = 1) {
  button.click();
  window.document.querySelector('#product-quantity').value = String(amount);
  window.document.querySelector('#product-form').dispatchEvent(new window.Event('submit', { cancelable: true }));
}

test('utilgjengeleg lagring gir ei forklaring og hindrar tillegging', async () => {
  const html = await readFile('public/index.html', 'utf8');
  const dom = new JSDOM(html, { url: 'https://example.no/', runScripts: 'outside-only' });
  const window = dom.window;
  Object.defineProperty(window, 'sessionStorage', { get() { throw new window.DOMException('Storage disabled', 'SecurityError'); } });
  window.eval(script);
  assert.match(window.document.querySelector('#storage-error').textContent, /kan ikkje lagrast/);
  assert.equal(window.document.querySelector('.add-product').disabled, true);
  window.close();
});

test('knappen stadfestar kvar tillegging og blir klar til bruk igjen', async () => {
  const window = await page('public/index.html');
  const button = window.document.querySelector('.add-product');
  const check = button.querySelector('.added-check');
  assert.equal(check.hasAttribute('hidden'), true);
  addProduct(window, button);
  assert.equal(check.hasAttribute('hidden'), false);
  assert.match(button.textContent, /Lagt i handlekorga/);
  assert.equal(window.document.querySelector('#cart-count').classList.contains('cart-updated'), true);
  assert.equal(button.parentElement.querySelector('[role=status]').textContent, `${button.dataset.name}: 1 stk i handlekorga.`);
  addProduct(window, button);
  assert.equal(window.document.querySelector('#cart-count').textContent, '1');
  assert.equal(button.parentElement.querySelector('[role=status]').textContent, `${button.dataset.name}: 2 stk i handlekorga.`);
  await new Promise(resolve => setTimeout(resolve, 1600));
  assert.equal(check.hasAttribute('hidden'), true);
  assert.match(button.textContent, /Legg i handlekorga/);
  window.close();
});

test('dialogen legg berre gyldige tal til og avbryt utan å endre handlekorga', async () => {
  const window = await page('public/index.html');
  const button = window.document.querySelector('.add-product');
  button.focus();
  button.click();
  const dialog = window.document.querySelector('#product-dialog');
  const quantity = window.document.querySelector('#product-quantity');
  assert.equal(dialog.open, true);
  assert.equal(window.document.querySelector('#dialog-title').textContent, button.dataset.name);
  assert.match(window.document.querySelector('#dialog-price').textContent, /inkl\. mva/);
  assert.equal(window.document.activeElement, quantity);
  for (const invalid of ['0', '-1', '1.5', '9007199254740992', '']) {
    quantity.value = invalid;
    window.document.querySelector('#product-form').dispatchEvent(new window.Event('submit', { cancelable: true }));
    assert.equal(quantity.getAttribute('aria-invalid'), 'true');
    assert.equal(window.document.querySelector('#cart-count').textContent, '0');
  }
  window.document.querySelector('#product-cancel').click();
  assert.equal(dialog.open, false);
  assert.equal(window.document.activeElement, button);
  assert.equal(window.document.querySelector('#cart-count').textContent, '0');
  addProduct(window, button, 4);
  assert.equal(window.document.querySelector('#cart-count').textContent, '1');
  assert.equal(dialog.open, false);
  addProduct(window, button, 3);
  assert.equal(window.document.querySelector('#cart-count').textContent, '1');
  window.close();
});

test('teljaren viser ulike produkt, ikkje samla mengd', async () => {
  const window = await page('public/index.html');
  const [first, second] = window.document.querySelectorAll('.add-product');
  addProduct(window, first, 4);
  assert.equal(window.document.querySelector('#cart-count').textContent, '1');
  addProduct(window, second, 2);
  assert.equal(window.document.querySelector('#cart-count').textContent, '2');
  assert.equal(window.document.querySelector('#cart-link').getAttribute('aria-label'), 'Handlekorg, 2 produkt');
  assert.match(window.document.querySelector('#cart-link').textContent, /Handlekorg\s*2/);
  const cart = window.sessionStorage.getItem('handlekorg');
  const checkout = await page('public/handlekorg/index.html', cart);
  checkout.document.querySelector('#cart button').click();
  assert.equal(checkout.document.querySelector('#cart-count').textContent, '2');
  for (let i = 0; i < 3; i++) checkout.document.querySelector('#cart button').click();
  assert.equal(checkout.document.querySelector('#cart-count').textContent, '1');
  window.close(); checkout.close();
});

test('dialogen viser priseining for krutt', async () => {
  const window = await page('public/index.html');
  const button = [...window.document.querySelectorAll('.add-product')].find(element => element.dataset.unit === 'kg');
  button.click();
  assert.match(window.document.querySelector('#dialog-price').textContent, /per kg/);
  assert.equal(window.document.querySelector('#quantity-label').textContent, 'Mengd (kg)');
  window.close();
});

test('produkt blir med til handlekorga, og blir berre fjerna etter vellukka innsending', async () => {
  const home = await page('public/index.html');
  const add = home.document.querySelector('.add-product');
  addProduct(home, add, 2);
  assert.equal(home.document.querySelector('#cart-count').textContent, '1');
  assert.ok(home.document.querySelector('[data-site-header] #cart-link'));
  assert.equal(home.document.querySelector('#distribution'), null);

  const html = await readFile('public/handlekorg/index.html', 'utf8');
  const dom = new JSDOM(html, { url: 'https://example.no/', runScripts: 'outside-only' });
  const window = dom.window;
  window.document.querySelector('#people').innerHTML = '<span data-name="Ola" data-email="ola@example.no" data-id="123" data-fodselsdato="1990-01-01"></span>';
  window.sessionStorage.setItem('handlekorg', home.sessionStorage.getItem('handlekorg'));
  installDialogSupport(window);
  window.eval(script);
  assert.equal(window.document.querySelector('#cart-count').textContent, '1');
  assert.equal(window.document.querySelector('.cart-quantity').textContent, '2');
  window.document.querySelector('#cart button:nth-of-type(2)').click();
  assert.equal(window.document.querySelector('#cart-count').textContent, '1');
  assert.equal(window.document.querySelector('.cart-quantity').textContent, '3');
  assert.match(window.document.querySelector('#cart-feedback').textContent, /3 i handlekorga/);
  assert.equal(window.document.activeElement.getAttribute('aria-label'), `Legg til éin ${add.dataset.name}`);
  window.document.querySelector('#cart button').click();
  window.document.querySelector('#cart button').click();
  assert.equal(window.document.querySelector('#cart-count').textContent, '1');
  assert.equal(window.document.querySelector('.cart-quantity').textContent, '1');
  window.document.querySelector('#search').value = '123';
  window.document.querySelector('#search').dispatchEvent(new window.Event('input'));
  window.document.querySelector('#results button').click();
  const form = window.document.querySelector('#distribution');
  window.fetch = async () => ({ ok: false });
  form.dispatchEvent(new window.Event('submit', { cancelable: true }));
  await tick();
  assert.equal(window.document.querySelector('#cart-count').textContent, '1');
  const dialog = window.document.querySelector('#submission-dialog');
  const message = window.document.querySelector('#submission-message');
  assert.equal(dialog.open, true);
  assert.match(message.textContent, /Kontakt administratoren før du prøver på nytt/);
  assert.equal(message.classList.contains('distribution-error'), true);
  assert.equal(window.document.querySelector('#submission-retry'), null);
  assert.match(window.document.querySelector('#selected').textContent, /Ola/);
  window.document.querySelector('#submission-close').click();
  assert.equal(dialog.open, false);
  window.fetch = async (_url, options) => {
    assert.equal(options.body.get('epost'), 'ola@example.no');
    assert.equal(options.body.get('fodselsdato'), '1990-01-01');
    assert.equal(JSON.parse(options.body.get('produkt'))[0].tal, 1);
    assert.equal(options.body.get('produkttekst'), `${add.dataset.name}: 1 ${add.dataset.unit}`);
    return { ok: true };
  };
  form.dispatchEvent(new window.Event('submit', { cancelable: true }));
  await tick();
  assert.equal(window.document.querySelector('#cart-count').textContent, '0');
  assert.equal(window.sessionStorage.getItem('handlekorg'), '[]');
  assert.match(message.textContent, /Utdelinga til Ola er registrert\. 1 vare ·/);
  assert.ok(message.textContent.includes(new Intl.NumberFormat('nn-NO', { style: 'currency', currency: 'NOK' }).format(Number(add.dataset.price))));
  assert.equal(message.classList.contains('distribution-success'), true);
  assert.equal(message.classList.contains('distribution-error'), false);
  assert.equal(window.__destination, undefined);
  window.document.querySelector('#submission-close').click();
  assert.equal(window.__destination, '/');
  const status = window.document.querySelector('#status');
  form.dispatchEvent(new window.Event('submit', { cancelable: true }));
  assert.match(status.textContent, /Vel minst eitt produkt/);
  assert.equal(status.classList.contains('distribution-error'), true);
  home.close(); window.close();
});

test('stadfestinga tel unike produkt, ikkje summen av mengdene', async () => {
  const cart = JSON.stringify([['Kuler', { price: 1.24, quantity: 400 }], ['Krutt', { price: 0.5, unit: 'kg', quantity: 110 }]]);
  const window = await page('public/handlekorg/index.html', cart);
  const search = window.document.querySelector('#search');
  search.value = 'Andreas Balevik';
  search.dispatchEvent(new window.Event('input'));
  window.document.querySelector('#results button').click();
  assert.equal(window.document.querySelector('#cart-count').textContent, '2');
  let submittedFields;
  window.fetch = async (_url, options) => { submittedFields = options.body; return { ok: true }; };
  window.document.querySelector('#distribution').dispatchEvent(new window.Event('submit', { cancelable: true }));
  await tick();
  assert.equal(submittedFields.get('produkttekst'), 'Kuler: 400 stk\nKrutt: 110 kg');
  assert.match(window.document.querySelector('#submission-message').textContent, /2 varer ·/);
  assert.doesNotMatch(window.document.querySelector('#submission-message').textContent, /510/);
  window.close();
});

test('etter feil kan ein lukke og sende på nytt med same innhald', async () => {
  const cart = JSON.stringify([['Kuler', { price: 100, quantity: 1 }]]);
  const window = await page('public/handlekorg/index.html', cart);
  const search = window.document.querySelector('#search');
  search.value = 'Andreas';
  search.dispatchEvent(new window.Event('input'));
  window.document.querySelector('#results button').click();
  let requests = 0;
  window.fetch = async () => { requests++; return { ok: false }; };
  window.document.querySelector('#distribution').dispatchEvent(new window.Event('submit', { cancelable: true }));
  await tick();
  const message = window.document.querySelector('#submission-message');
  const close = window.document.querySelector('#submission-close');
  const dialog = window.document.querySelector('#submission-dialog');
  assert.match(message.textContent, /Kontakt administratoren før du prøver på nytt/);
  assert.equal(window.document.activeElement, close);
  close.click();
  assert.equal(dialog.open, false);
  window.document.querySelector('#distribution').dispatchEvent(new window.Event('submit', { cancelable: true }));
  await tick();
  assert.equal(requests, 2);
  assert.equal(dialog.open, true);
  assert.match(message.textContent, /Kontakt administratoren før du prøver på nytt/);
  assert.equal(message.classList.contains('distribution-error'), true);
  assert.equal(window.sessionStorage.getItem('handlekorg'), cart);
  assert.match(window.document.querySelector('#selected').textContent, /Andreas/);
  assert.equal(window.document.activeElement, close);
  window.close();
});

test('utdeling tek vare på priseining og reknar totalen i øre', async () => {
  const cart = JSON.stringify([['Krutt', { price: 0.1, unit: 'kg', quantity: 1 }], ['Kuler', { price: 0.2, unit: 'stk', quantity: 1 }]]);
  const window = await page('public/handlekorg/index.html', cart);
  assert.match(window.document.querySelector('#cart').textContent, /per kg inkl\. mva/);
  assert.match(window.document.querySelector('#cart').textContent, /1 kg/);
  const search = window.document.querySelector('#search');
  search.value = 'Andreas';
  search.dispatchEvent(new window.Event('input'));
  window.document.querySelector('#results button').click();
  let submitted;
  window.fetch = async (_url, options) => { submitted = options.body; return { ok: true }; };
  window.document.querySelector('#distribution').dispatchEvent(new window.Event('submit', { cancelable: true }));
  await tick();
  assert.equal(submitted.get('total'), '0.3');
  assert.equal(JSON.parse(submitted.get('produkt'))[0].eining, 'kg');
  assert.equal(JSON.parse(submitted.get('produkt'))[1].eining, 'stk');
  window.close();
});

test('manglande mottakar får ei feltfeil og fokus til mottakar er vald', async () => {
  const cart = JSON.stringify([['Kuler', { price: 100, quantity: 1 }]]);
  const window = await page('public/handlekorg/index.html', cart);
  const search = window.document.querySelector('#search');
  const form = window.document.querySelector('#distribution');
  form.dispatchEvent(new window.Event('submit', { cancelable: true }));
  assert.equal(window.document.activeElement, search);
  assert.equal(search.getAttribute('aria-invalid'), 'true');
  assert.match(search.getAttribute('aria-describedby'), /search-error/);
  assert.match(window.document.querySelector('#search-error').textContent, /vel ein mottakar/);
  assert.equal(window.document.querySelector('#status').classList.contains('distribution-error'), true);
  search.value = 'Andreas';
  search.dispatchEvent(new window.Event('input'));
  assert.equal(search.getAttribute('aria-invalid'), 'true');
  window.document.querySelector('#results button').click();
  assert.equal(search.hasAttribute('aria-invalid'), false);
  assert.equal(window.document.querySelector('#search-error').textContent, '');
  window.close();
});

test('tom handlekorg viser eigen feil og peikar tilbake til produkta', async () => {
  const window = await page('public/handlekorg/index.html');
  const search = window.document.querySelector('#search');
  search.value = 'Andreas';
  search.dispatchEvent(new window.Event('input'));
  window.document.querySelector('#results button').click();
  window.document.querySelector('#distribution').dispatchEvent(new window.Event('submit', { cancelable: true }));
  assert.match(window.document.querySelector('#status').textContent, /Legg minst eitt produkt/);
  assert.equal(window.document.activeElement, window.document.querySelector('.back-link'));
  assert.equal(search.hasAttribute('aria-invalid'), false);
  window.close();
});

test('søket skil like namn med skyttar-ID og viser fødselsdato i staden', async () => {
  const html = await readFile('public/handlekorg/index.html', 'utf8');
  const dom = new JSDOM(html, { url: 'https://example.no/', runScripts: 'outside-only' });
  const window = dom.window;
  window.document.querySelector('#people').innerHTML = '<span data-name="Ola" data-id="11" data-fodselsdato="1990-01-01"></span><span data-name="Ola" data-id="22" data-fodselsdato="1991-02-02"></span><span data-name="Kari" data-id=""></span><span data-name="Kari" data-id=""></span><span data-name="Per" data-id="33"></span>';
  window.eval(script);
  const search = window.document.querySelector('#search');
  search.value = 'ola';
  search.dispatchEvent(new window.Event('input'));
  const matches = window.document.querySelectorAll('#results button');
  assert.equal(matches.length, 2);
  assert.match(matches[0].textContent, /Fødd: 1990-01-01/);
  assert.doesNotMatch(matches[0].textContent, /Skyttar-ID/);
  matches[1].click();
  assert.match(window.document.querySelector('#selected').textContent, /Ola – fødd 1991-02-02/);
  assert.equal(window.document.activeElement.id, 'change-recipient');
  window.document.querySelector('#change-recipient').click();
  assert.equal(window.document.activeElement, search);
  search.value = 'per';
  search.dispatchEvent(new window.Event('input'));
  assert.equal(window.document.querySelector('#results button').querySelector('.recipient-detail').textContent, '');
  search.value = 'kari';
  search.dispatchEvent(new window.Event('input'));
  assert.equal(window.document.querySelectorAll('#results button:disabled').length, 2);
  assert.match(window.document.querySelector('#results').textContent, /Kan ikkje skiljast/);
  search.value = 'ukjend';
  search.dispatchEvent(new window.Event('input'));
  assert.match(window.document.querySelector('#search-feedback').textContent, /Ingen treff/);
  window.close();
});

test('mottakar utan skyttar-ID kan veljast og sender tom skyttarid', async () => {
  const cart = JSON.stringify([['Kuler', { price: 100, quantity: 1 }]]);
  const people = '<span data-name="Andreas Balevik" data-email="andreasbalevik@gmail.com" data-id="" data-fodselsdato="1993-11-10"></span>';
  const window = await page('public/handlekorg/index.html', cart, people);
  const search = window.document.querySelector('#search');
  search.value = 'Andreas Balevik';
  search.dispatchEvent(new window.Event('input'));
  window.document.querySelector('#results button').click();
  let submitted;
  window.fetch = async (_url, options) => { submitted = options.body; return { ok: true }; };
  window.document.querySelector('#distribution').dispatchEvent(new window.Event('submit', { cancelable: true }));
  await tick();
  assert.equal(submitted.get('mottakar'), 'Andreas Balevik');
  assert.equal(submitted.get('epost'), 'andreasbalevik@gmail.com');
  assert.equal(submitted.get('skyttarid'), '');
  assert.match(window.document.querySelector('#submission-message').textContent, /registrert/);
  window.close();
});

test('mottakar og varer kan ikkje endrast medan innsendinga går føre seg', async () => {
  const cart = JSON.stringify([['Kuler', { price: 100, quantity: 1 }]]);
  const window = await page('public/handlekorg/index.html', cart);
  const search = window.document.querySelector('#search');
  search.value = 'Andreas';
  search.dispatchEvent(new window.Event('input'));
  window.document.querySelector('#results button').click();
  let finish;
  let requests = 0;
  window.fetch = () => { requests++; return new Promise(resolve => { finish = resolve; }); };
  window.document.querySelector('#distribution').dispatchEvent(new window.Event('submit', { cancelable: true }));
  await tick();
  assert.equal(search.disabled, true);
  assert.equal(window.document.querySelector('#change-recipient').disabled, true);
  assert.equal(window.document.querySelector('#cart button').disabled, true);
  assert.equal(window.document.querySelector('#clear-cart').disabled, true);
  assert.equal(window.document.querySelector('#distribution button').textContent, 'Sender …');
  const dialog = window.document.querySelector('#submission-dialog');
  assert.equal(dialog.open, true);
  assert.equal(window.document.querySelector('#submission-close').disabled, true);
  window.document.querySelector('#distribution').dispatchEvent(new window.Event('submit', { cancelable: true }));
  assert.equal(requests, 1);
  const cancel = new window.Event('cancel', { cancelable: true });
  dialog.dispatchEvent(cancel);
  assert.equal(cancel.defaultPrevented, true);
  finish({ ok: false });
  await tick();
  assert.equal(search.disabled, false);
  assert.equal(window.document.querySelector('#change-recipient').disabled, false);
  assert.equal(window.document.querySelector('#cart button').disabled, false);
  assert.equal(window.document.querySelector('#clear-cart').disabled, false);
  assert.equal(window.document.querySelector('#distribution button').textContent, 'Registrer utdeling');
  assert.equal(window.document.querySelector('#submission-close').disabled, false);
  window.document.querySelector('#submission-close').click();
  assert.equal(dialog.open, false);
  assert.equal(window.__destination, undefined);
  assert.equal(window.sessionStorage.getItem('handlekorg'), cart);
  assert.match(window.document.querySelector('#selected').textContent, /Andreas/);
  assert.equal(window.document.activeElement, window.document.querySelector('#distribution button'));
  window.close();
});

test('eit produkt kan fjernast utan å påverke dei andre', async () => {
  const cart = JSON.stringify([['Kuler', { price: 100, quantity: 3 }], ['Krutt', { price: 200, quantity: 2, unit: 'kg' }]]);
  const window = await page('public/handlekorg/index.html', cart);
  window.document.querySelector('[aria-label="Fjern Kuler frå handlekorga"]').click();
  assert.equal(window.document.querySelector('#cart-count').textContent, '1');
  assert.deepEqual(JSON.parse(window.sessionStorage.getItem('handlekorg')), [['Krutt', { price: 200, quantity: 2, unit: 'kg' }]]);
  assert.match(window.document.querySelector('#cart-feedback').textContent, /Kuler er fjerna/);
  window.close();
});

test('tøming krev stadfesting og fjernar alle varer', async () => {
  const cart = JSON.stringify([['Kuler', { price: 100, quantity: 3 }], ['Krutt', { price: 200, quantity: 2 }]]);
  const window = await page('public/handlekorg/index.html', cart);
  const clear = window.document.querySelector('#clear-cart');
  window.confirm = () => false;
  clear.click();
  assert.equal(window.sessionStorage.getItem('handlekorg'), cart);
  window.confirm = () => true;
  clear.click();
  assert.equal(window.sessionStorage.getItem('handlekorg'), '[]');
  assert.equal(window.document.querySelector('#cart-count').textContent, '0');
  assert.equal(clear.hidden, true);
  assert.match(window.document.querySelector('#cart-feedback').textContent, /Handlekorga er tømd/);
  window.close();
});

test('produktet blir fjerna når talet går til null', async () => {
  const cart = JSON.stringify([['Kuler', { price: 100, quantity: 1 }]]);
  const window = await page('public/handlekorg/index.html', cart);
  window.document.querySelector('#cart button').click();
  assert.equal(window.document.querySelector('#cart-count').textContent, '0');
  assert.equal(window.document.querySelector('#cart').textContent, 'Handlekorga er tom. Gå tilbake til produkta for å leggje til varer.');
  assert.match(window.document.querySelector('#cart-feedback').textContent, /Kuler er fjerna/);
  assert.equal(window.sessionStorage.getItem('handlekorg'), '[]');
  assert.equal(window.document.activeElement.id, 'cart-title');
  window.close();
});
