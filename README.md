# ASPECT store (ICS2608 Alternative Assessment)

Streetwear storefront with a vanilla HTML/CSS/JS frontend and a Node.js (Express) + MySQL backend.
Live at https://aspect-store.onrender.com (database: TiDB Cloud).

```
aspect-store/
├─ index.html  products.html  gallery.html  about.html  contact.html
├─ login.html  checkout.html  admin.html          ← pages (each has <body data-page="...">)
├─ images/                                        ← EVERY picture the site uses
│  ├─ logo.svg  favicon.svg  hero.jpg
│  ├─ products/   *.png / *.jpg                   ← product photos
│  └─ lookbook/   *.jpg                           ← lookbook photos
├─ css/styles.css   css/admin.css                 ← site styles / login + admin styles
├─ frontend-js/
│  ├─ app.js        ← every page: helpers, session, menu, bag, forms + login, shop, checkout
│  └─ admin.js      ← admin page only
├─ actions/                                       ← what the server can do
│  ├─ account.js        log in, log out, who is logged in
│  ├─ viewProducts.js   products for the shop (+ shipping fee)
│  ├─ placeOrder.js     customer places an order
│  └─ admin.js          every admin action (summary, products, stock, orders)
├─ lib/
│  ├─ Database.js       ← all database functions (incl. the old shopQueries.js) + SHIPPING_FEE
│  ├─ auth.js           ← accounts + login sessions + requireRole() security check
│  └─ http.js           ← sendError(): turns errors into friendly replies
├─ db/
│  ├─ SQLsetup.sql          ← the schema
│  ├─ SQLupdate.sql         ← adds image_url + is_hidden (run once)
│  └─ aspect-products.sql   ← the 3 Drop 01 products + a rider (safe to run again)
├─ scripts/download-images.js
└─ server.js            ← address → action, plus the website files
```

## Setup
1. `npm install`
2. Copy `.env.example` to `.env` and fill in your database details.
3. In MySQL run `db/SQLsetup.sql`, `db/SQLupdate.sql`, then `db/aspect-products.sql`.
4. `npm start`, then open http://localhost:3000

## Login
| Username | Password | Opens |
|---|---|---|
| admin | admin | admin.html |
| customer | customer | products.html, then checkout |

The server checks the password (`actions/account.js`) and gives the browser a token. The browser sends the
token back in the `Authorization` header, and every admin action checks it with `requireRole()` in `lib/auth.js`.

## Actions
| Address | Method | Function | Who |
|---|---|---|---|
| /api/login | POST | logIn | anyone |
| /api/logout | POST | logOut | anyone |
| /api/session | GET | checkSession | anyone |
| /api/viewproducts | GET | viewProducts | anyone |
| /api/placeorder | POST | placeOrder | customer |
| /api/admin/summary | GET | viewSummary | admin |
| /api/admin/viewproducts | GET | viewAllProducts | admin |
| /api/admin/addproduct | POST | addNewProduct | admin |
| /api/admin/updateproduct | POST `{productId, price \| isHidden \| imageUrl}` | editProduct | admin |
| /api/admin/updatestock | POST `{variantId, stock}` | editStock | admin |
| /api/admin/deleteproduct | POST `{productId}` | removeProduct | admin |
| /api/admin/deleteorder | POST `{orderId}` | removeOrder | admin |
| /api/admin/vieworders | GET `?status=` | viewOrders | admin |
| /api/admin/updateorder | POST `{orderId, status}` | changeOrderStatus | admin |

## Notes
- **Payment is cash on delivery only**, matching the `PAYMENT` table.
- **Sizes are S to XXL** (shown as 2XL).
- **Shipping is a flat ₱60.** Change `SHIPPING_FEE` in `lib/Database.js`.
- **Order status moves forward only.** Shipped needs a rider in `DELIVERY_PERSONNEL`. Completed records the COD payment.
- **New product images:** put the file in `images/products/` and type `images/products/name.png` on the admin page.
- `server.js` only sends the HTML pages and the `images`, `css` and `frontend-js` folders. `.env`, `lib/`, `db/` and `actions/` are never sent to the browser.
