# Leikanger skyttarlag

Hugo-nettside for registrering av utdelingar. Prisane er eksempel og må rettast i CMS før bruk. Produktbilete må leggjast inn av laget. Logg, korrigering, e-postutsending og regneark er ikkje implementerte.

## Utvikling

Krev Hugo Extended 0.160.1 eller nyare og Node.js 22 eller nyare.

```sh
git submodule update --init --recursive
npm ci
npm run dev
```

Hugo sin lokale server handhevar ikkje Netlify-tilgangsreglane. Ikkje bruk ekte personopplysningar lokalt eller publiser utan å verifisere tilgangsvernet.

## Netlify

1. Kople eit **privat** Git-repository til Netlify og aktiver Identity og Git Gateway. CMS-konfigurasjonen brukar Git-greina `main`.
2. Set Identity-registrering til **Invite only**. Inviter brukarane frå Netlify. Nye kontoar skal få den tekniske rolla `medlem` ved registrering; eksisterande kontoar må få rolla i Netlify manuelt. Stadfest at rolla faktisk er tilordna før bruk.
3. Aktiver Forms og kontroller at skjemaet `utdeling` blir oppdaga under bygging. Kople Zapier til innsendingane etter behov. Skjemaet inneheld mottakar, e-post, skyttar-ID, produkt, pris, tal, totalsum og utdelar. Ingen e-post blir send utan eiga Zapier-konfigurasjon.
4. Før ekte persondata blir registrerte: test i eit privat nettlesarvindauge at framsida, alle ressursar med persondata og `/admin/` ikkje kan hentast utan innlogging; test deretter invitasjon, rolle, innlogging, CMS, skjema og utlogging på den faktiske Netlify-sida. Kontroller også at Netlify Forms ikkje tek imot uautoriserte innsendingar. Ikkje ta løysinga i bruk dersom nokon av desse kontrollane feilar.

Personar blir lagra i `data/personar.yml` i det private repositoryet og blir bygde inn i den tilgangsverna framsida. E-post blir ikkje vist i grensesnittet, men er tilgjengeleg for innlogga brukarar og sendt med skjemaet. Ikkje legg persondata i bilete eller andre offentlege ressursar. Slett eller endre feilregistrerte innsendingar i Netlify til ei løysing for korrigering er på plass.

Netlify Forms har inga transaksjonskopling til Zapier: ei stadfesta innsending garanterer ikkje at vidare e-post eller regnearkføring lykkast. Ei tvitydig nettverksfeil kan ha registrert innsendinga sjølv om nettlesaren melder feil; sjekk Netlify før du prøver på nytt.
