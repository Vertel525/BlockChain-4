import { Contract, JsonRpcProvider, zeroPadValue, toBeHex } from "ethers";
import { userError } from "./errors.js";

const HISTORY_EVENTS = [
  "RentalRequested",
  "RentalApproved",
  "PickupConfirmed",
  "ReturnDeclared",
  "ClaimOpened",
  "ClaimDisputed",
  "DisputeResolved",
  "RentalCompleted",
  "RentalCancelled",
];

export async function loadDeployment() {
  try {
    const response = await fetch("/deployment.json", { cache: "no-store" });
    return await response.json();
  } catch {
    throw userError("Sutartis dar neįdiegta. Terminale paleisk „npm run deploy:local“.");
  }
}

const range = (count) => Array.from({ length: Number(count) }, (_, index) => BigInt(index + 1));

export function createReader({ rpcUrl, chainId, address, abi, deployBlock }) {
  const provider = new JsonRpcProvider(rpcUrl, chainId, { staticNetwork: true, cacheTimeout: -1 });
  const contract = new Contract(address, abi, provider);
  const blockTimes = new Map();

  async function readItem(id) {
    const item = await contract.getItem(id);
    return {
      id,
      owner: item.owner,
      arbiter: item.arbiter,
      listed: item.listed,
      maxDays: Number(item.maxDays),
      pricePerDay: item.pricePerDay,
      deposit: item.deposit,
      activeRentalId: item.activeRentalId,
      title: item.title,
    };
  }

  async function readRental(id) {
    const rental = await contract.getRental(id);
    return {
      id,
      itemId: rental.itemId,
      renter: rental.renter,
      state: Number(rental.state),
      rentalDays: Number(rental.rentalDays),
      deadline: rental.deadline,
      rent: rental.rent,
      deposit: rental.deposit,
      lateFee: rental.lateFee,
      claimAmount: rental.claimAmount,
    };
  }

  async function read(account) {
    let code;
    try {
      code = await provider.getCode(address);
    } catch {
      throw userError("Nepavyksta pasiekti tinklo. Terminale paleisk „npm run node“.");
    }
    if (code === "0x") {
      throw userError("Šiame tinkle sutarties nėra. Terminale paleisk „npm run deploy:local“ ir atnaujink puslapį.");
    }
    const [itemCount, rentalCount, block, pending, balance] = await Promise.all([
      contract.itemCount(),
      contract.rentalCount(),
      provider.send("eth_getBlockByNumber", ["pending", false]),
      account ? contract.pendingWithdrawals(account) : 0n,
      account ? provider.getBalance(account) : 0n,
    ]);
    const [items, rentals] = await Promise.all([
      Promise.all(range(itemCount).map(readItem)),
      Promise.all(range(rentalCount).map(readRental)),
    ]);
    return { items, rentals, pending, balance, now: BigInt(block.timestamp) };
  }

  async function timeOf(blockNumber) {
    if (!blockTimes.has(blockNumber)) {
      blockTimes.set(blockNumber, (await provider.getBlock(blockNumber)).timestamp);
    }
    return blockTimes.get(blockNumber);
  }

  async function history(rentalId) {
    const signatures = HISTORY_EVENTS.map((name) => contract.interface.getEvent(name).topicHash);
    const logs = await provider.getLogs({
      address,
      fromBlock: deployBlock,
      toBlock: "latest",
      topics: [signatures, zeroPadValue(toBeHex(rentalId), 32)],
    });
    return Promise.all(
      logs.map(async (log) => {
        const { name, args } = contract.interface.parseLog(log);
        return { name, args, time: await timeOf(log.blockNumber) };
      }),
    );
  }

  return { provider, contract, read, history };
}
