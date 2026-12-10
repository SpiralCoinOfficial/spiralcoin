const API_BASE = "/api";

// --- Fetch Wallet Balance ---
async function fetchWallet() {
    const res = await fetch(`${API_BASE}/wallet`);
    const data = await res.json();
    document.getElementById("walletBalance").innerText = data.balance;
}

// --- Fetch Live Market Data ---
async function fetchMarket() {
    const res = await fetch(`${API_BASE}/market`);
    const data = await res.json();
    document.getElementById("splcPrice").innerText = data.SPLC.price;
    document.getElementById("splcMarketCap").innerText = data.SPLC.marketCap;
    document.getElementById("btcPrice").innerText = data.BTC.price;
    document.getElementById("btcMarketCap").innerText = data.BTC.marketCap;
    document.getElementById("ethPrice").innerText = data.ETH.price;
    document.getElementById("ethMarketCap").innerText = data.ETH.marketCap;
}

// --- Buy/Sell/Mine ---
async function buySPLC() {
    const amount = document.getElementById("buyAmount").value;
    const res = await fetch(`${API_BASE}/buy`, { method:"POST", headers:{'Content-Type':'application/json'}, body:JSON.stringify({amount}) });
    const result = await res.json();
    alert(result.message);
    fetchWallet();
}
async function sellSPLC() {
    const amount = document.getElementById("sellAmount").value;
    const res = await fetch(`${API_BASE}/sell`, { method:"POST", headers:{'Content-Type':'application/json'}, body:JSON.stringify({amount}) });
    const result = await res.json();
    alert(result.message);
    fetchWallet();
}
async function mineSPLC() {
    const res = await fetch(`${API_BASE}/mine`, { method:"POST" });
    const result = await res.json();
    alert(result.message);
    fetchWallet();
}

// --- Event Listeners ---
document.getElementById("buyButton").addEventListener("click", buySPLC);
document.getElementById("sellButton").addEventListener("click", sellSPLC);
document.getElementById("mineButton").addEventListener("click", mineSPLC);

// --- Auto Refresh ---
setInterval(fetchWallet, 5000);
setInterval(fetchMarket, 5000);
fetchWallet();
fetchMarket();

// --- On-chain token data (Arbitrum) ---
// Format the exact decimal string; converting to Number would lose precision on large balances.
const fmt = v => {
    const [whole, frac] = String(v).split('.');
    return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (frac ? '.' + frac : '');
};
async function fetchSupply() {
    try {
        const res = await fetch(`${API_BASE}/token`);
        const data = await res.json();
        document.getElementById("totalSupply").innerText = res.ok ? fmt(data.totalSupply) : "unavailable";
    } catch { document.getElementById("totalSupply").innerText = "unavailable"; }
}
let lookupSeq = 0;
async function lookupBalance() {
    const seq = ++lookupSeq;
    const addr = document.getElementById("lookupAddress").value.trim();
    const out = document.getElementById("onchainBalance");
    out.innerText = "...";
    try {
        const res = await fetch(`${API_BASE}/balance/${encodeURIComponent(addr)}`);
        const data = await res.json();
        if (seq !== lookupSeq) return; // a newer lookup superseded this one
        out.innerText = res.ok ? fmt(data.balance) : data.error;
    } catch { if (seq === lookupSeq) out.innerText = "unavailable"; }
}
document.getElementById("lookupButton").addEventListener("click", lookupBalance);
fetchSupply();

async function fetchTokenInfo() {
    try {
        const res = await fetch(`${API_BASE}/token-info`);
        const d = await res.json();
        if (!res.ok) return;
        for (const [id, addr] of [["tiToken", d.token], ["tiImpl", d.implementation], ["tiOwner", d.owner]]) {
            const el = document.getElementById(id);
            if (addr) { el.innerText = addr; el.href = d.explorer + addr; }
            else { el.innerText = (id === "tiOwner" && d.ownerStatus === "none") ? "none (no owner function)" : "n/a"; }
        }
    } catch {}
}
fetchTokenInfo();
