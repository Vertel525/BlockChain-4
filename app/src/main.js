import "@fontsource-variable/archivo/wdth.css";
import "./style.css";
import { createReader, loadDeployment } from "./chain.js";
import { h } from "./dom.js";
import { explainError, userError } from "./errors.js";
import { actionForms, listItemForm, rentForm } from "./forms.js";
import { eth } from "./format.js";
import { headerView, itemsView, noticesView, rentalsView, rentalView, testModeView, transactionView } from "./views.js";
import { createWallet } from "./wallet.js";

const REFRESH_INTERVAL = 3000;

const state = {
  deployment: null,
  wallet: null,
  snapshot: null,
  history: [],
  problem: null,
  route: readRoute(),
  testMode: false,
  busy: false,
  transaction: null,
};
let reader;
let renderedKey;
let refreshId = 0;

function readRoute() {
  const [, page, id] = location.hash.split("/");
  if (page === "nuoma" && /^\d{1,9}$/.test(id)) return { name: "rental", id: BigInt(id) };
  return { name: page === "nuomos" ? "rentals" : "items" };
}

function pageView() {
  if (state.problem) return [h("p", { class: "empty" }, state.problem)];
  if (!state.snapshot) return [h("p", { class: "empty" }, "Skaitomi sutarties duomenys…")];
  const view = { items: itemsView, rentals: rentalsView, rental: rentalView }[state.route.name];
  return view(state, handlers);
}

function render() {
  const focused = document.activeElement?.id;
  const present = (nodes) => nodes.flat().filter(Boolean);
  document.getElementById("header").replaceChildren(...present(headerView(state, handlers)));
  document.getElementById("main").replaceChildren(
    ...present([noticesView(state, handlers), pageView(), state.snapshot && !state.problem && testModeView(state, handlers)]),
  );
  document.getElementById("transaction").replaceChildren(
    ...transactionView(state.transaction, () => showTransaction(null)),
  );
  if (focused && document.activeElement?.id !== focused) document.getElementById(focused)?.focus({ preventScroll: true });
}

function showTransaction(transaction) {
  state.transaction = transaction;
  render();
}

function snapshotKey() {
  const { snapshot, history, problem, route, wallet } = state;
  return JSON.stringify(
    [snapshot && { ...snapshot, now: snapshot.now / 60n }, snapshot?.rentals.map((rental) => snapshot.now > rental.deadline),
      history.length, problem, route, wallet.account, wallet.chainId],
    (_, value) => (typeof value === "bigint" ? value.toString() : value),
  );
}

async function refresh() {
  const id = ++refreshId;
  const { route } = state;
  const account = state.wallet.account;
  let snapshot = null;
  let history = [];
  let problem = null;
  try {
    snapshot = await reader.read(account);
    if (route.name === "rental" && route.id > 0n && route.id <= BigInt(snapshot.rentals.length)) {
      history = await reader.history(route.id);
    }
  } catch (error) {
    problem = explainError(error, reader.contract.interface);
  }
  if (id !== refreshId) return;
  Object.assign(state, { snapshot, history, problem });
  const key = snapshotKey();
  if (key !== renderedKey) {
    renderedKey = key;
    render();
  }
}

async function send(label, name, args = [], value = 0n) {
  if (state.busy) return;
  state.busy = true;
  let hash;
  try {
    if (!state.wallet.account) await state.wallet.connect();
    if (!state.wallet.account) throw userError("Pirmiausia prijunk MetaMask paskyrą.");
    if (!state.wallet.isRightNetwork()) throw userError(`Pirmiausia perjunk MetaMask į tinklą „${state.deployment.chainName}“.`);

    showTransaction({ phase: "checking", label });
    await reader.contract[name].staticCall(...args, { from: state.wallet.account, value });

    showTransaction({ phase: "wallet", label });
    const contract = reader.contract.connect(await state.wallet.signer());
    const transaction = await contract[name](...args, { value });
    hash = transaction.hash;

    showTransaction({ phase: "mining", label, hash });
    const receipt = await transaction.wait(1, 120_000);
    state.transaction = { phase: "done", label: `${label}. Blokas ${receipt.blockNumber}.`, hash: receipt.hash };
  } catch (error) {
    state.transaction = { phase: "failed", message: explainError(error, reader.contract.interface), hash };
  }
  state.busy = false;
  await refresh();
  render();
}

async function withWallet(task) {
  try {
    await task();
  } catch (error) {
    showTransaction({ phase: "failed", message: explainError(error) });
  }
}

const handlers = {
  connect: () => withWallet(() => state.wallet.connect()),
  chooseAccounts: () => withWallet(() => state.wallet.chooseAccounts()),
  switchNetwork: () => withWallet(() => state.wallet.switchNetwork()),
  toggleTestMode: (event) => {
    state.testMode = event.target.checked;
    render();
  },
  withdraw: () => send("Pinigų atsiėmimas", "withdraw"),
  toggleItem: (item) =>
    send(item.listed ? "Skelbimo sustabdymas" : "Skelbimo atnaujinimas", "setItemListed", [item.id, !item.listed]),
  listItem: async () => {
    const data = await listItemForm();
    if (data) await send(`Daikto skelbimas: ${data.title}`, "listItem", Object.values(data));
  },
  requestRental: async (item) => {
    const data = await rentForm(item);
    if (!data) return;
    const value = item.pricePerDay * BigInt(data.rentalDays) + item.deposit;
    await send(`Nuomos užklausa: ${item.title}, ${eth(value)}`, "requestRental", [item.id, data.rentalDays], value);
  },
  act: async (action, rental) => {
    const data = actionForms[action.name] ? await actionForms[action.name](rental) : {};
    if (data) await send(action.label, action.name, [rental.id, ...Object.values(data)]);
  },
};

async function start() {
  render();
  try {
    state.deployment = await loadDeployment();
  } catch (error) {
    state.problem = explainError(error);
    render();
    return;
  }
  reader = createReader(state.deployment);
  state.wallet = createWallet(state.deployment, () => {
    if (!state.busy) state.transaction = null;
    render();
    refresh();
  });
  await withWallet(() => state.wallet.start());
  window.addEventListener("hashchange", async () => {
    state.route = readRoute();
    state.history = [];
    if (!state.busy) state.transaction = null;
    await refresh();
    window.scrollTo(0, 0);
  });
  const poll = async () => {
    await refresh();
    setTimeout(poll, REFRESH_INTERVAL);
  };
  await poll();
}

start();
