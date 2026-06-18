const express = require('express');

const app = express();
const PORT = 8080;

let requestCount = 0;

app.use((req, res, next) => {
  requestCount++;
  console.log(`[Backend] #${requestCount} ${req.method} ${req.url}`);
  res.setHeader('X-Backend-Request', requestCount);
  next();
});

app.get('/api/users/list', (req, res) => {
  setTimeout(() => {
    res.json({
      success: true,
      data: [
        { id: 1, name: 'Alice', email: 'alice@example.com' },
        { id: 2, name: 'Bob', email: 'bob@example.com' },
        { id: 3, name: 'Charlie', email: 'charlie@example.com' }
      ],
      timestamp: new Date().toISOString(),
      requestId: requestCount
    });
  }, 200);
});

app.get('/api/users/:id', (req, res) => {
  setTimeout(() => {
    const { id } = req.params;
    res.json({
      success: true,
      data: {
        id: parseInt(id),
        name: `User ${id}`,
        email: `user${id}@example.com`,
        createdAt: '2024-01-01'
      },
      timestamp: new Date().toISOString(),
      requestId: requestCount
    });
  }, 100);
});

app.get('/api/products/hot', (req, res) => {
  setTimeout(() => {
    res.json({
      success: true,
      data: [
        { id: 101, name: 'iPhone 15', price: 7999, stock: 100 },
        { id: 102, name: 'MacBook Pro', price: 14999, stock: 50 },
        { id: 103, name: 'AirPods Pro', price: 1899, stock: 200 }
      ],
      timestamp: new Date().toISOString(),
      requestId: requestCount
    });
  }, 300);
});

app.get('/api/products/:id', (req, res) => {
  setTimeout(() => {
    const { id } = req.params;
    res.json({
      success: true,
      data: {
        id: parseInt(id),
        name: `Product ${id}`,
        price: Math.floor(Math.random() * 1000) + 100,
        stock: Math.floor(Math.random() * 500)
      },
      timestamp: new Date().toISOString(),
      requestId: requestCount
    });
  }, 150);
});

app.get('/static/css/style.css', (req, res) => {
  res.setHeader('Content-Type', 'text/css');
  res.send(`
    body { font-family: Arial, sans-serif; margin: 0; padding: 20px; }
    .container { max-width: 1200px; margin: 0 auto; }
    h1 { color: #333; }
    .card { border: 1px solid #ddd; padding: 15px; margin: 10px 0; border-radius: 4px; }
  `);
});

app.get('/static/js/app.js', (req, res) => {
  res.setHeader('Content-Type', 'application/javascript');
  res.send(`
    console.log('App loaded at ${new Date().toISOString()}');
    function init() { console.log('Initializing app...'); }
    init();
  `);
});

app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    uptime: process.uptime(),
    requestCount,
    timestamp: new Date().toISOString()
  });
});

app.listen(PORT, () => {
  console.log(`[Mock Backend] Server started on http://localhost:${PORT}`);
  console.log(`[Mock Backend] Endpoints:`);
  console.log('  GET /api/users/list');
  console.log('  GET /api/users/:id');
  console.log('  GET /api/products/hot');
  console.log('  GET /api/products/:id');
  console.log('  GET /static/*');
  console.log('  GET /health');
});
