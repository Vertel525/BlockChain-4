import { h } from "./dom.js";
import { dateTime, days, eth, sameAddress, shortAddress, timeLeft } from "./format.js";
import {
  ACTIONS, ROLE_LABELS, STATE_LABELS, State,
  availableActions, canRequest, nextStep, roleOf, waitingRole,
} from "./rules.js";

const STATE_TONES = { 5: "alert", 6: "alert", 7: "done", 8: "muted" };

const badge = (state) =>
  h("span", { class: `badge ${STATE_TONES[state] ?? "active"}` }, STATE_LABELS[state]);

const address = (value, account) =>
  h("span", { class: "address", title: value },
    shortAddress(value), sameAddress(value, account) && h("strong", {}, " (tu)"));

export function headerView({ wallet, deployment, snapshot, route, busy }, on) {
  const tabs = [["#/daiktai", "Daiktai"], ["#/nuomos", "Nuomos"]];
  const active = route.name === "items" ? "#/daiktai" : "#/nuomos";
  return [
    h("div", { class: "bar" },
      h("a", { class: "brand", href: "#/daiktai" }, "Nuoma su užstatu"),
      h("nav", { "aria-label": "Pagrindinis meniu" },
        tabs.map(([href, label]) =>
          h("a", { href, "aria-current": href === active && "page" }, label))),
      h("div", { class: "account" },
        wallet?.account
          ? [
              h("span", { class: `network ${wallet.isRightNetwork() ? "" : "wrong"}` },
                wallet.isRightNetwork()
                  ? `${deployment.chainName} (${wallet.chainId})`
                  : `Netinkamas tinklas (${wallet.chainId})`),
              h("button", {
                id: "account", class: "account-button", type: "button",
                title: `${wallet.account}\nPasirinkti kitas paskyras`,
                disabled: busy, onClick: on.chooseAccounts,
              },
                h("span", {}, shortAddress(wallet.account)),
                snapshot && h("small", {}, eth(snapshot.balance - (snapshot.balance % 10n ** 14n)))),
            ]
          : deployment && h("button", { id: "connect", class: "primary", type: "button", onClick: on.connect },
              "Prijungti MetaMask"))),
  ];
}

export function noticesView({ wallet, deployment, snapshot, testMode, busy }, on) {
  const notices = [];
  if (wallet?.account && !wallet.isRightNetwork()) {
    notices.push(h("div", { class: "notice alert" },
      h("p", {}, `MetaMask prijungta prie kito tinklo. Sutartis veikia tinkle „${deployment.chainName}“ (chain ID ${deployment.chainId}).`),
      h("button", { id: "switch", type: "button", onClick: on.switchNetwork }, "Perjungti tinklą")));
  }
  if (wallet?.account && snapshot && (snapshot.pending > 0n || testMode)) {
    notices.push(h("div", { class: "notice money" },
      h("p", {}, "Tau priskirta ", h("strong", {}, eth(snapshot.pending)), ". Pinigai lauks sutartyje, kol juos atsiimsi."),
      h("button", { id: "withdraw", class: "primary", type: "button", disabled: busy, onClick: on.withdraw }, "Atsiimti")));
  }
  return notices;
}

export function itemsView({ wallet, snapshot, testMode, busy }, on) {
  const account = wallet.account;
  return [
    h("div", { class: "page-title" },
      h("h1", {}, "Daiktai"),
      h("button", { id: "list-item", type: "button", disabled: busy, onClick: on.listItem }, "Paskelbti daiktą")),
    snapshot.items.length === 0 && h("p", { class: "empty" }, "Daiktų dar nėra. Paskelbk pirmą."),
    h("ul", { class: "items" }, snapshot.items.map((item) => {
      const isOwner = sameAddress(item.owner, account);
      const free = item.activeRentalId === 0n;
      return h("li", { class: "item" },
        h("div", { class: "item-main" },
          h("h2", {}, item.title),
          h("p", {}, "Savininkas ", address(item.owner, account), ", arbitras ", address(item.arbiter, account))),
        h("dl", { class: "terms" },
          h("div", {}, h("dt", {}, "Dienos kaina"), h("dd", {}, eth(item.pricePerDay))),
          h("div", {}, h("dt", {}, "Užstatas"), h("dd", {}, eth(item.deposit))),
          h("div", {}, h("dt", {}, "Ilgiausiai"), h("dd", {}, days(item.maxDays)))),
        h("div", { class: "item-actions" },
          !free && h("a", { href: `#/nuoma/${item.activeRentalId}` }, `Užimta: nuoma #${item.activeRentalId}`),
          free && !item.listed && h("span", { class: "hint" }, "Nebeskelbiama"),
          !account && free && item.listed && h("span", { class: "hint" }, "Laisva"),
          (canRequest(item, account) || (testMode && account)) &&
            h("button", {
              id: `rent-${item.id}`, class: "primary", type: "button", disabled: busy,
              onClick: () => on.requestRental(item),
            }, "Nuomotis"),
          (isOwner || (testMode && account)) &&
            h("button", {
              id: `toggle-${item.id}`, type: "button", disabled: busy,
              onClick: () => on.toggleItem(item),
            }, item.listed ? "Nebeskelbti" : "Skelbti vėl")));
    })),
  ];
}

export function rentalsView({ wallet, snapshot }) {
  const account = wallet.account;
  const groups = { act: [], mine: [], other: [] };
  for (const rental of [...snapshot.rentals].reverse()) {
    const item = snapshot.items[Number(rental.itemId) - 1];
    const role = roleOf(item, rental, account);
    const key = !role ? "other" : availableActions(item, rental, account, snapshot.now).some(({ optional }) => !optional) ? "act" : "mine";
    groups[key].push({ rental, item, role });
  }
  const section = (title, rows) => rows.length > 0 && h("section", {},
    h("h2", {}, title),
    h("ul", { class: "rentals" }, rows.map(({ rental, item, role }) =>
      h("li", {}, h("a", { href: `#/nuoma/${rental.id}` },
        h("span", { class: "rental-name" }, h("strong", {}, item.title), h("small", {}, `Nuoma #${rental.id}, ${days(rental.rentalDays)}`)),
        h("span", { class: "hint" }, role ? `Tu: ${ROLE_LABELS[role].toLowerCase()}` : ""),
        badge(rental.state))))));
  return [
    h("div", { class: "page-title" }, h("h1", {}, "Nuomos")),
    snapshot.rentals.length === 0 &&
      h("p", { class: "empty" }, "Nuomų dar nėra. ", h("a", { href: "#/daiktai" }, "Išsirink daiktą"), " ir pateik užklausą."),
    section("Gali veikti dabar", groups.act),
    section("Kitos tavo nuomos", groups.mine),
    section(account ? "Kitų dalyvių nuomos" : "Visos nuomos", groups.other),
  ];
}

function moneyView(rental, history) {
  const total = rental.rent + rental.deposit;
  const completed = history.find(({ name }) => name === "RentalCompleted");
  let title = `Sutartis saugo ${eth(total)}`;
  let parts;
  if (rental.state === State.Cancelled) {
    title = "Pinigai paskirstyti";
    parts = [["rest", "Grąžinta nuomininkui", total]];
  } else if (rental.state === State.Completed) {
    title = "Pinigai paskirstyti";
    parts = completed
      ? [["rent", "Savininkui", completed.args.ownerAmount], ["rest", "Nuomininkui", completed.args.renterAmount]]
      : [];
  } else {
    parts = [
      ["rent", "Nuoma savininkui", rental.rent],
      ["late", "Už vėlavimą", rental.lateFee],
      ["claim", "Ginčytina dalis", rental.claimAmount],
      ["rest", "Nuomininko užstatas", rental.deposit - rental.lateFee - rental.claimAmount],
    ];
  }
  const visible = parts.filter(([, , amount]) => amount > 0n);
  return h("section", { class: "money-split" },
    h("h2", {}, title),
    h("div", { class: "split", "aria-hidden": "true" }, visible.map(([tone, , amount]) =>
      h("span", { class: tone, style: { flexGrow: String(Number((amount * 1000n) / total) || 1) } }))),
    h("ul", {}, visible.map(([tone, label, amount]) =>
      h("li", {}, h("i", { class: tone, "aria-hidden": "true" }), h("span", {}, label), h("strong", {}, eth(amount))))));
}

const HISTORY = {
  RentalRequested: (a) => ["Pateikta užklausa", `Nuomininkas sumokėjo ${eth(a.rent + a.deposit)}.`],
  RentalApproved: () => ["Užklausa patvirtinta"],
  PickupConfirmed: () => ["Daiktas gautas"],
  ReturnDeclared: (a) => ["Pažymėta, kad grąžinta", a.lateFee > 0n && `Už vėlavimą išskaičiuota ${eth(a.lateFee)}.`],
  ClaimOpened: (a) => [`Pretenzija: ${eth(a.amount)}`, `„${a.reason}“`],
  ClaimCancelled: () => ["Savininkas atšaukė pretenziją"],
  ClaimDisputed: (a) => ["Pretenzija užginčyta", `„${a.response}“`],
  DisputeResolved: (a) => ["Arbitro sprendimas", `Savininkui skirta ${eth(a.awardedToOwner)} iš prašytos sumos.`],
  RentalCompleted: () => ["Nuoma užbaigta"],
  RentalCancelled: (a) => ["Nuoma atšaukta", `Nuomininkui grąžinta ${eth(a.refund)}.`],
};

function waitingHint(item, rental, role, now) {
  const waiting = waitingRole(rental, now);
  if (!waiting) return "Nuomą užbaigti dabar gali savininkas arba nuomininkas.";
  const address = { owner: item.owner, renter: rental.renter, arbiter: item.arbiter }[waiting];
  const turn = `Dabar veiksmą turi atlikti ${ROLE_LABELS[waiting].toLowerCase()} (${shortAddress(address)}).`;
  const early = role === "arbiter" && rental.state < State.Disputed;
  return early ? `${turn} Arbitras sprendžia tik tada, kai nuomininkas užginčija pretenziją.` : turn;
}

export function rentalView({ wallet, snapshot, history, route, testMode, busy }, on) {
  const rental = snapshot.rentals[Number(route.id) - 1];
  if (!rental) {
    return [h("p", { class: "empty" }, `Nuomos #${route.id} nėra. `, h("a", { href: "#/nuomos" }, "Visos nuomos"))];
  }
  const account = wallet.account;
  const item = snapshot.items[Number(rental.itemId) - 1];
  const role = roleOf(item, rental, account);
  const allowed = availableActions(item, rental, account, snapshot.now);
  const shown = testMode && account ? ACTIONS : allowed;
  const people = [["owner", item.owner], ["renter", rental.renter], ["arbiter", item.arbiter]];

  let actionHint = null;
  if (!account) actionHint = "Prijunk MetaMask, kad matytum savo veiksmus.";
  else if (rental.state < State.Completed && !allowed.some(({ optional }) => !optional)) {
    actionHint = [!role && "Ši paskyra nuomoje nedalyvauja.", waitingHint(item, rental, role, snapshot.now)]
      .filter(Boolean).join(" ");
  } else if (!role) actionHint = "Ši paskyra nuomoje nedalyvauja.";

  return [
    h("a", { class: "back", href: "#/nuomos" }, "Visos nuomos"),
    h("div", { class: "page-title" },
      h("div", {}, h("h1", {}, item.title), h("p", { class: "hint" }, `Nuoma #${rental.id}, ${days(rental.rentalDays)}`)),
      badge(rental.state)),
    h("div", { class: "rental" },
      h("div", { class: "rental-main" },
        h("section", { class: "step" },
          h("p", { class: "next" }, nextStep(rental, snapshot.now)),
          rental.deadline > 0n && h("p", { class: `deadline ${snapshot.now > rental.deadline ? "expired" : ""}` },
            `Terminas ${dateTime(rental.deadline)}, ${timeLeft(rental.deadline, snapshot.now)}`),
          actionHint && h("p", { class: "hint" }, actionHint),
          shown.length > 0 && h("div", { class: "actions" }, shown.map((action) =>
            h("button", {
              id: `act-${action.name}`, type: "button", disabled: busy,
              class: allowed.includes(action) && !action.secondary && "primary",
              onClick: () => on.act(action, rental),
            }, action.label)))),
        moneyView(rental, history)),
      h("aside", {},
        h("section", {},
          h("h2", {}, "Dalyviai"),
          h("dl", { class: "people" }, people.map(([key, value]) =>
            h("div", {}, h("dt", {}, ROLE_LABELS[key]), h("dd", {}, address(value, account)))))),
        h("section", {},
          h("h2", {}, "Eiga"),
          h("ol", { class: "history" }, history.map(({ name, args, time }) => {
            const [title, text] = HISTORY[name](args);
            return h("li", {}, h("strong", {}, title), text && h("p", {}, text), h("time", {}, dateTime(time)));
          }))))),
  ];
}

export function testModeView({ wallet, testMode }, on) {
  if (!wallet?.account) return null;
  return h("footer", {},
    h("label", {},
      h("input", { id: "test-mode", type: "checkbox", checked: testMode, onChange: on.toggleTestMode }),
      h("span", {}, h("strong", {}, "Rodyti ir neleistinus veiksmus"),
        h("small", {}, "Skirta patikrinti, kad teises tikrina pati sutartis, o ne mygtukų slėpimas."))));
}

export function transactionView(transaction, onClose) {
  if (!transaction) return [];
  const { phase, label, message, hash } = transaction;
  const titles = {
    checking: "Tikrinama sutartyje",
    wallet: "Patvirtink MetaMask lange",
    mining: "Laukiama įrašymo į bloką",
    done: "Įrašyta į grandinę",
    failed: "Neatlikta",
  };
  return [h("div", { class: `transaction ${phase}` },
    h("div", {},
      h("strong", {}, titles[phase]),
      h("p", {}, message ?? label),
      hash && h("small", { title: hash }, `Transakcija ${hash.slice(0, 10)}…${hash.slice(-6)}`)),
    ["done", "failed"].includes(phase) &&
      h("button", { id: "close-transaction", type: "button", "aria-label": "Uždaryti pranešimą", onClick: onClose }, "Uždaryti"))];
}
