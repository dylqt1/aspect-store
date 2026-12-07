# ASPECT store (ICS2608 Alternative Assessment)

Streetwear storefront with a vanilla HTML/CSS/JS frontend and a Node.js (Express) + MySQL backend.
The folder layout follows the reference project (sudoiamej/smootearepo).

```
aspect-store/
├─ index.html  products.html  gallery.html  about.html  contact.html
├─ login.html  checkout.html  admin.html          ← pages (each has <body data-page="...">)
├─ assets/
│  ├─ images/logo.svg                             ← original ASPECT wordmark
│  ├─ images/hero.jpg                             ← home page background  (npm run images)
│  ├─ images/products/   *.png / *.jpg            ← 10 product photos     (npm run images)
│  ├─ images/lookbook/   *.jpg                    ← 6 lookbook photos     (npm run images)
│  └─ favicon/favicon.svg
├─ css/styles.css   css/admin.css                 ← site styles / login + admin styles
├─ js/app.js        js/admin.js                   ← shop, bag, checkout / login + admin
├─ api/                                           ← ONE file per API route
│  ├─ login.js  logout.js  session.js  settings.js  products.js  orders.js
│  └─ admin/ summary.js  products.js  variants.js  orders.js
├─ lib/
│  ├─ Database.js       ← your existing database functions (unchanged)
│  ├─ shopQueries.js    ← extra queries (product list, hide/show, orders, status)
│  ├─ auth.js           ← accounts + login sessions
│  └─ http.js           ← shared reply helpers
├─ db/
│  ├─ SQLsetup.sql          ← your existing schema
│  ├─ SQLupdate.sql         ← adds image_url + is_hidden (run once)
│  └─ aspect-products.sql   ← adds the 3 Drop 01 products from aspectofficial.com + a rider
├─ scripts/download-images.js
└─ server.js            ← route table: address → api file, plus the website files
```

## Setup
1. `npm install`
2. Copy `.env.example` to `.env` and fill in your MySQL password.
3. `npm run images`: saves all 17 images used on aspectofficial.com into `assets/images/` (once). After that, the site only uses these local files.
4. In MySQL run `db/SQLupdate.sql` (skip it if you already added the two columns), then `db/aspect-products.sql`.
5. `npm start`, then open http://localhost:3000

## Login
| Username | Password | Opens |
|---|---|---|
| admin | admin | admin.html |
| customer | customer | products.html, then checkout |

As in the reference repo, `api/login.js` checks `{ user, pass }` on the server and the page keeps the session in
`sessionStorage`. Unlike the repo, every admin route also checks the login token on the server (`lib/auth.js`),
so the admin API can't be used without logging in. There is no "offline" password check in the browser.

## API routes
| Route | Methods | Who |
|---|---|---|
| /api/login, /api/logout, /api/session | POST, POST, GET | anyone |
| /api/products, /api/settings | GET | anyone |
| /api/orders | POST | customer |
| /api/admin/summary | GET | admin |
| /api/admin/products | GET, POST, PATCH `{productId, price \| isHidden \| imageUrl}` | admin |
| /api/admin/variants | PATCH `{variantId, stock}` | admin |
| /api/admin/orders | GET `?status=`, PATCH `{orderId, status}` | admin |

## Notes
- **Payment is cash on delivery only**, matching the `PAYMENT` table.
- **Sizes are S to XXL.**
- **Shipping is a flat ₱60.** Change it in `api/settings.js`.
- **Order status moves forward only.** Shipped needs a rider in `DELIVERY_PERSONNEL`. Completed records the COD payment.
- **New product images:** put the file in `assets/images/products/` and type `assets/images/products/name.png` on the admin page.
- `server.js` only serves the HTML pages and the `assets`, `css` and `js` folders. `.env`, `lib/`, `db/` and `api/` code are never sent to the browser.
