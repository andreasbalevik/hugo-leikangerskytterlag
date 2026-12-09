import { login, acceptInvite, handleAuthCallback, getUser } from '@netlify/identity';
const message = document.querySelector('#message');
const loginForm = document.querySelector('#login');
const inviteForm = document.querySelector('#invite');
function enter(user) {
  if (user?.roles?.includes('medlem')) location.href = '/';
  else message.textContent = 'Kontoen manglar tilgang. Kontakt administratoren.';
}

function inviteErrorMessage(error) {
  const detail = String(error?.message ?? error ?? '').toLowerCase();

  if (detail.includes('expired') || (detail.includes('invalid') && detail.includes('token'))) {
    return 'Invitasjonslenken er utløpt eller allereie brukt. Be administratoren sende ei ny invitasjon.';
  }

  if (detail.includes('password')) {
    return 'Passordet vart ikkje godteke. Bruk minst 8 teikn og prøv att.';
  }

  return `Kunne ikkje aktivere kontoen (${detail || 'ukjend feil'}). Prøv att, eller be administratoren sende ei ny invitasjon.`;
}

try {
  const linkError = new URLSearchParams(window.location.hash.slice(1)).get('error_description');
  const result = await handleAuthCallback();
  if (result?.type === 'invite') {
    loginForm.hidden = true;
    inviteForm.hidden = false;
    inviteForm.addEventListener('submit', async event => {
      event.preventDefault();
      try { enter(await acceptInvite(result.token, document.querySelector('#new-password').value)); }
      catch (error) { message.textContent = inviteErrorMessage(error); }
    });
  } else {
    const user = await getUser();
    if (user) enter(user);
    else if (linkError) message.textContent = inviteErrorMessage(linkError);
  }
} catch { message.textContent = 'Innlogginga kunne ikkje fullførast. Prøv att.'; }
loginForm.addEventListener('submit', async event => {
  event.preventDefault();
  try { enter(await login(document.querySelector('#email').value, document.querySelector('#password').value)); }
  catch { message.textContent = 'Kunne ikkje logge inn. Kontroller e-post og passord, eller prøv att seinare.'; }
});
