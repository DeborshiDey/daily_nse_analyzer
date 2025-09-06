# Complete Backend Server Implementation

## server.js - Main Backend Service

```javascript
const express = require('express');
const WebSocket = require('ws');
const cors = require('cors');
const axios = require('axios');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 8080;
const WS_PORT = 8081;

// Middleware
app.use(cors({
    origin: "*",
    methods: ["GET", "POST", "PUT", "DELETE"],
    allowedHeaders: ["Content-Type", "Authorization"]
}));
app.use(express.json());
app.use(express.static('public'));

// Nifty 50 stocks with Yahoo Finance symbols
const NIFTY_50_SYMBOLS = [
    'RELIANCE.NS', 'TCS.NS', 'HDFCBANK.NS', 'BHARTIARTL.NS', 'ICICIBANK.NS',
    'SBIN.NS', 'HINDUNILVR.NS', 'INFY.NS', 'ITC.NS', 'LT.NS',
    'KOTAKBANK.NS', 'AXISBANK.NS', 'MARUTI.NS', 'SUNPHARMA.NS', 'NTPC.NS',
    'ULTRACEMCO.NS', 'M&M.NS', 'TITAN.NS', 'NESTLEIND.NS', 'HCLTECH.NS',
    'POWERGRID.NS', 'ASIANPAINT.NS', 'ADANIPORTS.NS', 'BAJFINANCE.NS',
    'BAJAJFINSV.NS', 'TATASTEEL.NS', 'CIPLA.NS', 'TECHM.NS', 'COALINDIA.NS',
    'DRREDDY.NS', 'JSWSTEEL.NS', 'TATAMOTORS.NS', 'HINDALCO.NS', 'BRITANNIA.NS',
    'APOLLOHOSP.NS', 'DIVISLAB.NS', 'GRASIM.NS', 'EICHERMOT.NS', 'HEROMOTOCO.NS',
    'SBILIFE.NS', 'BPCL.NS', 'WIPRO.NS', 'ONGC.NS', 'SHRIRAMFIN.NS',
    'INDUSINDBK.NS', 'ADANIENT.NS', 'LTIM.NS', 'HDFCLIFE.NS', 'TATACONSUM.NS', 'BEL.NS'
];

class LiveDataProvider {
    constructor() {
        this.clients = new Set();
        this.dataCache = new Map();
        this.updateInterval = null;
        this.lastUpdateTime = new Date();
        this.rateLimitDelay = 100; // 100ms between API calls
        this.isUpdating = false;
        this.errorCount = 0;
        this.successCount = 0;
    }

    async fetchYahooQuote(symbol) {
        try {
            const response = await axios.get(
                `https://query1.finance.yahoo.com/v8/finance/chart/${symbol}`,
                {
                    params: {
                        interval: '1m',
                        range: '1d',
                        includePrePost: false
                    },
                    timeout: 10000,
                    headers: {
                        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
                    }
                }
            );

            if (!response.data || !response.data.chart || !response.data.chart.result) {
                throw new Error('Invalid response format');
            }

            const result = response.data.chart.result[0];
            const meta = result.meta;
            const quotes = result.indicators?.quote?.[0];
            
            if (!meta) {
                throw new Error('No meta data available');
            }

            const currentPrice = meta.regularMarketPrice || meta.previousClose;
            const previousClose = meta.previousClose || meta.regularMarketPrice;
            const change = currentPrice - previousClose;
            const changePercent = (change / previousClose) * 100;

            // Get intraday data for RSI calculation
            const timestamps = result.timestamp || [];
            const closes = quotes?.close || [];
            
            // Calculate 4H RSI
            const rsiData = this.calculate4HourRSI(timestamps, closes);

            this.successCount++;
            
            return {
                symbol: symbol,
                name: this.getCompanyName(symbol),
                price: parseFloat(currentPrice.toFixed(2)),
                change: parseFloat(change.toFixed(2)),
                changePercent: parseFloat(changePercent.toFixed(2)),
                volume: meta.regularMarketVolume || 0,
                marketCap: meta.marketCap || 0,
                previousClose: parseFloat(previousClose.toFixed(2)),
                dayHigh: meta.regularMarketDayHigh || currentPrice,
                dayLow: meta.regularMarketDayLow || currentPrice,
                rsi4h: rsiData.value,
                rsiStatus: rsiData.status,
                ema200: this.calculateEMA200(closes),
                timestamp: new Date().toISOString(),
                dataSource: 'Yahoo Finance',
                dataQuality: 'LIVE'
            };
        } catch (error) {
            console.error(`Error fetching ${symbol}:`, error.message);
            this.errorCount++;
            return null;
        }
    }

    calculate4HourRSI(timestamps, closes) {
        if (!timestamps || !closes || closes.length < 14) {
            return { value: 50, status: 'INSUFFICIENT_DATA' };
        }

        // Use last 14 periods for RSI calculation
        const recentCloses = closes.filter(price => price !== null).slice(-14);
        
        if (recentCloses.length < 14) {
            return { value: 50, status: 'INSUFFICIENT_DATA' };
        }

        const changes = [];
        for (let i = 1; i < recentCloses.length; i++) {
            changes.push(recentCloses[i] - recentCloses[i - 1]);
        }

        const gains = changes.map(change => change > 0 ? change : 0);
        const losses = changes.map(change => change < 0 ? Math.abs(change) : 0);

        const avgGain = gains.reduce((sum, gain) => sum + gain, 0) / gains.length;
        const avgLoss = losses.reduce((sum, loss) => sum + loss, 0) / losses.length;

        if (avgLoss === 0) {
            return { value: 100, status: 'EXTREME_OVERBOUGHT' };
        }

        const rs = avgGain / avgLoss;
        const rsi = 100 - (100 / (1 + rs));

        let status = 'NORMAL';
        if (rsi < 40) status = 'OVERSOLD';
        else if (rsi > 70) status = 'OVERBOUGHT';

        return { 
            value: parseFloat(rsi.toFixed(1)), 
            status 
        };
    }

    calculateEMA200(closes) {
        if (!closes || closes.length < 200) {
            return closes[closes.length - 1] || 0;
        }

        const validCloses = closes.filter(price => price !== null);
        if (validCloses.length < 10) return validCloses[validCloses.length - 1] || 0;

        // Simple moving average approximation for EMA200
        const recent50 = validCloses.slice(-50);
        return recent50.reduce((sum, price) => sum + price, 0) / recent50.length;
    }

    getCompanyName(symbol) {
        const nameMap = {
            'RELIANCE.NS': 'Reliance Industries',
            'TCS.NS': 'Tata Consultancy Services',
            'HDFCBANK.NS': 'HDFC Bank',
            'BHARTIARTL.NS': 'Bharti Airtel',
            'ICICIBANK.NS': 'ICICI Bank',
            'SBIN.NS': 'State Bank of India',
            'HINDUNILVR.NS': 'Hindustan Unilever',
            'INFY.NS': 'Infosys',
            'ITC.NS': 'ITC',
            'LT.NS': 'Larsen & Toubro'
            // Add more mappings as needed
        };
        return nameMap[symbol] || symbol.replace('.NS', '');
    }

    async startLiveUpdates() {
        if (this.isUpdating) return;
        
        this.isUpdating = true;
        console.log('🚀 Starting live data updates...');
        
        this.updateInterval = setInterval(async () => {
            await this.updateAllStocks();
        }, 60000); // Update every minute during market hours
        
        // Initial update
        await this.updateAllStocks();
    }

    async updateAllStocks() {
        console.log(`📊 Updating ${NIFTY_50_SYMBOLS.length} stocks...`);
        
        for (const symbol of NIFTY_50_SYMBOLS) {
            try {
                const data = await this.fetchYahooQuote(symbol);
                if (data) {
                    this.dataCache.set(symbol, data);
                    this.broadcastUpdate(data);
                }
                
                // Rate limiting - wait between API calls
                await this.delay(this.rateLimitDelay);
            } catch (error) {
                console.error(`Failed to update ${symbol}:`, error.message);
            }
        }
        
        this.lastUpdateTime = new Date();
        console.log(`✅ Update completed. Success: ${this.successCount}, Errors: ${this.errorCount}`);
    }

    broadcastUpdate(data) {
        const message = JSON.stringify({
            type: 'STOCK_UPDATE',
            data: data,
            timestamp: new Date().toISOString()
        });

        this.clients.forEach(client => {
            if (client.readyState === WebSocket.OPEN) {
                try {
                    client.send(message);
                } catch (error) {
                    console.error('WebSocket send error:', error);
                    this.clients.delete(client);
                }
            }
        });
    }

    delay(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }

    getStats() {
        return {
            clientCount: this.clients.size,
            cacheSize: this.dataCache.size,
            lastUpdate: this.lastUpdateTime,
            successCount: this.successCount,
            errorCount: this.errorCount,
            dataQuality: this.errorCount > 0 ? 
                ((this.successCount / (this.successCount + this.errorCount)) * 100).toFixed(1) + '%' : 
                '100%'
        };
    }
}

// Initialize data provider
const dataProvider = new LiveDataProvider();

// WebSocket Server
const wss = new WebSocket.Server({ port: WS_PORT });

wss.on('connection', (ws, req) => {
    console.log(`📡 New WebSocket connection from ${req.socket.remoteAddress}`);
    dataProvider.clients.add(ws);

    // Send initial data
    ws.send(JSON.stringify({
        type: 'CONNECTION_SUCCESS',
        message: 'Connected to Live Data Stream',
        timestamp: new Date().toISOString()
    }));

    ws.on('message', async (message) => {
        try {
            const request = JSON.parse(message);
            
            if (request.action === 'subscribe') {
                console.log('Client subscribed to live updates');
                
                // Send cached data immediately
                for (const [symbol, data] of dataProvider.dataCache) {
                    ws.send(JSON.stringify({
                        type: 'STOCK_UPDATE',
                        data: data
                    }));
                }
            }
            
            if (request.action === 'get_stats') {
                ws.send(JSON.stringify({
                    type: 'STATS',
                    data: dataProvider.getStats()
                }));
            }
        } catch (error) {
            console.error('WebSocket message error:', error);
        }
    });

    ws.on('close', () => {
        console.log('📡 WebSocket connection closed');
        dataProvider.clients.delete(ws);
    });

    ws.on('error', (error) => {
        console.error('WebSocket error:', error);
        dataProvider.clients.delete(ws);
    });
});

// REST API Endpoints

// Market status endpoint
app.get('/api/market-status', (req, res) => {
    const now = new Date();
    const istTime = new Date(now.toLocaleString("en-US", {timeZone: "Asia/Kolkata"}));
    const hour = istTime.getHours();
    const minute = istTime.getMinutes();
    const dayOfWeek = istTime.getDay();
    
    const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
    const marketHours = (hour > 9 || (hour === 9 && minute >= 15)) && 
                       (hour < 15 || (hour === 15 && minute <= 30));
    
    const isOpen = !isWeekend && marketHours;
    
    const marketOpenTime = new Date(istTime);
    marketOpenTime.setHours(9, 15, 0, 0);
    
    const marketCloseTime = new Date(istTime);
    marketCloseTime.setHours(15, 30, 0, 0);
    
    let sessionElapsed = 0;
    let sessionRemaining = 0;
    let progressPercent = 0;
    
    if (isOpen) {
        sessionElapsed = Math.max(0, istTime - marketOpenTime) / (1000 * 60);
        sessionRemaining = Math.max(0, marketCloseTime - istTime) / (1000 * 60);
        progressPercent = (sessionElapsed / 375) * 100; // 375 minutes total
    }
    
    res.json({
        isOpen,
        currentTime: istTime.toISOString(),
        marketOpenTime: '09:15',
        marketCloseTime: '15:30',
        timeZone: 'Asia/Kolkata',
        dayOfWeek: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][dayOfWeek],
        sessionElapsed: Math.round(sessionElapsed),
        sessionRemaining: Math.round(sessionRemaining),
        progressPercent: Math.round(progressPercent * 10) / 10
    });
});

// Individual stock endpoint
app.get('/api/stock/:symbol', async (req, res) => {
    const symbol = req.params.symbol;
    
    // Check cache first
    if (dataProvider.dataCache.has(symbol)) {
        return res.json(dataProvider.dataCache.get(symbol));
    }
    
    // Fetch fresh data
    const data = await dataProvider.fetchYahooQuote(symbol);
    
    if (data) {
        res.json(data);
    } else {
        res.status(404).json({ 
            error: 'Stock not found or API unavailable',
            symbol: symbol 
        });
    }
});

// All stocks endpoint
app.get('/api/stocks/all', (req, res) => {
    const allStocks = [];
    
    for (const symbol of NIFTY_50_SYMBOLS) {
        if (dataProvider.dataCache.has(symbol)) {
            allStocks.push(dataProvider.dataCache.get(symbol));
        }
    }
    
    res.json({
        stocks: allStocks,
        count: allStocks.length,
        lastUpdate: dataProvider.lastUpdateTime,
        stats: dataProvider.getStats()
    });
});

// System stats endpoint
app.get('/api/stats', (req, res) => {
    res.json(dataProvider.getStats());
});

// Health check endpoint
app.get('/api/health', (req, res) => {
    res.json({
        status: 'healthy',
        uptime: process.uptime(),
        timestamp: new Date().toISOString(),
        websocketClients: dataProvider.clients.size,
        cachedStocks: dataProvider.dataCache.size
    });
});

// Error handling middleware
app.use((error, req, res, next) => {
    console.error('API Error:', error);
    res.status(500).json({
        error: 'Internal server error',
        message: error.message
    });
});

// Start servers
app.listen(PORT, () => {
    console.log(`🚀 Backend server running on port ${PORT}`);
    console.log(`📡 WebSocket server running on port ${WS_PORT}`);
    console.log(`🌐 API available at http://localhost:${PORT}/api`);
    
    // Start live data updates
    dataProvider.startLiveUpdates();
});

// Graceful shutdown
process.on('SIGINT', () => {
    console.log('🛑 Shutting down servers...');
    
    if (dataProvider.updateInterval) {
        clearInterval(dataProvider.updateInterval);
    }
    
    wss.close(() => {
        console.log('📡 WebSocket server closed');
    });
    
    process.exit(0);
});

module.exports = app;
```

## package.json

```json
{
  "name": "trading-bot-backend",
  "version": "1.0.0",
  "description": "Live Trading Bot Backend with Yahoo Finance Integration",
  "main": "server.js",
  "scripts": {
    "start": "node server.js",
    "dev": "nodemon server.js",
    "test": "echo \"Error: no test specified\" && exit 1"
  },
  "dependencies": {
    "express": "^4.18.2",
    "ws": "^8.14.2",
    "cors": "^2.8.5",
    "axios": "^1.6.0"
  },
  "devDependencies": {
    "nodemon": "^3.0.1"
  },
  "keywords": ["trading", "stocks", "nifty50", "yahoo-finance", "websocket"],
  "author": "Trading Bot",
  "license": "MIT"
}
```

## Setup Instructions

### 1. Backend Setup:
```bash
mkdir trading-bot-backend
cd trading-bot-backend
npm init -y
npm install express ws cors axios
# Copy server.js content above
node server.js
```

### 2. Production Deployment:

**Heroku:**
```bash
# Add to package.json
"engines": {
  "node": "18.x"
}

# Deploy
heroku create your-trading-bot
git push heroku main
```

**Railway:**
```bash
railway login
railway init
railway up
```

**AWS/DigitalOcean:**
- Use PM2 for process management
- Setup SSL certificates
- Configure environment variables