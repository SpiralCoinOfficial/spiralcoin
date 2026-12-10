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
