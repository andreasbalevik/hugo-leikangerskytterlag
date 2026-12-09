import { login, acceptInvite, handleAuthCallback, getUser, updateUser, requestPasswordRecovery } from '@netlify/identity';
const message = document.querySelector('#message');
const loginForm = document.querySelector('#login');
const inviteForm = document.querySelector('#invite');
const emailInput = document.querySelector('#email');
const forgotButton = document.querySelector('#forgot-password');
const forgotForm = document.querySelector('#forgot');
const recoveryEmailInput = document.querySelector('#recovery-email');
const newPasswordInput = document.querySelector('#new-password');

function setMessage(text, kind = 'error') {
  message.className = kind === 'success' ? 'is-success' : kind === 'info' ? 'is-info' : 'is-error';
  message.role = kind === 'error' ? 'alert' : 'status';
  message.textContent = text;
}

async function withPending(button, pendingText, action) {
  const originalText = button.textContent;
  button.disabled = true;
  button.textContent = pendingText;
  try {
    return await action();
  } finally {
    button.disabled = false;
    button.textContent = originalText;
  }
}

function destination() {
  const { pathname, search } = window.location;
  if (pathname === '/login' || pathname.startsWith('/login/') || pathname.startsWith('//') || pathname.startsWith('/\\')) return '/';
  return pathname + search;
}

function enter(user) {
  if (user?.roles?.includes('medlem')) location.href = destination();
  else setMessage('Kontoen manglar tilgang. Kontakt administratoren.');
}

function linkErrorMessage(error, kind) {
  const detail = String(error?.message ?? error ?? '').toLowerCase();
  const expired = {
    invite: 'Invitasjonslenken er utløpt eller allereie brukt. Be administratoren sende ei ny invitasjon.',
    recovery: 'Gjenopprettingslenken er utløpt eller allereie brukt. Be administratoren sende ei ny gjenopprettingslenke, eller bruk «Glemt passordet?» nedanfor.',
    confirmation: 'Stadfestingslenken er utløpt eller allereie brukt. Be administratoren sende ei ny stadfestingslenke.',
  }[kind] ?? 'Lenken er utløpt eller allereie brukt. Be administratoren sende ei ny lenke.';

  if (detail.includes('expired') || (detail.includes('invalid') && detail.includes('token'))) return expired;

  if (detail.includes('password')) {
    return 'Passordet vart ikkje godteke. Bruk minst 8 teikn og prøv att.';
  }

  return `Kunne ikkje fullføre handlinga (${detail || 'ukjend feil'}). Prøv att, eller be administratoren sende ei ny lenke.`;
}

let linkKind = 'invite';
try {
  const hash = new URLSearchParams(window.location.hash.slice(1));
  linkKind = hash.has('recovery_token') ? 'recovery' : hash.has('confirmation_token') ? 'confirmation' : 'invite';
  const linkError = hash.get('error_description');
  const result = await handleAuthCallback();
  if (result?.type === 'invite' || result?.type === 'recovery') {
    loginForm.hidden = true;
    inviteForm.hidden = false;
    newPasswordInput.focus();
    if (result.type === 'recovery') {
      document.querySelector('#invite-heading').textContent = 'Sett nytt passord';
      document.querySelector('#invite-intro').textContent = 'Du opna lenka frå e-post for å tilbakestille passordet. Vel eit nytt passord nedanfor – då slepp du inn på kontoen din.';
      inviteForm.querySelector('button').textContent = 'Sett nytt passord';
      inviteForm.addEventListener('submit', async event => {
        event.preventDefault();
        try { enter(await withPending(event.currentTarget.querySelector('button'), 'Sett nytt passord …', () => updateUser({ password: newPasswordInput.value }))); }
        catch (error) { setMessage(linkErrorMessage(error, 'recovery')); }
      });
    } else {
      inviteForm.addEventListener('submit', async event => {
        event.preventDefault();
        try { enter(await withPending(event.currentTarget.querySelector('button'), 'Aktiverer konto …', () => acceptInvite(result.token, newPasswordInput.value))); }
        catch (error) { setMessage(linkErrorMessage(error, 'invite')); }
      });
    }
  } else if (result?.user) {
    enter(result.user);
  } else {
    const user = await getUser();
    if (user) enter(user);
    else if (linkError) setMessage(linkErrorMessage(linkError, linkKind));
  }
} catch (error) { setMessage(linkErrorMessage(error, linkKind)); }
loginForm.addEventListener('submit', async event => {
  event.preventDefault();
  try { enter(await withPending(event.currentTarget.querySelector('button[type="submit"]'), 'Loggar inn …', () => login(emailInput.value, document.querySelector('#password').value))); }
  catch { setMessage('Kunne ikkje logge inn. Kontroller e-post og passord, eller prøv att seinare.'); }
});
function clearMessage() {
  message.className = '';
  message.textContent = '';
}

forgotButton.addEventListener('click', () => {
  const email = emailInput.value.trim();
  if (email) recoveryEmailInput.value = email;
  clearMessage();
  loginForm.hidden = true;
  forgotForm.hidden = false;
  recoveryEmailInput.focus();
});
document.querySelector('#back-to-login').addEventListener('click', () => {
  clearMessage();
  forgotForm.hidden = true;
  loginForm.hidden = false;
  forgotButton.focus();
});
forgotForm.addEventListener('submit', async event => {
  event.preventDefault();
  const submitButton = event.currentTarget.querySelector('button[type="submit"]');
  if (submitButton.disabled) return;
  const email = recoveryEmailInput.value.trim();
  recoveryEmailInput.value = email;
  if (!email) {
    setMessage('Skriv e-postadressa di, og trykk deretter på «Send lenke for nytt passord».', 'info');
    recoveryEmailInput.focus();
    return;
  }
  if (!recoveryEmailInput.checkValidity()) {
    setMessage('E-postadressa ser ikkje gyldig ut. Kontroller adressa og prøv att.', 'info');
    recoveryEmailInput.focus();
    recoveryEmailInput.select?.();
    return;
  }
  try {
    setMessage(`Sender lenke for å tilbakestille passordet til ${email} …`, 'info');
    await withPending(submitButton, 'Sender lenke …', () => requestPasswordRecovery(email));
    setMessage(`Ei lenke for å tilbakestille passordet er sendt til ${email}. Følg lenka i e-posten for å velje nytt passord. Ser du ikkje e-posten, sjekk søppelpostmappa.`, 'success');
  } catch (error) {
    const detail = String(error?.message ?? '').trim();
    if (/rate limit/i.test(detail)) {
      setMessage(`Ei lenke er allereie sendt til ${email}. Sjekk e-posten (òg søppelpostmappa) og følg lenka der. Treng du ei ny lenke, vent minst 15 minutt før du prøver att.`, 'info');
      return;
    }
    console.error(error);
    setMessage(`Kunne ikkje sende lenka for å tilbakestille passordet${detail ? ` (${detail})` : ''}. Kontroller e-postadressa og prøv att seinare, eller kontakt administratoren dersom problemet vedheld.`);
  }
});
