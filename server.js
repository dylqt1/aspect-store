// =====================================================================
// server.js — runs the ASPECT store        npm start → http://localhost:3000
//
//   1. Actions: each web address runs ONE function from the /actions folder
//   2. Website files: the .html pages + /images /css /frontend-js
// Only website files are sent to the browser — never .env, /lib, /db or /actions.
// =====================================================================
import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { logIn, logOut, checkSession } from './actions/account.js';
import { viewProducts } from './actions/viewProducts.js';
import { placeOrder } from './actions/placeOrder.js';
import {
    viewSummary, viewAllProducts, addNewProduct, editProduct,
    editStock, removeProduct, viewOrders, changeOrderStatus, removeOrder
} from './actions/admin.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3000;
const app = express();

app.use(express.json());   // puts JSON request bodies in req.body

// ---------- 1. ACTIONS ----------
// Account
app.post('/api/login', logIn);
app.post('/api/logout', logOut);
app.get('/api/session', checkSession);

// Shop (customers)
app.get('/api/viewproducts', viewProducts);
app.post('/api/placeorder', placeOrder);

// Admin page
app.get('/api/admin/summary', viewSummary);
app.get('/api/admin/viewproducts', viewAllProducts);
app.post('/api/admin/addproduct', addNewProduct);
app.post('/api/admin/updateproduct', editProduct);
app.post('/api/admin/updatestock', editStock);
app.post('/api/admin/deleteproduct', removeProduct);
app.get('/api/admin/vieworders', viewOrders);
app.post('/api/admin/updateorder', changeOrderStatus);
app.post('/api/admin/deleteorder', removeOrder);

// Any other /api address
app.use('/api', (req, res) => {
    res.status(404).json({ error: 'Action not found.' });
});

// ---------- 2. WEBSITE FILES ----------
app.use('/images', express.static(path.join(ROOT, 'images')));
app.use('/css', express.static(path.join(ROOT, 'css')));
app.use('/frontend-js', express.static(path.join(ROOT, 'frontend-js')));

// "/" → index.html, "/about.html" → about.html (only plain .html names in this folder)
app.get(['/', '/:page'], (req, res, next) => {
    const page = req.params.page || 'index.html';
    if (!/^[a-z-]+\.html$/.test(page)) {
        return next();
    }
    const file = path.join(ROOT, page);
    if (!fs.existsSync(file)) {
        return next();
    }
    res.sendFile(file);
});

app.use((req, res) => {
    res.status(404).send('Page not found.');
});

// Bad JSON in a request body, or any other error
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
