// =====================================================================
// lib/http.js — small helpers shared by every file in api/
// =====================================================================

// Reply 405 when a route is called with the wrong method (GET/POST/...)
export function methodNotAllowed(res, allowed) {
    res.setHeader('Allow', allowed.join(', '));
    return res.status(405).json({ error: 'Method not allowed.' });
}

// Turns any error into a friendly JSON reply.
//  • Errors thrown by Database.js / shopQueries.js are plain messages
//    ("Not enough stock...") → 400, or 404 for "... not found."
//  • Real MySQL errors have a `code` → log them, send a safe message.
export function sendError(res, err, label) {
    if (err.code === 'ER_DUP_ENTRY') {
        return res.status(409).json({ error: 'That item already exists.' });
    }
    if (err.code === 'ER_CHECK_CONSTRAINT_VIOLATED') {
        return res.status(400).json({ error: 'That value is not allowed.' });
    }
    if (err.code) {
        console.error(`${label} database error:`, err);
        return res.status(500).json({ error: 'Database error. Check the server console.' });
    }
    const status = /not found/i.test(err.message) ? 404 : 400;
    return res.status(status).json({ error: err.message });
}
