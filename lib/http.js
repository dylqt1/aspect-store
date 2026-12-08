// =====================================================================
// lib/http.js — turns any error into a friendly JSON reply
//  • Errors from Database.js are plain messages ("Not enough stock...")
//    → 400, or 404 when the message says "not found"
//  • Real MySQL errors have a `code` → logged, and a safe message is sent
// =====================================================================
export function sendError(res, err) {
    if (err.code === 'ER_DUP_ENTRY') {
        return res.status(409).json({ error: 'That item already exists.' });
    }
    if (err.code === 'ER_CHECK_CONSTRAINT_VIOLATED') {
        return res.status(400).json({ error: 'That value is not allowed.' });
    }
    if (err.code) {
        console.error('Database error:', err);
        return res.status(500).json({ error: 'Database error. Check the server console.' });
    }
    if (/not found/i.test(err.message)) {
        return res.status(404).json({ error: err.message });
    }
    return res.status(400).json({ error: err.message });
}
