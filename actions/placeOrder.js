// =====================================================================
// actions/placeOrder.js
// POST /api/placeorder — a logged-in customer or admin places a cash-on-delivery order
// body: { fullName, contactNumber, recipientName, shippingAddress,
//         deliveryPhone, items: [{ variantId, quantity }] }
// =====================================================================
import { makeOrder, checkOrderable, SHIPPING_FEE } from '../lib/Database.js';
import { requireLogin } from '../lib/auth.js';
import { sendError } from '../lib/http.js';

export async function placeOrder(req, res) {
    if (!requireLogin(req, res)) {
        return;
    }

    const body = req.body || {};
    let items = [];
    if (Array.isArray(body.items)) {
        items = body.items;
    }

    try {
        // No hidden products allowed
        const variantIds = items.map((item) => {
            return Number(item.variantId);
        });
        await checkOrderable(variantIds);

        // makeOrder checks every field and the stock, uses the DATABASE price,
        // and saves customer + order + items + payment in one transaction
        const order = await makeOrder(
            body.fullName,
            body.contactNumber,
            body.recipientName,
            body.shippingAddress,
            body.deliveryPhone,
            SHIPPING_FEE,
            items
        );
        return res.status(201).json({ order: order });
    } catch (err) {
        return sendError(res, err);
    }
}
