// =====================================================================
// server.js — runs the ASPECT store        npm start → http://localhost:3000
//
// Works like the reference repo's dev-server.js:
//   • every API address is mapped to ONE handler file in /api
//   • the website files (HTML in this folder + /assets /css /js) are served
// Only those website files are served — never .env, /lib, /db or /api code.
// =====================================================================
import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import login from './api/login.js';
import logout from './api/logout.js';
import session from './api/session.js';
import settings from './api/settings.js';
import products from './api/products.js';
import orders from './api/orders.js';
import adminSummary from './api/admin/summary.js';
import adminProducts from './api/admin/products.js';
import adminVariants from './api/admin/variants.js';
import adminOrders from './api/admin/orders.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3000;
const app = express();

app.use(express.json());   // puts JSON request bodies in req.body

// ---------- API: address → handler file ----------
const apiRoutes = {
    '/api/login': login,
    '/api/logout': logout,
    '/api/session': session,
    '/api/settings': settings,
    '/api/products': products,
    '/api/orders': orders,
    '/api/admin/summary': adminSummary,
    '/api/admin/products': adminProducts,
    '/api/admin/variants': adminVariants,
    '/api/admin/orders': adminOrders
};
for (const [route, handler] of Object.entries(apiRoutes)) {
    app.all(route, handler);   // each handler checks req.method itself
}
app.use('/api', (req, res) => res.status(404).json({ error: 'API route not found.' }));

// ---------- Website files ----------
app.use('/assets', express.static(path.join(ROOT, 'assets')));
app.use('/css', express.static(path.join(ROOT, 'css')));
app.use('/js', express.static(path.join(ROOT, 'js')));

// "/" → index.html, "/about.html" → about.html (only plain .html names in this folder)
app.get(['/', '/:page'], (req, res, next) => {
    const page = req.params.page || 'index.html';
    if (!/^[a-z-]+\.html$/.test(page)) return next();
    const file = path.join(ROOT, page);
    if (!fs.existsSync(file)) return next();
    res.sendFile(file);
});

app.use((req, res) => res.status(404).send('Page not found.'));

// Bad JSON in a request body
app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') {
        return res.status(400).json({ error: 'Request body must be valid JSON.' });
    }
    console.error(err);
    res.status(500).json({ error: 'Server error.' });
});

app.listen(PORT, () => {
    console.log(`ASPECT store running at http://localhost:${PORT}`);
});
