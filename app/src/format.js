import { formatEther, getAddress, parseEther } from "ethers";

export const eth = (wei) => `${formatEther(wei).replace(/\.0$/, "").replace(".", ",")} ETH`;

export function shortAddress(value) {
  const address = getAddress(value);
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

export const sameAddress = (a, b) => Boolean(a && b) && a.toLowerCase() === b.toLowerCase();

export const dateTime = (seconds) =>
  new Date(Number(seconds) * 1000).toLocaleString("lt-LT", { dateStyle: "short", timeStyle: "short" });

export function plural(count, one, few, many) {
  const n = Number(count);
  if (n % 10 === 1 && n % 100 !== 11) return `${n} ${one}`;
  if (n % 10 >= 2 && (n % 100 < 11 || n % 100 > 19)) return `${n} ${few}`;
  return `${n} ${many}`;
}

export const days = (count) => plural(count, "diena", "dienos", "dienų");

export function timeLeft(deadline, now) {
  const minutes = Number(deadline - now) / 60;
  if (minutes < 0) return "terminas pasibaigė";
  if (minutes < 60) return `liko ${Math.ceil(minutes)} min.`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `liko ${hours} val.`;
  return `liko ${Math.floor(hours / 24)} d. ${hours % 24} val.`;
}

export function parseEthInput(text) {
  const normalized = text.trim().replace(",", ".");
  if (!/^\d+(\.\d{1,18})?$/.test(normalized)) {
    throw new Error("Sumą įrašyk skaičiumi, pavyzdžiui, 0,05.");
  }
  return parseEther(normalized);
}
