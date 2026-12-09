import { getUser, logout } from '@netlify/identity';

const storageKey = 'handlekorg';
let savedCart;
try {
  savedCart = JSON.parse(sessionStorage.getItem(storageKey) || '[]');
} catch {
  savedCart = [];
}
const cart = new Map(savedCart);
const people = [...document.querySelectorAll('#people span')].map(element => ({ ...element.dataset }));
const cartElement = document.querySelector('#cart');
const clearCart = document.querySelector('#clear-cart');
const totalElement = document.querySelector('#total');
const results = document.querySelector('#results');
const status = document.querySelector('#status');
const form = document.querySelector('#distribution');
const cartLink = document.querySelector('#cart-link');
const cartCount = document.querySelector('#cart-count');
let selected = null;
const money = amount => new Intl.NumberFormat('nn-NO', { style: 'currency', currency: 'NOK' }).format(amount);
const cartTotal = () => [...cart.values()].reduce((sum, item) => sum + Math.round(item.price * 100) * item.quantity, 0) / 100;

// The theme has no header action slot; move the site-specific controls into its existing action area.
document.querySelector('[data-site-header] .ml-auto').prepend(document.querySelector('#app-header-actions'));

function renderCart() {
  try {
    sessionStorage.setItem(storageKey, JSON.stringify([...cart]));
  } catch {
    let warning = document.querySelector('#storage-error');
    if (!warning) {
      warning = document.createElement('p');
      warning.id = 'storage-error';
      warning.className = 'distribution-error';
      warning.setAttribute('role', 'alert');
      document.querySelector('main').prepend(warning);
    }
    warning.textContent = 'Handlekorga kan ikkje lagrast i denne nettlesaren. Kontroller nettlesarinnstillingane og last sida på nytt.';
    document.querySelectorAll('.add-product, #product-confirm, #distribution button, #cart button, #clear-cart').forEach(button => { button.disabled = true; });
    return false;
  }
  const count = cart.size;
  cartCount.textContent = count;
  cartLink.setAttribute('aria-label', `Handlekorg, ${count} produkt`);
  if (!cartElement) return true;

  cartElement.replaceChildren();
  clearCart.hidden = !cart.size;
  if (!cart.size) cartElement.textContent = 'Handlekorga er tom. Gå tilbake til produkta for å leggje til varer.';
  for (const [name, item] of cart) {
    const row = document.createElement('div');
    row.className = 'cart-row';
    const text = document.createElement('span');
    text.textContent = `${name} – ${money(item.price)} per ${item.unit || 'stk'} inkl. mva`;
    const quantity = document.createElement('span');
    quantity.className = 'cart-quantity';
    quantity.setAttribute('aria-label', `Mengd ${name}: ${item.quantity} ${item.unit || 'stk'}`);
    quantity.textContent = item.unit === 'kg' ? `${item.quantity} kg` : item.quantity;
    const minus = document.createElement('button');
    minus.type = 'button'; minus.textContent = '−';
    minus.setAttribute('aria-label', item.unit === 'kg' ? `Fjern 1 kg av ${name}` : `Fjern éin ${name}`);
    const plus = document.createElement('button');
    plus.type = 'button'; plus.textContent = '+';
    plus.setAttribute('aria-label', item.unit === 'kg' ? `Legg til 1 kg av ${name}` : `Legg til éin ${name}`);
    for (const [button, change] of [[minus, -1], [plus, 1]]) {
      button.addEventListener('click', () => {
        status.textContent = '';
        status.classList.remove('distribution-success', 'distribution-error');
        item.quantity += change;
        if (item.quantity === 0) cart.delete(name);
        if (!renderCart()) return;
        document.querySelector('#cart-feedback').textContent = item.quantity === 0
          ? `${name} er fjerna frå handlekorga.`
          : `${name}: ${item.quantity}${item.unit === 'kg' ? ' kg' : ''} i handlekorga.`;
        const replacement = [...cartElement.querySelectorAll('button')]
          .find(element => element.getAttribute('aria-label') === button.getAttribute('aria-label'));
        (replacement || document.querySelector('#cart-title')).focus();
      });
    }
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'cart-remove';
    remove.textContent = '×';
    remove.setAttribute('aria-label', `Fjern ${name} frå handlekorga`);
    remove.addEventListener('click', () => {
      cart.delete(name);
      status.textContent = '';
      status.classList.remove('distribution-success', 'distribution-error');
      if (!renderCart()) return;
      document.querySelector('#cart-feedback').textContent = `${name} er fjerna frå handlekorga.`;
      document.querySelector('#cart-title').focus();
    });
    row.append(text, minus, quantity, plus, remove); cartElement.append(row);
  }
  totalElement.textContent = `Totalt: ${money(cartTotal())}`;
  return true;
}

const productDialog = document.querySelector('#product-dialog');
if (productDialog) {
  const quantity = document.querySelector('#product-quantity');
  const quantityError = document.querySelector('#quantity-error');
  let activeButton;
  const feedbackTimers = new WeakMap();

  document.querySelectorAll('.add-product').forEach(button => button.addEventListener('click', () => {
    activeButton = button;
    const { name, price, unit } = button.dataset;
    const existing = cart.get(name);
    const currentUnit = existing ? (existing.unit || 'stk') : unit;
    const currentPrice = existing?.price ?? Number(price);
    document.querySelector('#dialog-title').textContent = name;
    document.querySelector('#dialog-price').textContent = `${money(currentPrice)} per ${currentUnit} inkl. mva${existing && (currentPrice !== Number(price) || currentUnit !== unit) ? ' – pris og eining frå handlekorga' : ''}`;
    document.querySelector('#quantity-label').textContent = currentUnit === 'kg' ? 'Mengd (kg)' : 'Tal (stk)';
    quantity.value = '1';
    quantity.removeAttribute('aria-invalid');
    quantityError.textContent = '';
    productDialog.showModal();
    quantity.focus();
    quantity.select();
  }));

  document.querySelector('#product-cancel').addEventListener('click', () => productDialog.close());
  productDialog.addEventListener('close', () => activeButton?.focus());
  quantity.addEventListener('input', () => {
    quantity.removeAttribute('aria-invalid');
    quantityError.textContent = '';
  });

  document.querySelector('#product-form').addEventListener('submit', event => {
    event.preventDefault();
    const amount = quantity.valueAsNumber;
    const { name, price, unit } = activeButton.dataset;
    const item = cart.get(name) || { price: Number(price), unit, quantity: 0 };
    const currentCents = [...cart.values()].reduce((sum, entry) => sum + Math.round(entry.price * 100) * entry.quantity, 0);
    if (!Number.isSafeInteger(amount) || amount < 1 || !Number.isSafeInteger(item.quantity + amount)
      || !Number.isSafeInteger(currentCents + Math.round(item.price * 100) * amount)) {
      quantity.setAttribute('aria-invalid', 'true');
      quantityError.textContent = 'Skriv inn eit heilt tal på minst 1. Er talet svært stort, prøv med eit mindre tal.';
      quantity.focus();
      return;
    }
    item.quantity += amount; cart.set(name, item);
    if (!renderCart()) {
      quantityError.textContent = 'Handlekorga kan ikkje lagrast. Avbryt og kontroller nettlesarinnstillingane.';
      return;
    }
    productDialog.close();
    const check = activeButton.querySelector('.added-check');
    check.removeAttribute('hidden');
    activeButton.classList.add('is-added');
    activeButton.querySelector('span').textContent = 'Lagt i handlekorga';
    cartCount.classList.remove('cart-updated');
    void cartCount.offsetWidth;
    cartCount.classList.add('cart-updated');
    activeButton.parentElement.querySelector('.add-status').textContent = `${name}: ${item.quantity} ${item.unit || 'stk'} i handlekorga.`;
    const button = activeButton;
    clearTimeout(feedbackTimers.get(button));
    feedbackTimers.set(button, setTimeout(() => {
      check.setAttribute('hidden', '');
      button.classList.remove('is-added');
      button.querySelector('span').textContent = 'Legg i handlekorga';
    }, 1500));
  });
}

if (form) {
  clearCart.addEventListener('click', () => {
    if (!cart.size || !window.confirm('Tøm heile handlekorga? Alle varene blir fjerna.')) return;
    cart.clear();
    status.textContent = '';
    status.classList.remove('distribution-success', 'distribution-error');
    if (!renderCart()) return;
    document.querySelector('#cart-feedback').textContent = 'Handlekorga er tømd.';
    document.querySelector('#cart-title').focus();
  });

  const search = document.querySelector('#search');
  const searchFeedback = document.querySelector('#search-feedback');
  const searchError = document.querySelector('#search-error');
  const selectedText = document.querySelector('#selected');
  const changeRecipient = document.querySelector('#change-recipient');
  const submissionDialog = document.querySelector('#submission-dialog');
  const submissionTitle = document.querySelector('#submission-title');
  const submissionMessage = document.querySelector('#submission-message');
  const submissionClose = document.querySelector('#submission-close');
  let submitting = false;
  let submitted = false;
  const personKey = person => `${person.name.trim().toLocaleLowerCase('nn')}\u0000${(person.id || '').trim().toLocaleLowerCase('nn')}`;
  const personCounts = new Map();
  for (const person of people) {
    const key = personKey(person);
    personCounts.set(key, (personCounts.get(key) || 0) + 1);
  }

  search.addEventListener('input', () => {
    status.textContent = '';
    status.classList.remove('distribution-success', 'distribution-error');
    selected = null; selectedText.textContent = ''; changeRecipient.hidden = true;
    const query = search.value.trim().toLocaleLowerCase('nn');
    results.replaceChildren();
    searchFeedback.textContent = '';
    if (!query) return;
    const matches = people.filter(p => p.name.toLocaleLowerCase('nn').includes(query) || (p.id && p.id.toLocaleLowerCase('nn').includes(query)));
    searchFeedback.textContent = matches.length ? `${matches.length} treff – vel mottakar under.` : 'Ingen treff. Prøv eit anna namn eller ein annan skyttar-ID.';
    for (const person of matches) {
      const li = document.createElement('li'); const button = document.createElement('button');
      const name = document.createElement('strong'); const detail = document.createElement('span');
      const ambiguous = personCounts.get(personKey(person)) > 1;
      button.type = 'button'; button.disabled = ambiguous;
      name.textContent = person.name;
      detail.className = 'recipient-detail';
      detail.textContent = ambiguous ? 'Kan ikkje skiljast frå ein annan person – oppdater skyttar-ID i registeret.' : person.fodselsdato ? `Fødd: ${person.fodselsdato}` : '';
      button.append(name, detail);
      button.addEventListener('click', () => {
        selected = person;
        search.removeAttribute('aria-invalid');
        searchError.textContent = '';
        search.value = person.name;
        selectedText.textContent = `Vald mottakar: ${person.name}${person.fodselsdato ? ` – fødd ${person.fodselsdato}` : ''}`;
        searchFeedback.textContent = ''; results.replaceChildren(); changeRecipient.hidden = false;
        changeRecipient.focus();
      });
      li.append(button); results.append(li);
    }
  });
  changeRecipient.addEventListener('click', () => {
    selected = null; selectedText.textContent = ''; changeRecipient.hidden = true;
    search.value = ''; search.focus();
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (submitting) return;
    status.classList.remove('distribution-success', 'distribution-error');
    if (!cart.size || !selected) {
      status.textContent = !cart.size && !selected
        ? 'Vel minst eitt produkt og ein mottakar.'
        : !cart.size ? 'Legg minst eitt produkt i handlekorga.' : 'Vel ein mottakar frå søkeresultata.';
      status.classList.add('distribution-error');
      if (!selected) {
        search.setAttribute('aria-invalid', 'true');
        searchError.textContent = 'Søk etter og vel ein mottakar frå lista.';
        search.focus();
      } else {
        document.querySelector('.back-link').focus();
      }
      return;
    }
    submitted = false;
    submissionDialog.showModal();
    submitting = true;
    const button = form.querySelector('button'); button.disabled = true;
    button.textContent = 'Sender …';
    submissionTitle.textContent = 'Sender utdelinga';
    submissionMessage.classList.remove('distribution-success', 'distribution-error');
    submissionMessage.textContent = 'Vent medan utdelinga blir sendt.';
    submissionClose.disabled = true;
    submissionTitle.focus();
    cartElement.querySelectorAll('button').forEach(remove => { remove.disabled = true; });
    clearCart.disabled = true;
    search.disabled = true; changeRecipient.disabled = true;
    results.querySelectorAll('button').forEach(result => { result.disabled = true; });
    try {
      const user = await getUser();
      if (!user) throw new Error('unauthorized');
      const products = [...cart].map(([namn, item]) => ({ namn, pris: item.price, eining: item.unit || 'stk', tal: item.quantity }));
      // Lesbar variant av produkta: JSON-en ovanfor er for eksporten, denne er for varsel-e-post.
      const productText = products
        .map(product => `${product.namn}: ${product.tal} ${product.eining}`)
        .join('\n');
      const fields = new URLSearchParams({ 'form-name': 'utdeling', mottakar: selected.name, epost: selected.email, skyttarid: selected.id || '', fodselsdato: selected.fodselsdato || '', produkt: JSON.stringify(products), produkttekst: productText, total: String(cartTotal()), utdelar: user.email || user.id });
      const response = await fetch('/', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: fields });
      if (!response.ok) throw new Error('submission failed');
      const count = cart.size;
      const total = cartTotal();
      submissionTitle.textContent = 'Utdelinga er registrert';
      submissionMessage.textContent = `Utdelinga til ${selected.name} er registrert. ${count} ${count === 1 ? 'vare' : 'varer'} · ${money(total)}.`;
      submissionMessage.classList.add('distribution-success');
      submitted = true;
      cart.clear(); selected = null; selectedText.textContent = ''; search.value = ''; changeRecipient.hidden = true;
      document.querySelector('#cart-feedback').textContent = '';
      if (!renderCart()) submissionMessage.textContent += ' Handlekorga kunne ikkje tømmast i nettlesaren. Ikkje send utdelinga på nytt.';
    } catch {
      submissionTitle.textContent = 'Innsendinga kunne ikkje stadfestast';
      submissionMessage.textContent = 'Kontakt administratoren før du prøver på nytt. Utdelinga kan vere registrert, og eit nytt forsøk kan registrere ho to gonger. Handlekorga er bevart.';
      submissionMessage.classList.add('distribution-error');
    }
    finally {
      submitting = false;
      button.disabled = Boolean(document.querySelector('#storage-error'));
      button.textContent = 'Registrer utdeling';
      cartElement.querySelectorAll('button').forEach(remove => { remove.disabled = Boolean(document.querySelector('#storage-error')); });
      clearCart.disabled = Boolean(document.querySelector('#storage-error'));
      search.disabled = false; changeRecipient.disabled = false;
      submissionClose.disabled = false;
      submissionClose.focus();
    }
  });

  submissionClose.addEventListener('click', () => submissionDialog.close());
  submissionDialog.addEventListener('cancel', event => { if (submitting) event.preventDefault(); });
  submissionDialog.addEventListener('close', () => {
    if (submitted) window.location.assign('/');
    else form.querySelector('button').focus();
  });
}
document.querySelector('#logout').addEventListener('click', async () => {
  try { await logout(); } catch { /* Gå til innlogginga likevel om tenaren ikkje svarar. */ }
  sessionStorage.removeItem(storageKey);
  location.href = '/login/';
});
renderCart();
