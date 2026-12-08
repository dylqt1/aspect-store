// =====================================================================
// lib/auth.js — the two accounts + who is logged in
//   admin    / admin     → Admin page
//   customer / customer  → Shop + checkout
// Usernames and passwords can be changed in .env (ADMIN_USER, ADMIN_PASS,
// CUSTOMER_USER, CUSTOMER_PASS); otherwise these defaults are used.
// =====================================================================
import crypto from 'node:crypto';

const ACCOUNTS = [
    {
        user: process.env.ADMIN_USER || 'admin',
        pass: process.env.ADMIN_PASS || 'admin',
        role: 'admin'
    },
    {
        user: process.env.CUSTOMER_USER || 'customer',
        pass: process.env.CUSTOMER_PASS || 'customer',
        role: 'customer'
    }
];

// token → { user, role }. Kept in memory, so restarting the server logs everyone out.
const sessions = new Map();

// Returns the matching account, or null if the username/password is wrong
export function checkLogin(user, pass) {
    const account = ACCOUNTS.find((a) => {
        return a.user === user && a.pass === pass;
    });
    return account || null;
}

// Makes a random token for this login and remembers it
export function startSession(account) {
    const token = crypto.randomUUID();
    sessions.set(token, { user: account.user, role: account.role });
    return token;
}

// The browser sends its token in the Authorization header
export function getSession(req) {
    const token = req.get('Authorization');
    if (!token) {
        return null;
    }
    return sessions.get(token) || null;
}

// Forgets the token (log out)
export function endSession(req) {
    const token = req.get('Authorization');
    if (token) {
        sessions.delete(token);
    }
}

// Check for actions any logged-in account can use (e.g. placing an order)
export function requireLogin(req, res) {
    const session = getSession(req);
    if (!session) {
        res.status(401).json({ error: 'Please log in first.' });
        return null;
    }
    return session;
}

// Security check used at the top of every admin action:
//   if (!requireRole(req, res, 'admin')) {
//       return;          // a 401/403 reply was already sent
//   }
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
