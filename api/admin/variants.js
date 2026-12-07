// PATCH /api/admin/variants  { variantId, stock } — change one size's stock (admin only)
import { updateProductVariant } from '../../lib/Database.js';
import { requireRole } from '../../lib/auth.js';
import { methodNotAllowed, sendError } from '../../lib/http.js';

export default async function handler(req, res) {
    if (!requireRole(req, res, 'admin')) return;
    if (req.method !== 'PATCH') return methodNotAllowed(res, ['PATCH']);

    const { variantId, stock } = req.body || {};
    if (stock === undefined || stock === null || stock === '') {
        return res.status(400).json({ error: 'Stock is required.' });
    }
    try {
        return res.status(200).json({ variant: await updateProductVariant(variantId, null, null, stock) });
    } catch (err) {
        return sendError(res, err, 'PATCH /api/admin/variants');
    }
}
