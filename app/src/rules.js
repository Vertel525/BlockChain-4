export const State = {
  Requested: 1,
  Approved: 2,
  Active: 3,
  ReturnDeclared: 4,
  ClaimOpened: 5,
  Disputed: 6,
  Completed: 7,
  Cancelled: 8,
};

export const STATE_LABELS = {
  1: "Laukia patvirtinimo",
  2: "Laukia perdavimo",
  3: "Nuomojama",
  4: "Apžiūrima",
  5: "Pareikšta pretenzija",
  6: "Sprendžiamas ginčas",
  7: "Užbaigta",
  8: "Atšaukta",
};

export const ROLE_LABELS = { owner: "Savininkas", renter: "Nuomininkas", arbiter: "Arbitras" };

const RETURN_GRACE_PERIOD = 2n * 24n * 60n * 60n;
const EXPIRABLE = [State.Approved, State.ReturnDeclared, State.ClaimOpened, State.Disputed];

export const isExpired = (rental, now) => EXPIRABLE.includes(rental.state) && now > rental.deadline;

const inTime = (rental, now) => now <= rental.deadline;

export const ACTIONS = [
  { name: "approveRequest", label: "Patvirtinti užklausą", roles: ["owner"], states: [State.Requested] },
  { name: "rejectRequest", label: "Atmesti užklausą", roles: ["owner"], states: [State.Requested], secondary: true },
  { name: "cancelRequest", label: "Atšaukti užklausą", roles: ["renter"], states: [State.Requested], secondary: true },
  { name: "confirmPickup", label: "Patvirtinti gavimą", roles: ["renter"], states: [State.Approved], when: inTime },
  { name: "declareReturn", label: "Pažymėti grąžinimą", roles: ["renter"], states: [State.Active] },
  { name: "confirmReturn", label: "Patvirtinti grąžinimą", roles: ["owner"], states: [State.Active, State.ReturnDeclared] },
  {
    name: "openClaim",
    label: "Pareikšti pretenziją",
    roles: ["owner"],
    states: [State.ReturnDeclared],
    secondary: true,
    when: (rental, now) => inTime(rental, now) && rental.deposit > rental.lateFee,
  },
  {
    name: "claimNotReturned",
    label: "Pranešti, kad negrąžinta",
    roles: ["owner"],
    states: [State.Active],
    secondary: true,
    when: (rental, now) => now > rental.deadline + RETURN_GRACE_PERIOD,
  },
  {
    name: "cancelClaim",
    label: "Atšaukti pretenziją",
    roles: ["owner"],
    states: [State.ClaimOpened, State.Disputed],
    secondary: true,
    optional: true,
  },
  { name: "acceptClaim", label: "Sutikti su pretenzija", roles: ["renter"], states: [State.ClaimOpened] },
  { name: "disputeClaim", label: "Ginčyti pretenziją", roles: ["renter"], states: [State.ClaimOpened], secondary: true, when: inTime },
  { name: "resolveDispute", label: "Priimti sprendimą", roles: ["arbiter"], states: [State.Disputed], when: inTime },
  { name: "finalizeExpired", label: "Užbaigti pasibaigus terminui", roles: ["owner", "renter"], states: EXPIRABLE, when: isExpired },
];

const same = (a, b) => Boolean(a && b) && a.toLowerCase() === b.toLowerCase();

export function roleOf(item, rental, account) {
  if (same(account, item.owner)) return "owner";
  if (same(account, rental.renter)) return "renter";
  if (same(account, item.arbiter)) return "arbiter";
  return null;
}

export function availableActions(item, rental, account, now) {
  const role = roleOf(item, rental, account);
  return ACTIONS.filter(
    (action) =>
      action.roles.includes(role) &&
      action.states.includes(rental.state) &&
      (!action.when || action.when(rental, now)),
  );
}

const WAITING_ROLES = {
  [State.Requested]: "owner",
  [State.Approved]: "renter",
  [State.Active]: "renter",
  [State.ReturnDeclared]: "owner",
  [State.ClaimOpened]: "renter",
  [State.Disputed]: "arbiter",
};

export function waitingRole(rental, now) {
  return isExpired(rental, now) ? null : WAITING_ROLES[rental.state] ?? null;
}

export function canRequest(item, account) {
  return (
    Boolean(account) &&
    item.listed &&
    item.activeRentalId === 0n &&
    !same(account, item.owner) &&
    !same(account, item.arbiter)
  );
}

export function nextStep(rental, now) {
  const expired = isExpired(rental, now);
  switch (rental.state) {
    case State.Requested:
      return "Savininkas turi patvirtinti arba atmesti užklausą. Iki tol nuomininkas gali ją atšaukti.";
    case State.Approved:
      return expired
        ? "Gavimas laiku nepatvirtintas. Užbaigus procesą, visa suma grįš nuomininkui."
        : "Nuomininkas patvirtina gavimą, kai savininkas perduoda daiktą.";
    case State.Active:
      return now > rental.deadline
        ? "Nuomos laikas baigėsi. Už kiekvieną pradėtą vėlavimo dieną iš užstato išskaičiuojama dienos kaina."
        : "Daiktas pas nuomininką. Grąžinęs jį, nuomininkas tai pažymi čia.";
    case State.ReturnDeclared:
      return expired
        ? "Savininkas pretenzijos nepareiškė. Nuomą galima užbaigti."
        : "Savininkas apžiūri daiktą ir patvirtina grąžinimą arba pareiškia pretenziją.";
    case State.ClaimOpened:
      return expired
        ? "Nuomininkas laiku neatsakė. Užbaigus procesą, pretenzija bus patenkinta."
        : "Nuomininkas sutinka su pretenzija arba ją ginčija.";
    case State.Disputed:
      return expired
        ? "Arbitras laiku nepriėmė sprendimo. Užbaigus procesą, pretenzija bus atmesta."
        : "Arbitras nustato, kiek prašomos sumos atitenka savininkui.";
    case State.Completed:
      return "Nuoma baigta, pinigai paskirstyti.";
    default:
      return "Nuoma neįvyko, visa suma grąžinta nuomininkui.";
  }
}
