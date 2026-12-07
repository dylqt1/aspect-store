// GET /api/settings — values the checkout page needs
import { methodNotAllowed } from '../lib/http.js';

export const SHIPPING_FEE = 60;   // flat shipping fee in pesos (change as needed)

export default async function handler(req, res) {
    if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
    return res.status(200).json({ shippingFee: SHIPPING_FEE, paymentMethod: 'COD' });
}
