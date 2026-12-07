// /api/admin/orders  (admin only)
//   GET   ?status=Pending|Confirmed|Shipped|Completed|Cancelled|All
//   PATCH { orderId, status }  → move an order forward (see updateOrderStatus)
import { listOrders, updateOrderStatus } from '../../lib/shopQueries.js';
import { requireRole } from '../../lib/auth.js';
import { methodNotAllowed, sendError } from '../../lib/http.js';

export default async function handler(req, res) {
    if (!requireRole(req, res, 'admin')) return;

    try {
        if (req.method === 'GET') {
            return res.status(200).json({ orders: await listOrders(req.query.status || 'Pending') });
        }
        if (req.method === 'PATCH') {
            const { orderId, status } = req.body || {};
            return res.status(200).json({ order: await updateOrderStatus(orderId, status) });
        }
        return methodNotAllowed(res, ['GET', 'PATCH']);
    } catch (err) {
        return sendError(res, err, `${req.method} /api/admin/orders`);
    }
}
