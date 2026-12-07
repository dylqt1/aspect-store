// GET /api/admin/summary — numbers for the admin Overview cards
import { getSummary } from '../../lib/shopQueries.js';
import { requireRole } from '../../lib/auth.js';
import { methodNotAllowed, sendError } from '../../lib/http.js';

export default async function handler(req, res) {
    if (!requireRole(req, res, 'admin')) return;
    if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
    try {
        return res.status(200).json({ summary: await getSummary() });
    } catch (err) {
        return sendError(res, err, 'GET /api/admin/summary');
    }
}
