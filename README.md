# Įrangos nuoma su užstatu

Blokų grandinių technologijos, 4-oji praktinė užduotis. **Versija: v0.3** (išmanioji sutartis, DApp su MetaMask, testai, DI peržiūra).

Autorius (-iai): Matas Vertelis

## 1. Problema

Nuomojant įrangą tarp nepažįstamų žmonių, abi šalys rizikuoja. Nuomininkas, pervedęs užstatą savininkui, gali jo neatgauti. Savininkas, atidavęs daiktą be užstato, gali likti su sugadintu daiktu arba visai be jo.

Sutartis `RentalEscrow` nuomos mokestį ir užstatą laiko pati. Pinigai paskirstomi pagal iš anksto žinomas taisykles, o kiekvienas etapas, kuriame laukiama kitos šalies, turi terminą arba išėjimą, todėl lėšos neužstringa dėl vieno dingusio dalyvio.

## 2. Dalyviai ir jų teisės

| Dalyvis | Ką gali daryti |
|---|---|
| **Savininkas** | Skelbti daiktą, stabdyti skelbimą, patvirtinti ar atmesti užklausą, patvirtinti grąžinimą, pareikšti ar atšaukti pretenziją |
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
| `ClaimOpened` | Laukiama nuomininko atsakymo | `acceptClaim`, `disputeClaim`, `cancelClaim`; po termino `finalizeExpired` |
| `Disputed` | Laukiama arbitro | `resolveDispute`, `cancelClaim`; po termino `finalizeExpired` |
| `Completed` | **Galutinė**, lėšos paskirstytos | – |
| `Cancelled` | **Galutinė**, viskas grąžinta nuomininkui | – |

## 5. Pagrindinės taisyklės

- **Mokėjimas.** Priimama tik tiksli suma: `kaina už dieną × dienos + užstatas`. Visos sumos skaičiuojamos sveikaisiais wei.
- **Sąlygos.** Paskelbto daikto kaina, užstatas ir arbitras nekeičiami. Vienas daiktas vienu metu gali turėti tik vieną nebaigtą nuomą.
- **Vėlavimas.** Už kiekvieną pradėtą dieną iš užstato išskaičiuojama dienos kaina, bet ne daugiau nei visas užstatas. Suma užfiksuojama per `declareReturn`, todėl savininkas delsdamas jos nepadidins.
- **Pretenzija.** Kartu su mokesčiu už vėlavimą ji negali viršyti užstato. Arbitras negali skirti daugiau, nei prašyta. Kol ginčas neišspręstas, savininkas pretenziją gali atšaukti (`cancelClaim`).
- **Paskirstymas.** Nuomos mokestis tenka savininkui. Dalijamas tik užstatas.
- **Apskaita.** Įprastai sutarties balansas lygus `totalLocked + totalPending`. Tai tikrina testai.

### Kas nutinka, jei dalyvis nieko nedaro

| Kas neveikia | Terminas | Pasekmė |
|---|---|---|
| Savininkas neatsako į užklausą | nėra | Nuomininkas bet kada kviečia `cancelRequest` |
| Daiktas neperduotas arba gavimas nepatvirtintas | 2 d. | Visa suma nuomininkui |
| Nuomininkas negrąžina daikto | nuomos pabaiga + 2 d. | Savininkui iškart priskiriamas 2 dienų mokestis už vėlavimą, į likusią užstato dalį jis gali pretenduoti |
| Savininkas neapžiūri grąžinto daikto | 2 d. | Užstatas (be mokesčio už vėlavimą) nuomininkui |
| Nuomininkas neatsako į pretenziją | 3 d. | Pretenzija patenkinama |
| Arbitras nesprendžia ginčo | 7 d. | Pretenzija laikoma neįrodyta, užstatas (be mokesčio už vėlavimą) nuomininkui |

Sutartis pati savaime nepasileidžia. Pasibaigus terminui, savininkas arba nuomininkas turi iškviesti `finalizeExpired`, o negrąžinto daikto atveju savininkas kviečia `claimNotReturned`.

## 6. Ką sutartis užtikrina ir ko negali

**Užtikrina:** veiksmą atlieka tik teisę turintis adresas ir tik tinkamoje būsenoje; be nuomininko sutikimo, arbitro sprendimo ar praėjusio atsakymo termino savininkas iš užstato gauna tik mokestį už vėlavimą; tų pačių lėšų neįmanoma atsiimti du kartus.

**Prielaidos ir apribojimai:**

- Jei nuomininkas daiktą grąžino, bet nepažymėjo `declareReturn` ir praleido papildomas 2 dienas, šių dienų mokesčio jis nebegali ginčyti.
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
| Pretenzijos | `openClaim`, `claimNotReturned`, `cancelClaim`, `acceptClaim`, `disputeClaim`, `resolveDispute` |
| Neveikimas | `finalizeExpired` |
| Skaitymas | `getItem`, `getRental`, `quote`, `pendingWithdrawals`, `itemCount`, `rentalCount`, `totalLocked`, `totalPending` |

Kiekvienas būsenos pokytis užregistruojamas įvykiu, pavyzdžiui, `RentalApproved` arba `RentalCompleted`.

## 9. Paleidimas

Reikia:

- Node.js 22.13 ar naujesnės versijos (tikrinta su 22.23.5);
- naršyklės su MetaMask plėtiniu.

Kitos versijos: Hardhat 3.25.0, Solidity 0.8.28, ethers 6.17.0, Vite 8.4.4.

### Komandos

```bash
npm ci
npm test
```

```bash
# 1 terminalas: vietinis tinklas (palikti veikiantį)
npm run node

# 2 terminalas: sutarties diegimas, tada sąsaja
npm run deploy:local
npm run app
```

Sąsaja atidaroma adresu <http://localhost:5173>.

| | |
|---|---|
| RPC adresas | `http://127.0.0.1:8545` |
| Chain ID | `31337` |
| Tinklo pavadinimas | Hardhat Local |
| Sutarties adresas ir ABI | `npm run deploy:local` įrašo į `app/public/deployment.json`, iš ten juos nuskaito sąsaja |

### MetaMask paruošimas

1. Susikurti atskirą naršyklės profilį su nauja MetaMask pinigine, kad bandomosios paskyros nesimaišytų su tikromis.
2. Į MetaMask importuoti keturias paskyras, naudojant privačius raktus, kuriuos parodo `npm run node`:

   | Paskyra | Vaidmuo |
   |---|---|
   | #0 | Savininkas (įdiegia sutartį ir paskelbia du daiktus) |
   | #1 | Nuomininkas |
   | #2 | Arbitras |
   | #3 | Pašalinis |

3. Sąsajoje paspausti „Prijungti MetaMask“ ir pažymėti **visas keturias** paskyras.
4. Jei rodomas netinkamas tinklas, paspausti „Perjungti tinklą“. Jei tinklo piniginėje dar nėra, MetaMask pasiūlys jį pridėti.

Šių paskyrų raktai vieši ir visiems vienodi, todėl **tikrų lėšų į jas siųsti negalima**.

### Laiko persukimas

Terminams patikrinti vietinio tinklo laiką galima pasukti į priekį, pavyzdžiui, 3 dienomis:

```bash
npm run time 3
```

### Pradžia nuo pradinės būsenos

Sustabdyti `npm run node` (Ctrl+C), vėl jį paleisti ir pakartoti `npm run deploy:local`, tada atnaujinti puslapį. MetaMask gali prisiminti senus transakcijų numerius (nonce). Jei transakcija po to nepavyksta, MetaMask nustatymuose reikia išvalyti paskyros veiklos duomenis.

Sutartį be naršyklės galima patikrinti komanda `npm run demo:local`.

## 10. Sąsaja ir sutarties funkcijos

| Veiksmas sąsajoje | Kas atlieka | Sutarties funkcija |
|---|---|---|
| Paskelbti daiktą | Bet kas (tampa savininku) | `listItem` |
| Nebeskelbti / Skelbti vėl | Savininkas | `setItemListed` |
| Nuomotis → Pateikti užklausą | Nuomininkas | `requestRental` (su ETH) |
| Atšaukti užklausą | Nuomininkas | `cancelRequest` |
| Patvirtinti / Atmesti užklausą | Savininkas | `approveRequest` / `rejectRequest` |
| Patvirtinti gavimą | Nuomininkas | `confirmPickup` |
| Pažymėti grąžinimą | Nuomininkas | `declareReturn` |
| Patvirtinti grąžinimą | Savininkas | `confirmReturn` |
| Pareikšti pretenziją | Savininkas | `openClaim` |
| Pranešti, kad negrąžinta | Savininkas | `claimNotReturned` |
| Atšaukti pretenziją | Savininkas | `cancelClaim` |
| Sutikti su pretenzija / Ginčyti pretenziją | Nuomininkas | `acceptClaim` / `disputeClaim` |
| Priimti sprendimą | Arbitras | `resolveDispute` |
| Užbaigti pasibaigus terminui | Savininkas arba nuomininkas | `finalizeExpired` |
| Atsiimti | Kam priskirta pinigų | `withdraw` |

Duomenys skaitomi tiesiai iš tinklo per RPC, todėl matomi ir neprijungus piniginės. Būseną keičiantys veiksmai siunčiami per MetaMask.

**Veiksmo eiga.** Prieš atidarydama MetaMask, sąsaja veiksmą patikrina per `eth_call`. Jei sutartis jį atmestų, iškart parodoma priežastis ir transakcija nesiunčiama. Jei ne, rodomi etapai: „Patvirtink MetaMask lange“, „Laukiama įrašymo į bloką“, „Įrašyta į grandinę“.

**Neleistini veiksmai.** Paprastai rodomi tik tie mygtukai, kuriais paskyra gali pasinaudoti. Puslapio apačioje pažymėjus „Rodyti ir neleistinus veiksmus“, nuomos puslapyje rodomi visi. Taip galima įsitikinti, kad teises tikrina pati sutartis.

### Ekranvaizdžiai

Daiktų sąrašas:

![Daiktų sąrašas](docs/daiktai.png)

Nuoma su pareikšta pretenzija:

![Nuomos puslapis su pretenzija](docs/nuoma.png)

Sutartis atmeta pašalinės paskyros veiksmą:

![Atmestas neleistinas veiksmas](docs/neleistinas.png)

### Kodo struktūra

| Failas | Paskirtis |
|---|---|
| `contracts/RentalEscrow.sol` | Išmanioji sutartis |
| `contracts/test/ReentrantRenter.sol` | Kenkėjiškas gavėjas, naudojamas tik testuose |
| `app/src/main.js` | Programos būsena, maršrutai ir transakcijų siuntimas |
| `app/src/chain.js` | Duomenų ir įvykių skaitymas iš sutarties |
| `app/src/wallet.js` | MetaMask prijungimas, tinklo ir paskyros pokyčiai |
| `app/src/rules.js` | Kokius veiksmus rodyti pagal vaidmenį, būseną ir terminą |
| `app/src/views.js`, `forms.js`, `dom.js` | Puslapiai ir formos |
| `app/src/errors.js` | Klaidų vertimas į suprantamas žinutes |

## 11. Testai

### Automatiniai

`npm test` paleidžia 62 testus, visi sėkmingi. Jie apima:

- sėkmingą eigą nuo užklausos iki lėšų atsiėmimo;
- atšaukimą, atmetimą ir visus `finalizeExpired` atvejus;
- mokestį už vėlavimą, pretenzijas, ginčus ir jų sumų ribas;
- kiekvienos nuomos funkcijos teises, bandant ją kviesti visais neleistinais vaidmenimis;
- netinkamus duomenis, veiksmų tvarką ir pakartotinius veiksmus;
- lėšų apskaitą, dvigubą atsiėmimą, pakartotinį įėjimą (reentrancy) ir gavėją, kuris nepriima ETH;
- sąsajos ir sutarties atitikimą: kiekvienoje būsenoje kiekvienam vaidmeniui rodomi lygiai tie veiksmai, kuriuos sutartis leidžia;
- DI peržiūros radinius (`test/ReviewFindings.js`).


### Rankiniai, su MetaMask

| # | Veiksmas | Laukiamas rezultatas | Rezultatas |
|---|---|---|---|
| 1 | Prijungti MetaMask, kai pasirinktas kitas tinklas | Rodomas įspėjimas, perjungus matomas `Hardhat Local (31337)` | 
| 2 | #1 pateikia užklausą, #0 patvirtina, #1 patvirtina gavimą ir pažymi grąžinimą, #0 patvirtina grąžinimą | Būsena „Užbaigta“ |
| 3 | #0 ir #1 atsiima pinigus | Abu gauna savo dalį, pranešimas apie priskirtą sumą dingsta |
| 4 | #1 pateikia užklausą ir ją atšaukia | Būsena „Atšaukta“, visa suma priskirta nuomininkui |
| 5 | Pretenzija, ginčas ir arbitro (#2) sprendimas | Užstatas padalijamas pagal sprendimą | `
| 6 | Pakeisti paskyrą MetaMask, kai atidarytas nuomos puslapis | Paskyra ir galimi veiksmai atsinaujina | 
| 7 | MetaMask lange atmesti transakciją | „Veiksmas atšauktas piniginėje. Niekas nepasikeitė.“
| 8 | Su #3 įjungti neleistinus veiksmus ir bandyti patvirtinti užklausą | „Sutartis veiksmą atmetė: ši paskyra neturi teisės…“ |


## 12. Versijos

- **v0.1** – modelis, sutartis, diegimas, testai
- **v0.2** – DApp su MetaMask, papildyti testai
- **v0.3** – DI peržiūra, pataisymai ir palyginimas su v0.2
