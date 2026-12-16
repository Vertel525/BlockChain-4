# Įrangos nuoma su užstatu

Blokų grandinių technologijos, 4-oji praktinė užduotis. **Versija: v0.1** (modelis, išmanioji sutartis, testai).

Autorius (-iai): `[vardas pavardė, grupė]`

## 1. Problema

Nuomojant įrangą tarp nepažįstamų žmonių, abi šalys rizikuoja. Nuomininkas, pervedęs užstatą savininkui, gali jo neatgauti. Savininkas, atidavęs daiktą be užstato, gali likti su sugadintu daiktu arba visai be jo.

Sutartis `RentalEscrow` nuomos mokestį ir užstatą laiko pati. Pinigai paskirstomi pagal iš anksto žinomas taisykles, o kiekvienas etapas, kuriame laukiama kitos šalies, turi terminą arba išėjimą, todėl lėšos neužstringa dėl vieno dingusio dalyvio.

## 2. Dalyviai ir jų teisės

| Dalyvis | Ką gali daryti |
|---|---|
| **Savininkas** | Skelbti daiktą, stabdyti skelbimą, patvirtinti ar atmesti užklausą, patvirtinti grąžinimą, pareikšti pretenziją |
| **Nuomininkas** | Pateikti ir apmokėti užklausą, ją atšaukti iki patvirtinimo, patvirtinti gavimą, pažymėti grąžinimą, priimti ar ginčyti pretenziją |
| **Arbitras** | Tik išspręsti ginčą: paskirti savininkui nuo 0 iki visos jo prašomos sumos |
| **Bet kas kitas** | Skaityti duomenis, paskelbti savo daiktą arba išsinuomoti laisvą |

Vaidmenys priklauso konkrečiam daiktui: kas paskelbė, tas savininkas, kas sumokėjo, tas nuomininkas. Arbitrą savininkas nurodo skelbdamas, o nuomininkas jį mato prieš mokėdamas. Tas pats adresas negali būti dviem to paties daikto nuomos šalimis.

## 3. Sekų diagrama

```mermaid
sequenceDiagram
    actor S as Savininkas
    participant C as RentalEscrow
    actor N as Nuomininkas
    actor A as Arbitras

    S->>C: listItem(pavadinimas, kaina, užstatas, maxDays, arbitras)
    N->>C: requestRental(itemId, dienos) + nuoma ir užstatas
    Note over C: Requested

    alt Užklausa nepatvirtinta
        N->>C: cancelRequest()
        Note over S,C: arba savininkas kviečia rejectRequest()
        Note over C: Cancelled: visa suma nuomininkui
    else Užklausa patvirtinta
        S->>C: approveRequest()
        Note over C: Approved, perdavimui 2 d.
        S-->>N: perduoda daiktą (ne grandinėje)
        N->>C: confirmPickup()
        Note over C: Active, bėga nuomos laikas
        N-->>S: grąžina daiktą (ne grandinėje)
        N->>C: declareReturn()
        Note over C: ReturnDeclared, apžiūrai 2 d.

        alt Daiktas tvarkingas
            S->>C: confirmReturn()
            Note over C: Completed
        else Daiktas sugadintas
            S->>C: openClaim(suma, priežastis)
            Note over C: ClaimOpened, atsakymui 3 d.
            alt Nuomininkas sutinka
                N->>C: acceptClaim()
            else Nuomininkas ginčija
                N->>C: disputeClaim(paaiškinimas)
                Note over C: Disputed, sprendimui 7 d.
                A->>C: resolveDispute(suma savininkui)
            end
            Note over C: Completed
        end
    end

    S->>C: withdraw()
    C-->>S: jam priskirta suma
    N->>C: withdraw()
    C-->>N: jam priskirta suma
```

**Paaiškinimas.** Nuomininkas iš karto sumoka nuomą ir užstatą, bet iki savininko patvirtinimo gali persigalvoti. Daikto perdavimas ir grąžinimas vyksta ne grandinėje, todėl juos patvirtina pats dalyvis. Po grąžinimo savininkas turi dvi dienas daiktui apžiūrėti. Jei jis pareiškia pretenziją, o nuomininkas nesutinka, sprendžia arbitras. Užbaigus nuomą, sutartis kiekvienam tik priskiria sumą, o pinigus dalyvis pasiima pats su `withdraw`.

## 4. Būsenos

| Būsena | Reikšmė | Galimi veiksmai |
|---|---|---|
| `Requested` | Sumokėta, laukiama savininko | `cancelRequest`, `rejectRequest`, `approveRequest` |
| `Approved` | Patvirtinta, laukiama perdavimo | `confirmPickup`; po termino `finalizeExpired` |
| `Active` | Daiktas pas nuomininką | `declareReturn`, `confirmReturn`; gerokai pavėlavus `claimNotReturned` |
| `ReturnDeclared` | Savininkas apžiūri daiktą | `confirmReturn`, `openClaim`; po termino `finalizeExpired` |
| `ClaimOpened` | Laukiama nuomininko atsakymo | `acceptClaim`, `disputeClaim`; po termino `finalizeExpired` |
| `Disputed` | Laukiama arbitro | `resolveDispute`; po termino `finalizeExpired` |
| `Completed` | **Galutinė**, lėšos paskirstytos | – |
| `Cancelled` | **Galutinė**, viskas grąžinta nuomininkui | – |

## 5. Pagrindinės taisyklės

- **Mokėjimas.** Priimama tik tiksli suma: `kaina už dieną × dienos + užstatas`. Visos sumos skaičiuojamos sveikaisiais wei.
- **Sąlygos.** Paskelbto daikto kaina, užstatas ir arbitras nekeičiami. Vienas daiktas vienu metu gali turėti tik vieną nebaigtą nuomą.
- **Vėlavimas.** Už kiekvieną pradėtą dieną iš užstato išskaičiuojama dienos kaina, bet ne daugiau nei visas užstatas. Suma užfiksuojama per `declareReturn`, todėl savininkas delsdamas jos nepadidins.
- **Pretenzija.** Kartu su mokesčiu už vėlavimą ji negali viršyti užstato. Arbitras negali skirti daugiau, nei prašyta.
- **Paskirstymas.** Nuomos mokestis tenka savininkui. Dalijamas tik užstatas.
- **Apskaita.** Įprastai sutarties balansas lygus `totalLocked + totalPending`. Tai tikrina testai.

### Kas nutinka, jei dalyvis nieko nedaro

| Kas neveikia | Terminas | Pasekmė |
|---|---|---|
| Savininkas neatsako į užklausą | nėra | Nuomininkas bet kada kviečia `cancelRequest` |
| Daiktas neperduotas arba gavimas nepatvirtintas | 2 d. | Visa suma nuomininkui |
| Nuomininkas negrąžina daikto | nuomos pabaiga + 2 d. | Savininkas gali pretenduoti į visą užstatą |
| Savininkas neapžiūri grąžinto daikto | 2 d. | Užstatas (be mokesčio už vėlavimą) nuomininkui |
| Nuomininkas neatsako į pretenziją | 3 d. | Pretenzija patenkinama |
| Arbitras nesprendžia ginčo | 7 d. | Pretenzija laikoma neįrodyta, užstatas (be mokesčio už vėlavimą) nuomininkui |

Sutartis pati savaime nepasileidžia. Pasibaigus terminui, savininkas arba nuomininkas turi iškviesti `finalizeExpired`, o negrąžinto daikto atveju savininkas kviečia `claimNotReturned`.

## 6. Ką sutartis užtikrina ir ko negali

**Užtikrina:** veiksmą atlieka tik teisę turintis adresas ir tik tinkamoje būsenoje; be nuomininko sutikimo, arbitro sprendimo ar praėjusio atsakymo termino savininkas iš užstato gauna tik mokestį už vėlavimą; tų pačių lėšų neįmanoma atsiimti du kartus.

**Prielaidos ir apribojimai:**

- Sutartis nemato fizinio pasaulio. Ji nežino, ar daiktas tikrai perduotas, grąžintas ar sugadintas, ir remiasi dalyvių patvirtinimais.
- Savininkas turi atiduoti daiktą tik nuomininkui patvirtinus `confirmPickup`. Kitaip nuomininkas gali daiktą pasiimti, gavimo nepatvirtinti ir po dviejų dienų atgauti visą sumą.
- Arbitru pasitikima. Jį parenka savininkas, todėl nuomininkas prieš mokėdamas turi įvertinti, ar jis nešališkas. Arbitro darbas neapmokamas.
- Jei daiktas vertesnis už užstatą, visas nuostolis nepadengiamas.
- Pretenzijų tekstai viešai matomi įvykiuose, todėl asmeninių duomenų juose rašyti negalima.
- Terminai remiasi bloko laiku (`block.timestamp`), kurį tinklas gali nežymiai paslinkti. Dienų tikslumo terminams tai nereikšminga.
- Sutarties auditas neatliktas. Ji skirta mokymuisi, ne tikroms lėšoms.

## 7. Skirtumai nuo bazinio prekybos modelio

| Bazinis modelis | Šis modelis |
|---|---|
| Vienas mokėjimas pardavėjui | Nuoma ir užstatas, kurie paskirstomi skirtingai |
| Prekė perduodama vieną kartą | Daiktas perduodamas, grąžinamas ir vėl nuomojamas |
| Terminai neprivalomi | Penki terminai su aiškiomis pasekmėmis |
| Ginčai neprivalomi | Pretenzija, atsakymas ir arbitro sprendimas |
| Pakanka vieno užsakymo | Daug daiktų ir nuomų vienoje sutartyje |
| – | Mokestis už vėlavimą |

### Projektavimo sprendimai

- **Atsiėmimas vietoje automatinio siuntimo.** Jei vieno dalyvio adresas nepriimtų ETH, automatinis siuntimas sustabdytų ir kito dalyvio išmoką. Su `withdraw` dalyviai vienas nuo kito nepriklauso.
- **Vienas `deadline` laukas.** Jis reiškia dabartinio etapo terminą, todėl visus neveikimo atvejus užbaigia viena funkcija `finalizeExpired`.
- **Neišspręstas ginčas – nuomininko naudai.** Pretenziją turi įrodyti ją pareiškęs savininkas.

## 8. Pagrindinės funkcijos

| Etapas | Funkcijos |
|---|---|
| Proceso pradžia | `listItem`, `setItemListed`, `requestRental` |
| Tarpiniai veiksmai | `approveRequest`, `confirmPickup`, `declareReturn` |
| Užbaigimas | `confirmReturn`, `withdraw` |
| Atšaukimas | `cancelRequest`, `rejectRequest` |
| Pretenzijos | `openClaim`, `claimNotReturned`, `acceptClaim`, `disputeClaim`, `resolveDispute` |
| Neveikimas | `finalizeExpired` |
| Skaitymas | `getItem`, `getRental`, `quote`, `pendingWithdrawals`, `itemCount`, `rentalCount`, `totalLocked`, `totalPending` |

Kiekvienas būsenos pokytis užregistruojamas įvykiu, pavyzdžiui, `RentalApproved` arba `RentalCompleted`.

## 9. Paleidimas

Reikia Node.js 22.13 ar naujesnės versijos (tikrinta su 22.23.5). Kitos versijos: Hardhat 3.25.0, Solidity 0.8.28, ethers 6.17.0.

```bash
npm ci
npm test
```

Diegimas vietiniame tinkle:

```bash
# 1 terminalas: tinklas (palikti veikiantį)
npm run node

# 2 terminalas
npm run deploy:local   # įdiegia sutartį ir paskelbia du daiktus
npm run demo:local     # atlieka visą sėkmingą eigą ir vieną neleistiną veiksmą
```

- RPC adresas: `http://127.0.0.1:8545`, chain ID: `31337`
- Sutarties adresas ir ABI įrašomi į `deployments/localhost.json`
- Norint pradėti nuo pradinės būsenos, tinklą 1 terminale reikia sustabdyti (Ctrl+C), vėl paleisti ir pakartoti diegimą

Naudojamos Hardhat bandomosios paskyros: #0 savininkas (jis ir įdiegia sutartį), #1 nuomininkas, #2 arbitras, #3 pašalinis. Jų raktai vieši ir visiems vienodi, todėl tikrų lėšų į šias paskyras siųsti negalima.

## 10. Testai

`npm test` paleidžia 44 testus, visi sėkmingi. Jie apima:

- sėkmingą eigą nuo užklausos iki lėšų atsiėmimo;
- atšaukimą, atmetimą ir visus `finalizeExpired` atvejus;
- mokestį už vėlavimą ir jo ribas;
- pretenzijas, ginčus ir arbitro sprendimo ribas;
- kiekvienos nuomos funkcijos teises, bandant ją kviesti visais neleistinais vaidmenimis;
- netinkamus duomenis, veiksmų tvarką ir pakartotinius veiksmus;
- lėšų apskaitą ir dvigubą atsiėmimą.

## 11. DI naudojimas, šaltiniai ir autoriaus indėlis

**DI.** v0.1 modelio projektas, sutartis, testai, scenarijai ir šis README parengti su Claude (Anthropic, modelis Claude Opus 5.5) pagal užduoties aprašymą.

**Autoriaus indėlis.** `[Aprašyti savais žodžiais: ką patikrinai, pakeitei, kokius sprendimus priėmei]`

**Šaltiniai.** Užduoties aprašymas (VU, 2026). Naudotos bibliotekos išvardytos `package.json`. Kodas iš kitų projektų neperimtas.

## 12. Versijos

- **v0.1** – modelis, sutartis, diegimas, testai
- v0.2 – DApp su MetaMask (planuojama)
- v0.3 – DI peržiūra ir palyginimas su v0.2 (planuojama)
