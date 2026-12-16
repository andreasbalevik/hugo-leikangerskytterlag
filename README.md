# Leikanger skyttarlag

## Introduksjon

Hugo-nettside for Leikanger skyttarlag til registrering av utdelingar. Ho blir brukt av medlemmene i laget.

## Hvordan ta i bruk

Krev Node.js 22 og Hugo 0.160.1, som oppgitt i `netlify.toml`.

```sh
git submodule update --init --recursive
npm ci
npm run dev
npm run build
```

Opne http://localhost:1313/. Begge kommandoane byggjer JavaScript frå `src/` før Hugo køyrer.

## Konfigurasjon

Innstillingar og fargar ligg i `hugo.toml`, byggjeinnstillingar og versjonar i `netlify.toml`, og script og avhengnader i `package.json`. Innhald ligg i `content/`, malar i `layouts/`, data i `data/`, ressursar i `assets/` og `static/`, og temaet i `themes/balevikit-tailwindcss-hugo-theme/`.
