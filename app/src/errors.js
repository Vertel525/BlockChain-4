import { dateTime, eth } from "./format.js";
import { STATE_LABELS } from "./rules.js";

const FIELDS = {
  title: "pavadinimas",
  pricePerDay: "dienos kaina",
  deposit: "užstatas",
  maxDays: "ilgiausia trukmė",
  arbiter: "arbitro adresas",
  listed: "skelbimo būsena",
  rentalDays: "nuomos trukmė",
  amount: "pretenzijos suma",
  reason: "priežastis",
  response: "paaiškinimas",
  awardedToOwner: "savininkui skiriama suma",
};

const CONTRACT_ERRORS = {
  ItemNotFound: ([id]) => `daikto #${id} nėra.`,
  RentalNotFound: ([id]) => `nuomos #${id} nėra.`,
  NotAuthorized: () => "ši paskyra neturi teisės atlikti šio veiksmo.",
  InvalidState: ([state]) => `dabartinėje būsenoje („${STATE_LABELS[Number(state)] ?? "nežinoma"}“) šis veiksmas negalimas.`,
  InvalidInput: ([field]) => `netinkama reikšmė: ${FIELDS[field] ?? field}.`,
  ItemUnavailable: () => "daiktas užimtas arba nebeskelbiamas.",
  WrongPayment: ([expected]) => `reikia sumokėti tiksliai ${eth(expected)}.`,
  DeadlinePassed: ([deadline]) => `terminas baigėsi ${dateTime(deadline)}.`,
  DeadlineNotReached: ([deadline]) => `dar per anksti, terminas baigiasi ${dateTime(deadline)}.`,
  NothingToWithdraw: () => "šiai paskyrai priskirtų pinigų nėra.",
  TransferFailed: () => "paskyra nepriėmė pervedimo.",
};

function findRevertData(error, depth = 0) {
  if (!error || typeof error !== "object" || depth > 5) return null;
  if (typeof error.data === "string" && /^0x[0-9a-f]{8,}$/i.test(error.data)) return error.data;
  for (const key of ["data", "error", "info", "cause"]) {
    const found = findRevertData(error[key], depth + 1);
    if (found) return found;
  }
  return null;
}

export function isRejectedByUser(error) {
  return error?.code === "ACTION_REJECTED" || error?.code === 4001 || error?.info?.error?.code === 4001;
}

export function contractError(error, contractInterface) {
  if (error?.revert) return error.revert;
  const data = findRevertData(error);
  if (!data) return null;
  try {
    return contractInterface.parseError(data);
  } catch {
    return null;
  }
}

export function explainError(error, contractInterface) {
  if (isRejectedByUser(error)) return "Veiksmas atšauktas piniginėje. Niekas nepasikeitė.";
  const revert = contractInterface && contractError(error, contractInterface);
  if (revert && CONTRACT_ERRORS[revert.name]) {
    return `Sutartis veiksmą atmetė: ${CONTRACT_ERRORS[revert.name](revert.args)}`;
  }
  if (error?.userMessage) return error.userMessage;
  if (error?.code === -32002 || error?.info?.error?.code === -32002 || error?.error?.code === -32002) {
    return "MetaMask jau laukia atsakymo. Atidaryk piniginės langą.";
  }
  if (error?.code === "INSUFFICIENT_FUNDS" || /insufficient funds/i.test(error?.message ?? "")) {
    return "Paskyroje nepakanka ETH šiai sumai ir tinklo mokesčiui.";
  }
  if (error?.code === "TRANSACTION_REPLACED") return "Transakcija atšaukta arba pakeista piniginėje.";
  if (error?.code === "CALL_EXCEPTION") return "Sutartis veiksmą atmetė. Atnaujink puslapį ir patikrink nuomos būseną.";
  if (error?.code === "TIMEOUT") return "Transakcija per dvi minutes nepatvirtinta. Patikrink ją piniginėje.";
  console.error(error);
  return "Veiksmo atlikti nepavyko. Patikrink, ar veikia tinklas ir ar MetaMask prijungta prie jo.";
}

export function userError(message) {
  return Object.assign(new Error(message), { userMessage: message });
}
