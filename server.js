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

const ARBITRUM_CHAIN_ID = '0xa4b1';
const REQUEST_DEADLINE_MS = 8000;
const CACHE_TTL_MS = 30000;
const RATE_LIMIT = 60; // requests per minute per IP on chain endpoints

class RpcError extends Error {}

async function rpc(method, params, signal) {
    const r = await fetch(ARBITRUM_RPC, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        signal
    });
    const j = await r.json();
    if (j.error) throw new RpcError(j.error.message || 'RPC error');
    if (j.result === undefined) throw new Error('empty RPC result');
    return j.result;
}

// One block and one deadline per request, so every value in a response comes from the same chain state.
async function chainContext() {
    const signal = AbortSignal.timeout(REQUEST_DEADLINE_MS);
    const [chainId, block] = await Promise.all([
        rpc('eth_chainId', [], signal),
        rpc('eth_blockNumber', [], signal)
    ]);
    if (chainId !== ARBITRUM_CHAIN_ID) throw new Error(`ARBITRUM_RPC is not Arbitrum One (chainId ${chainId})`);
    return { signal, block };
}

const call = (ctx, data) => rpc('eth_call', [{ to: TOKEN_ADDRESS, data }, ctx.block], ctx.signal);

function formatUnits(raw, decimals) {
    const s = raw.toString().padStart(decimals + 1, '0');
    const whole = s.slice(0, s.length - decimals);
    const frac = s.slice(s.length - decimals).replace(/0+$/, '');
    return frac ? `${whole}.${frac}` : whole;
}

const toAddress = word => '0x' + word.slice(-40);
const IMPL_SLOT = '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc';

// Small in-memory cache and per-IP rate limit so public lookups cannot exhaust the RPC quota.
const cache = new Map();
async function cached(key, loader) {
    const hit = cache.get(key);
    if (hit && hit.expires > Date.now()) return hit.value;
    const value = await loader();
    cache.set(key, { value, expires: Date.now() + CACHE_TTL_MS });
    if (cache.size > 1000) {
        const now = Date.now();
        for (const [k, v] of cache) if (v.expires <= now) cache.delete(k);
        if (cache.size > 1000) cache.clear();
    }
    return value;
}

const hits = new Map();
function chainRateLimit(req, res, next) {
    const now = Date.now();
    const ip = req.ip;
    const rec = hits.get(ip);
    if (!rec || rec.reset <= now) hits.set(ip, { count: 1, reset: now + 60000 });
    else if (++rec.count > RATE_LIMIT) return res.status(429).json({ error: 'Too many requests, try again shortly.' });
    if (hits.size > 10000) for (const [k, v] of hits) if (v.reset <= now) hits.delete(k);
    next();
}
app.set('trust proxy', 1);
app.use(['/api/token', '/api/token-info', '/api/balance'], chainRateLimit);

app.get('/api/token', async (req, res) => {
    try {
        const data = await cached('token', async () => {
            const ctx = await chainContext();
            const [d, t] = await Promise.all([call(ctx, '0x313ce567'), call(ctx, '0x18160ddd')]);
            const decimals = Number(BigInt(d));
            return { address: TOKEN_ADDRESS, symbol: 'SPLC', network: 'Arbitrum One', decimals, totalSupply: formatUnits(BigInt(t), decimals), block: parseInt(ctx.block, 16) };
        });
        res.json(data);
    } catch (err) {
        console.error('token lookup failed:', err.message);
        res.status(502).json({ error: 'Could not read token from Arbitrum.' });
    }
});

app.get('/api/token-info', async (req, res) => {
    try {
        const data = await cached('token-info', async () => {
            const ctx = await chainContext();
            const impl = await rpc('eth_getStorageAt', [TOKEN_ADDRESS, IMPL_SLOT, ctx.block], ctx.signal);
            let owner = null;
            let ownerStatus = 'ok';
            try {
                owner = toAddress(await call(ctx, '0x8da5cb5b'));
            } catch (err) {
                // A revert means the contract has no owner() function; anything else is a real failure.
                if (err instanceof RpcError) ownerStatus = 'none';
                else throw err;
            }
            const implementation = /[1-9a-f]/i.test(impl.slice(2)) ? toAddress(impl) : null;
            return { token: TOKEN_ADDRESS, implementation, owner, ownerStatus, explorer: 'https://arbiscan.io/address/', block: parseInt(ctx.block, 16) };
        });
        res.json(data);
    } catch (err) {
        console.error('token-info lookup failed:', err.message);
        res.status(502).json({ error: 'Could not read token info from Arbitrum.' });
    }
});

app.get('/api/balance/:address', async (req, res) => {
    const addr = req.params.address;
    if (!/^0x[0-9a-fA-F]{40}$/.test(addr)) return res.status(400).json({ error: 'Invalid address.' });
    try {
        const data = await cached('bal:' + addr.toLowerCase(), async () => {
            const ctx = await chainContext();
            const [d, b] = await Promise.all([
                call(ctx, '0x313ce567'),
                call(ctx, '0x70a08231' + addr.slice(2).toLowerCase().padStart(64, '0'))
            ]);
            return { address: addr, balance: formatUnits(BigInt(b), Number(BigInt(d))), block: parseInt(ctx.block, 16) };
        });
        res.json(data);
    } catch (err) {
        console.error('balance lookup failed:', err.message);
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
    // Only JSON numbers or plain decimal strings; Number() alone would accept true, [1], etc.
    if (typeof value === 'string' && !/^\s*\d+(\.\d+)?\s*$/.test(value)) return null;
    if (typeof value !== 'number' && typeof value !== 'string') return null;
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
