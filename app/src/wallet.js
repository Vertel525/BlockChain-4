import { BrowserProvider } from "ethers";
import { userError } from "./errors.js";

let detected = window.ethereum ?? null;

window.addEventListener("eip6963:announceProvider", ({ detail }) => {
  if (detail.info.rdns === "io.metamask") detected = detail.provider;
});
window.dispatchEvent(new Event("eip6963:requestProvider"));

export function createWallet({ chainId, rpcUrl, chainName }, onChange) {
  const injected = detected;
  const expected = `0x${chainId.toString(16)}`;
  const wallet = { installed: Boolean(injected), account: null, chainId: null };

  const setAccount = (accounts) => {
    wallet.account = accounts[0] ?? null;
    onChange();
  };
  const setChain = (value) => {
    wallet.chainId = Number(value);
    onChange();
  };

  wallet.isRightNetwork = () => wallet.chainId === chainId;

  wallet.start = async () => {
    if (!injected) return;
    injected.on("accountsChanged", setAccount);
    injected.on("chainChanged", setChain);
    wallet.chainId = Number(await injected.request({ method: "eth_chainId" }));
    wallet.account = (await injected.request({ method: "eth_accounts" }))[0] ?? null;
  };

  wallet.connect = async () => {
    if (!injected) throw userError("Šioje naršyklėje MetaMask nerasta. Įdiek plėtinį ir atnaujink puslapį.");
    setAccount(await injected.request({ method: "eth_requestAccounts" }));
    setChain(await injected.request({ method: "eth_chainId" }));
  };

  wallet.chooseAccounts = async () => {
    await injected.request({ method: "wallet_requestPermissions", params: [{ eth_accounts: {} }] });
    setAccount(await injected.request({ method: "eth_accounts" }));
  };

  wallet.switchNetwork = async () => {
    try {
      await injected.request({ method: "wallet_switchEthereumChain", params: [{ chainId: expected }] });
    } catch (error) {
      const code = error.data?.originalError?.code ?? error.code;
      if (code !== 4902) throw error;
      await injected.request({
        method: "wallet_addEthereumChain",
        params: [{
          chainId: expected,
          chainName,
          rpcUrls: [rpcUrl],
          nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
        }],
      });
    }
    setChain(await injected.request({ method: "eth_chainId" }));
  };

  wallet.signer = async () => {
    const provider = new BrowserProvider(injected, "any");
    provider.pollingInterval = 1000;
    return provider.getSigner(wallet.account);
  };

  return wallet;
}
