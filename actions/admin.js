// =====================================================================
// actions/admin.js — everything the Admin page can do (admin only)
//
//   GET  /api/admin/summary        viewSummary        overview numbers
//   GET  /api/admin/viewproducts   viewAllProducts    every product, hidden ones too
//   POST /api/admin/addproduct     addNewProduct      add a product + its sizes
//   POST /api/admin/updateproduct  editProduct        change price, visibility or image
//   POST /api/admin/updatestock    editStock          change one size's stock
//   POST /api/admin/deleteproduct  removeProduct      delete a product + its sizes for good
//   GET  /api/admin/vieworders     viewOrders         orders (?status=Pending|...|All)
//   POST /api/admin/updateorder    changeOrderStatus  move an order to a new status
//   POST /api/admin/deleteorder    removeOrder        delete an order + its items, payment, shipment
//
// Every action starts with requireRole(...): only the admin account gets in.
// =====================================================================
import {
    listProducts, createProduct, updateProduct, setProductHidden, setProductImage, deleteProduct,
    updateProductVariant, listOrders, updateOrderStatus, deleteOrder, getSummary
} from '../lib/Database.js';
import { requireRole } from '../lib/auth.js';
import { sendError } from '../lib/http.js';

// Overview cards: customers, products, stock, orders per status
export async function viewSummary(req, res) {
    if (!requireRole(req, res, 'admin')) {
        return;
    }
    try {
        return res.json({ summary: await getSummary() });
    } catch (err) {
        return sendError(res, err);
    }
}

// Products table (hidden products included)
export async function viewAllProducts(req, res) {
    if (!requireRole(req, res, 'admin')) {
        return;
    }
    try {
        return res.json({ products: await listProducts(true) });
    } catch (err) {
        return sendError(res, err);
    }
}

// "Add product" form
// body: { name, categoryName, price, color, imageUrl, description, stockBySize }
export async function addNewProduct(req, res) {
    if (!requireRole(req, res, 'admin')) {
        return;
    }
    try {
        const product = await createProduct(req.body || {});
        return res.status(201).json({ product: product });
    } catch (err) {
        return sendError(res, err);
    }
}

// Change ONE thing about a product:
//   { productId, price }      new price
//   { productId, isHidden }   hide / show in the shop
//   { productId, imageUrl }   new picture
export async function editProduct(req, res) {
    if (!requireRole(req, res, 'admin')) {
        return;
    }
    const body = req.body || {};

    try {
        if ('price' in body) {
            if (body.price === '' || body.price == null) {
                return res.status(400).json({ error: 'Price is required.' });
            }
            return res.json({ product: await updateProduct(body.productId, null, null, body.price) });
        }
        if ('isHidden' in body) {
            return res.json({ product: await setProductHidden(body.productId, body.isHidden === true) });
        }
        if ('imageUrl' in body) {
            return res.json({ product: await setProductImage(body.productId, body.imageUrl) });
        }
        return res.status(400).json({ error: 'Send price, isHidden or imageUrl to change.' });
    } catch (err) {
        return sendError(res, err);
    }
}

// Stock for one size   body: { variantId, stock }
export async function editStock(req, res) {
    if (!requireRole(req, res, 'admin')) {
        return;
    }
    const body = req.body || {};
    if (body.stock === undefined || body.stock === null || body.stock === '') {
        return res.status(400).json({ error: 'Stock is required.' });
    }

    try {
        const variant = await updateProductVariant(body.variantId, null, null, body.stock);
        return res.json({ variant: variant });
    } catch (err) {
        return sendError(res, err);
    }
}

// "Delete permanently" button   body: { productId }
// Refused (400) while the product is still in an order — hide it, or delete those orders first.
export async function removeProduct(req, res) {
    if (!requireRole(req, res, 'admin')) {
        return;
    }
    const body = req.body || {};

    try {
        return res.json({ deleted: await deleteProduct(body.productId) });
    } catch (err) {
        return sendError(res, err);
    }
}

// Orders table   ?status=Pending | Confirmed | Shipped | Completed | Cancelled | All
export async function viewOrders(req, res) {
    if (!requireRole(req, res, 'admin')) {
        return;
    }
    try {
        return res.json({ orders: await listOrders(req.query.status || 'Pending') });
    } catch (err) {
        return sendError(res, err);
    }
}

// Status dropdown   body: { orderId, status }
export async function changeOrderStatus(req, res) {
    if (!requireRole(req, res, 'admin')) {
        return;
    }
    const body = req.body || {};

    try {
        return res.json({ order: await updateOrderStatus(body.orderId, body.status) });
    } catch (err) {
        return sendError(res, err);
    }
}

// "Delete" button in an order row   body: { orderId }
// Refused (400) while the order is Shipped.
export async function removeOrder(req, res) {
    if (!requireRole(req, res, 'admin')) {
        return;
    }
    const body = req.body || {};

    try {
        return res.json({ deleted: await deleteOrder(body.orderId) });
    } catch (err) {
        return sendError(res, err);
    }
}
