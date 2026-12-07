// POST /api/orders — the logged-in customer places an order (cash on delivery)
// body: { fullName, contactNumber, recipientName, shippingAddress,
//         deliveryPhone, items: [{ variantId, quantity }] }
import { makeOrder } from '../lib/Database.js';
import { checkOrderable } from '../lib/shopQueries.js';
import { requireRole } from '../lib/auth.js';
import { methodNotAllowed, sendError } from '../lib/http.js';
import { SHIPPING_FEE } from './settings.js';

export default async function handler(req, res) {
    if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
    if (!requireRole(req, res, 'customer')) return;

    const b = req.body || {};
    const items = Array.isArray(b.items) ? b.items : [];
    try {
        await checkOrderable(items.map((i) => Number(i.variantId)));   // no hidden products
        // makeOrder checks every field and the stock, uses the DATABASE price,
        // and saves customer + order + items + payment in one transaction.
        const order = await makeOrder(
            b.fullName, b.contactNumber, b.recipientName, b.shippingAddress,
            b.deliveryPhone, SHIPPING_FEE, items
        );
        return res.status(201).json({ order });
    } catch (err) {
        return sendError(res, err, 'POST /api/orders');
    }
}
