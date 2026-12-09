import { login, acceptInvite, handleAuthCallback, getUser } from '@netlify/identity';
const message = document.querySelector('#message');
const loginForm = document.querySelector('#login');
const inviteForm = document.querySelector('#invite');
function enter(user) {
  if (user?.roles?.includes('medlem')) location.href = '/';
  else message.textContent = 'Kontoen manglar tilgang. Kontakt administratoren.';
}
try {
  const result = await handleAuthCallback();
  if (result?.type === 'invite') {
    loginForm.hidden = true;
    inviteForm.hidden = false;
    inviteForm.addEventListener('submit', async event => {
      event.preventDefault();
      try { enter(await acceptInvite(result.token, document.querySelector('#new-password').value)); }
      catch { message.textContent = 'Kunne ikkje aktivere kontoen. Kontroller invitasjonen og prøv att.'; }
    });
  } else {
    const user = await getUser();
    if (user) enter(user);
  }
} catch { message.textContent = 'Innlogginga kunne ikkje fullførast. Prøv att.'; }
loginForm.addEventListener('submit', async event => {
  event.preventDefault();
  try { enter(await login(document.querySelector('#email').value, document.querySelector('#password').value)); }
  catch { message.textContent = 'Kunne ikkje logge inn. Kontroller e-post og passord, eller prøv att seinare.'; }
});
