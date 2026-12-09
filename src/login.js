import { login, acceptInvite, handleAuthCallback, getUser, updateUser, requestPasswordRecovery } from '@netlify/identity';
const message = document.querySelector('#message');
const loginForm = document.querySelector('#login');
const inviteForm = document.querySelector('#invite');

function destination() {
  const { pathname, search } = window.location;
  if (pathname === '/login' || pathname.startsWith('/login/') || pathname.startsWith('//') || pathname.startsWith('/\\')) return '/';
  return pathname + search;
}

function enter(user) {
  if (user?.roles?.includes('medlem')) location.href = destination();
  else message.textContent = 'Kontoen manglar tilgang. Kontakt administratoren.';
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
    if (result.type === 'recovery') {
      inviteForm.querySelector('button').textContent = 'Sett nytt passord';
      inviteForm.addEventListener('submit', async event => {
        event.preventDefault();
        try { enter(await updateUser({ password: document.querySelector('#new-password').value })); }
        catch (error) { message.textContent = linkErrorMessage(error, 'recovery'); }
      });
    } else {
      inviteForm.addEventListener('submit', async event => {
        event.preventDefault();
        try { enter(await acceptInvite(result.token, document.querySelector('#new-password').value)); }
        catch (error) { message.textContent = linkErrorMessage(error, 'invite'); }
      });
    }
  } else if (result?.user) {
    enter(result.user);
  } else {
    const user = await getUser();
    if (user) enter(user);
    else if (linkError) message.textContent = linkErrorMessage(linkError, linkKind);
  }
} catch (error) { message.textContent = linkErrorMessage(error, linkKind); }
loginForm.addEventListener('submit', async event => {
  event.preventDefault();
  try { enter(await login(document.querySelector('#email').value, document.querySelector('#password').value)); }
  catch { message.textContent = 'Kunne ikkje logge inn. Kontroller e-post og passord, eller prøv att seinare.'; }
});
document.querySelector('#forgot-password').addEventListener('click', async () => {
  const email = document.querySelector('#email').value.trim();
  if (!email) {
    message.textContent = 'Skriv e-postadressa di først, og trykk deretter på «Glemt passordet?» att.';
    document.querySelector('#email').focus();
    return;
  }
  try {
    await requestPasswordRecovery(email);
    message.textContent = `Ei lenke for å tilbakestille passordet er sendt til ${email}. Sjekk e-posten og følg lenka dit.`;
  } catch { message.textContent = 'Kunne ikkje sende lenka for å tilbakestille passordet. Kontroller e-postadressa, eller prøv att seinare.'; }
});
