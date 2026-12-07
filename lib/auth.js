// =====================================================================
// lib/auth.js — accounts + login sessions
// Same idea as the reference repo's api/admin/login.js: usernames and
// passwords come from .env if set, otherwise these defaults are used.
//   admin    / admin     → Admin page
//   customer / customer  → Shop + checkout
// NOTE: fine for a class demo. A real store would keep users in the
// database with hashed passwords.
// =====================================================================
import crypto from 'node:crypto';

const ACCOUNTS = [
    { user: process.env.ADMIN_USER || 'admin',       pass: process.env.ADMIN_PASS || 'admin',       role: 'admin' },
    { user: process.env.CUSTOMER_USER || 'customer', pass: process.env.CUSTOMER_PASS || 'customer', role: 'customer' }
];

// token → { user, role }. Kept in memory, so restarting the server logs everyone out.
const sessions = new Map();

export function checkLogin(user, pass) {
    return ACCOUNTS.find((a) => a.user === user && a.pass === pass) || null;
}

export function startSession(account) {
    const token = crypto.randomUUID();
    sessions.set(token, { user: account.user, role: account.role });
    return token;
}

function tokenFrom(req) {
    const header = req.get('Authorization') || '';
    return header.startsWith('Bearer ') ? header.slice(7) : null;
}

export function getSession(req) {
    const token = tokenFrom(req);
    return token ? sessions.get(token) || null : null;
}

export function endSession(req) {
    const token = tokenFrom(req);
    if (token) sessions.delete(token);
}

// Use at the top of a handler:
//   const session = requireRole(req, res, 'admin');
//   if (!session) return;          // a 401/403 reply was already sent
export function requireRole(req, res, role) {
    const session = getSession(req);
    if (!session) {
        res.status(401).json({ error: 'Please log in first.' });
        return null;
    }
    if (session.role !== role) {
        res.status(403).json({ error: `This needs the ${role} account.` });
        return null;
    }
    return session;
}
