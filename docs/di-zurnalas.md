# DI sąveikos žurnalas

**Įrankis:** Claude programa (Anthropic), modelis Claude Opus 5.5. Data: 2026-12-16.

Tas pats įrankis parašė ir v0.2 kodą, todėl peržiūra nėra nepriklausoma. Dėl to radiniai tikrinti testais, kurie pirmiausia paleisti su nepakeista v0.2.

## Reikšmingos užklausos

| Etapas | Autoriaus užklausa (sutrumpinta) | Rezultatas |
|---|---|---|
| v0.1 | Padaryti darbą nuosekliai pagal pridėtą užduotį, pirma gerą v0.1 | Modelis, sutartis, testai |
| v0.1 | Ištrinti nebūtinus komentarus iš viso kodo | Komentarai pašalinti, palikta SPDX eilutė |
| v0.2 | „gerai darom v0.2“ | DApp, papildyti testai |
| v0.2 bandymas | „negaliu su paskyra priimti sprendimo“ | Pastebėta, kad sąsaja nepaaiškina, kieno dabar eilė (3 radinys) |
| v0.3 | „darom v0.3“ | Peržiūra, aprašyta README |

DI įrankis turėjo užduoties aprašymą ir visą projekto kodą.

## Kaip atlikta peržiūra

1. Perskaityta sutartis, ieškant kelių, kuriais dalyvis gauna naudos iš neveikimo, ir būsenų, iš kurių nėra protingo išėjimo.
2. Perskaityta sąsaja, ieškant nereikalingų užklausų ir neaiškių pranešimų.
3. 1 ir 2 radinių testai (`test/ReviewFindings.js`) ir 4 radinio matavimas (`scripts/rpc-count.js`) pirmiausia paleisti su v0.2 ir tik po to keistas kodas. 3 radinio testai parašyti kartu su pataisa, o vėliau visas failas paleistas su abiem versijomis.
