// /api/admin/products  (admin only)
//   GET    → every product, hidden ones included
//   POST   → add a product   { name, categoryName, price, color, imageUrl, description, stockBySize }
//   PATCH  → change ONE thing about a product:
//            { productId, price }       new price
//            { productId, isHidden }    hide / show in the shop
//            { productId, imageUrl }    new picture path
import { updateProduct } from '../../lib/Database.js';
import { listProducts, createProduct, setProductHidden, setProductImage } from '../../lib/shopQueries.js';
import { requireRole } from '../../lib/auth.js';
import { methodNotAllowed, sendError } from '../../lib/http.js';

export default async function handler(req, res) {
    if (!requireRole(req, res, 'admin')) return;
    const body = req.body || {};

    try {
        if (req.method === 'GET') {
            return res.status(200).json({ products: await listProducts({ includeHidden: true }) });
        }

        if (req.method === 'POST') {
            return res.status(201).json({ product: await createProduct(body) });
        }

        if (req.method === 'PATCH') {
            const id = body.productId;
            if ('price' in body) {
                if (body.price === '' || body.price == null) return res.status(400).json({ error: 'Price is required.' });
                return res.status(200).json({ product: await updateProduct(id, null, null, body.price) });
            }
            if ('isHidden' in body) {
                return res.status(200).json({ product: await setProductHidden(id, body.isHidden === true) });
            }
            if ('imageUrl' in body) {
                return res.status(200).json({ product: await setProductImage(id, body.imageUrl) });
            }
            return res.status(400).json({ error: 'Send price, isHidden or imageUrl to change.' });
        }

        return methodNotAllowed(res, ['GET', 'POST', 'PATCH']);
    } catch (err) {
        return sendError(res, err, `${req.method} /api/admin/products`);
    }
}
