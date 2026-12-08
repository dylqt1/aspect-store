// =====================================================================
// actions/viewProducts.js
// GET /api/viewproducts → products customers can see (hidden ones are
// left out) + the shipping fee the checkout page shows
// =====================================================================
import { listProducts, SHIPPING_FEE } from '../lib/Database.js';
import { sendError } from '../lib/http.js';

export async function viewProducts(req, res) {
    try {
        const products = await listProducts(false);
        return res.json({ products: products, shippingFee: SHIPPING_FEE });
    } catch (err) {
        return sendError(res, err);
    }
}
