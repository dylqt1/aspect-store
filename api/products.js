// GET /api/products — products customers can see (hidden ones are left out)
import { listProducts } from '../lib/shopQueries.js';
import { methodNotAllowed, sendError } from '../lib/http.js';

export default async function handler(req, res) {
    if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
    try {
        const products = await listProducts({ includeHidden: false });
        return res.status(200).json({ products });
    } catch (err) {
        return sendError(res, err, 'GET /api/products');
    }
}
