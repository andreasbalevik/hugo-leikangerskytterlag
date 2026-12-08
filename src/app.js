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
const totalElement = document.querySelector('#total');
const results = document.querySelector('#results');
const status = document.querySelector('#status');
const form = document.querySelector('#distribution');
const cartLink = document.querySelector('#cart-link');
const cartCount = document.querySelector('#cart-count');
let selected = null;
const money = amount => new Intl.NumberFormat('nn-NO', { style: 'currency', currency: 'NOK' }).format(amount);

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
    document.querySelectorAll('.add-product, #distribution button, #cart button').forEach(button => { button.disabled = true; });
    return false;
  }
  const count = [...cart.values()].reduce((sum, item) => sum + item.quantity, 0);
  cartCount.textContent = count;
  cartLink.setAttribute('aria-label', `Handlekorg, ${count} ${count === 1 ? 'vare' : 'varer'}`);
  if (!cartElement) return true;

  cartElement.replaceChildren();
  if (!cart.size) cartElement.textContent = 'Handlekorga er tom.';
  for (const [name, item] of cart) {
    const row = document.createElement('div');
    row.className = 'cart-row';
    const text = document.createElement('span');
    text.textContent = `${name} – ${money(item.price)} per eining`;
    const quantity = document.createElement('span');
    quantity.className = 'cart-quantity';
    quantity.setAttribute('aria-label', `Tal på ${name}: ${item.quantity}`);
    quantity.textContent = item.quantity;
    const minus = document.createElement('button');
    minus.type = 'button'; minus.textContent = '−';
    minus.setAttribute('aria-label', `Fjern éin ${name}`);
    const plus = document.createElement('button');
    plus.type = 'button'; plus.textContent = '+';
    plus.setAttribute('aria-label', `Legg til éin ${name}`);
    for (const [button, change] of [[minus, -1], [plus, 1]]) {
      button.addEventListener('click', () => {
        status.textContent = '';
        status.classList.remove('distribution-success', 'distribution-error');
        item.quantity += change;
        if (item.quantity === 0) cart.delete(name);
        if (!renderCart()) return;
        document.querySelector('#cart-feedback').textContent = item.quantity === 0
          ? `${name} er fjerna frå handlekorga.`
          : `${name}: ${item.quantity} i handlekorga.`;
        const replacement = [...cartElement.querySelectorAll('button')]
          .find(element => element.getAttribute('aria-label') === button.getAttribute('aria-label'));
        (replacement || document.querySelector('#cart-title')).focus();
      });
    }
    row.append(text, minus, quantity, plus); cartElement.append(row);
  }
  totalElement.textContent = `Totalt: ${money([...cart.values()].reduce((sum, item) => sum + item.price * item.quantity, 0))}`;
  return true;
}

document.querySelectorAll('.add-product').forEach(button => {
  let feedbackTimer;
  button.addEventListener('click', () => {
    const { name, price } = button.dataset;
    const item = cart.get(name) || { price: Number(price), quantity: 0 };
    item.quantity++; cart.set(name, item);
    if (!renderCart()) return;
    const check = button.querySelector('.added-check');
    check.removeAttribute('hidden');
    button.classList.add('is-added');
    button.querySelector('span').textContent = 'Lagt i handlekorga';
    cartCount.classList.remove('cart-updated');
    void cartCount.offsetWidth;
    cartCount.classList.add('cart-updated');
    button.parentElement.querySelector('.add-status').textContent = `${item.quantity}stk ${name} er lagt til`;
    clearTimeout(feedbackTimer);
    feedbackTimer = setTimeout(() => {
      check.setAttribute('hidden', '');
      button.classList.remove('is-added');
      button.querySelector('span').textContent = 'Legg i handlekorga';
    }, 1500);
  });
});

if (form) {
  const search = document.querySelector('#search');
  const searchFeedback = document.querySelector('#search-feedback');
  const searchError = document.querySelector('#search-error');
  const selectedText = document.querySelector('#selected');
  const changeRecipient = document.querySelector('#change-recipient');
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
      detail.textContent = ambiguous ? 'Kan ikkje skiljast frå ein annan person – oppdater skyttar-ID i registeret.' : person.id ? `Skyttar-ID: ${person.id}` : 'Skyttar-ID ikkje registrert';
      button.append(name, detail);
      button.addEventListener('click', () => {
        selected = person;
        search.removeAttribute('aria-invalid');
        searchError.textContent = '';
        search.value = person.name;
        selectedText.textContent = `Vald mottakar: ${person.name}${person.id ? ` – ${person.id}` : ''}`;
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
    const button = form.querySelector('button'); button.disabled = true;
    button.textContent = 'Sender …';
    status.textContent = 'Sender utdelinga …';
    cartElement.querySelectorAll('button').forEach(remove => { remove.disabled = true; });
    search.disabled = true; changeRecipient.disabled = true;
    results.querySelectorAll('button').forEach(result => { result.disabled = true; });
    try {
      const user = await getUser();
      if (!user) throw new Error('unauthorized');
      const fields = new URLSearchParams({ 'form-name': 'utdeling', mottakar: selected.name, epost: selected.email, skyttarid: selected.id || '', produkt: JSON.stringify([...cart].map(([namn, item]) => ({ namn, pris: item.price, tal: item.quantity }))), total: String([...cart.values()].reduce((sum, item) => sum + item.price * item.quantity, 0)), utdelar: user.email || user.id });
      const response = await fetch('/', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: fields });
      if (!response.ok) throw new Error('submission failed');
      const count = [...cart.values()].reduce((sum, item) => sum + item.quantity, 0);
      const total = [...cart.values()].reduce((sum, item) => sum + item.price * item.quantity, 0);
      status.textContent = `Utdelinga til ${selected.name} er registrert. ${count} ${count === 1 ? 'vare' : 'varer'} · ${money(total)}.`;
      status.classList.add('distribution-success');
      cart.clear(); selected = null; selectedText.textContent = ''; search.value = ''; changeRecipient.hidden = true;
      document.querySelector('#cart-feedback').textContent = '';
      renderCart();
    } catch {
      status.textContent = 'Innsendinga kunne ikkje stadfestast. Sjekk Netlify før du prøver på nytt, slik at utdelinga ikkje blir registrert to gonger.';
      status.classList.add('distribution-error');
    }
    finally {
      button.disabled = Boolean(document.querySelector('#storage-error'));
      button.textContent = 'Registrer utdeling';
      cartElement.querySelectorAll('button').forEach(remove => { remove.disabled = Boolean(document.querySelector('#storage-error')); });
      search.disabled = false; changeRecipient.disabled = false;
    }
  });
}
document.querySelector('#logout').addEventListener('click', async () => {
  await logout();
  sessionStorage.removeItem(storageKey);
  location.href = '/login/';
});
renderCart();
