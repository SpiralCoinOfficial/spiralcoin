import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const TOKEN_ADDRESS = process.env.TOKEN_ADDRESS || '0x8e45cc9F480257a1477976848d41A6A9Fb2cf27C';
const ARBITRUM_RPC = process.env.ARBITRUM_RPC || 'https://arb1.arbitrum.io/rpc';

async function ethCall(data) {
    const r = await fetch(ARBITRUM_RPC, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call', params: [{ to: TOKEN_ADDRESS, data }, 'latest'] }),
        signal: AbortSignal.timeout(10000)
    });
    const j = await r.json();
    if (j.error || !j.result) throw new Error(j.error?.message || 'empty RPC result');
    return j.result;
}

function formatUnits(raw, decimals) {
    const s = raw.toString().padStart(decimals + 1, '0');
    const whole = s.slice(0, s.length - decimals);
    const frac = s.slice(s.length - decimals).replace(/0+$/, '');
    return frac ? `${whole}.${frac}` : whole;
}

app.get('/api/token', async (req, res) => {
    try {
        const decimals = Number(BigInt(await ethCall('0x313ce567')));
        const supply = BigInt(await ethCall('0x18160ddd'));
        res.json({ address: TOKEN_ADDRESS, symbol: 'SPLC', network: 'Arbitrum One', decimals, totalSupply: formatUnits(supply, decimals) });
    } catch (err) {
        res.status(502).json({ error: 'Could not read token from Arbitrum.' });
    }
});

async function rpc(method, params) {
    const r = await fetch(ARBITRUM_RPC, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        signal: AbortSignal.timeout(10000)
    });
    const j = await r.json();
    if (j.error || !j.result) throw new Error(j.error?.message || 'empty RPC result');
    return j.result;
}
const toAddress = word => '0x' + word.slice(-40);
const IMPL_SLOT = '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc';

app.get('/api/token-info', async (req, res) => {
    try {
        const [impl, owner] = await Promise.all([
            rpc('eth_getStorageAt', [TOKEN_ADDRESS, IMPL_SLOT, 'latest']),
            ethCall('0x8da5cb5b').catch(() => null)
        ]);
        const implementation = /[1-9a-f]/i.test(impl.slice(2)) ? toAddress(impl) : null;
        res.json({ token: TOKEN_ADDRESS, implementation, owner: owner ? toAddress(owner) : null, explorer: 'https://arbiscan.io/address/' });
    } catch (err) {
        res.status(502).json({ error: 'Could not read token info from Arbitrum.' });
    }
});

app.get('/api/balance/:address', async (req, res) => {
    const addr = req.params.address;
    if (!/^0x[0-9a-fA-F]{40}$/.test(addr)) return res.status(400).json({ error: 'Invalid address.' });
    try {
        const decimals = Number(BigInt(await ethCall('0x313ce567')));
        const bal = BigInt(await ethCall('0x70a08231' + addr.slice(2).toLowerCase().padStart(64, '0')));
        res.json({ address: addr, balance: formatUnits(bal, decimals) });
    } catch (err) {
        res.status(502).json({ error: 'Could not read balance from Arbitrum.' });
    }
});

let walletBalance = 1000;
let splcData = { price: 1.25, marketCap: 1250000 };

app.get('/api/wallet', (req, res) => {
    res.json({ balance: walletBalance });
});

app.get('/api/market', (req, res) => {
    res.json({
        SPLC: { price: splcData.price, marketCap: splcData.marketCap },
        BTC: { price: 65000, marketCap: 1280000000 },
        ETH: { price: 3500, marketCap: 420000000 }
    });
});

function parseAmount(value) {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 && n <= 1e9 ? n : null;
}

app.post('/api/buy', (req, res) => {
    const parsedAmount = parseAmount(req.body?.amount);
    if (parsedAmount === null) {
        return res.status(400).json({ success: false, message: 'Enter a positive amount.' });
    }
    walletBalance += parsedAmount;
    res.json({ success: true, message: `Successfully bought ${parsedAmount} SPLC!` });
});

app.post('/api/sell', (req, res) => {
    const parsedAmount = parseAmount(req.body?.amount);
    if (parsedAmount === null) {
        return res.status(400).json({ success: false, message: 'Enter a positive amount.' });
    }
    if (walletBalance >= parsedAmount) {
        walletBalance -= parsedAmount;
        res.json({ success: true, message: `Successfully sold ${parsedAmount} SPLC!` });
    } else {
        res.status(400).json({ success: false, message: 'Insufficient SPLC balance!' });
    }
});

app.post('/api/mine', (req, res) => {
    walletBalance += 10;
    res.json({ success: true, message: 'Mined 10 SPLC successfully!' });
});

app.listen(PORT, '0.0.0.0', () => {
    console.log(`SpiralCoin server running at http://localhost:${PORT}`);
});
