// =====================================================================
// lib/Database.js — every database function the store uses
//
//   PART 1  Connection + settings      pool, SHIPPING_FEE, sizes
//   PART 2  Input checks               checkText, checkPhone, toCents...
//   PART 3  Add / update rows          addProduct, updateProduct, ...
//   PART 4  Orders                     makeOrder, confirmOrder, shipOrder,
//                                      completeDelivery, cancelOrder
//   PART 5  Shop + admin queries       listProducts, createProduct, deleteProduct,
//           (was shopQueries.js)       listOrders, updateOrderStatus, ...
// =====================================================================
import sql from 'mysql2';
import dotenv from 'dotenv';
dotenv.config();

// ---------------------------------------------------------------------
// PART 1 — Connection + settings
// ---------------------------------------------------------------------

// Works for both the local MySQL (port 3306, no SSL) and TiDB Cloud
// (port 4000, SSL required). The values come from .env locally, or from
// the Environment settings on Render when the site is live.
export const pool = sql.createPool({
    host: process.env.HOST,
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER || process.env.USER,
    password: process.env.PASSWORD,
    database: process.env.DATABASE,
    ssl: process.env.DB_SSL === 'true'
        ? { minVersion: 'TLSv1.2', rejectUnauthorized: true }
        : undefined
}).promise();

// Flat shipping fee in pesos for every order (shown at checkout)
export const SHIPPING_FEE = 60;

export const ALLOWED_SIZES = ['S', 'M', 'L', 'XL', 'XXL'];
const PHONE_PATTERN = /^\+?[0-9]{7,15}$/;
const MAX_PRICE_CENTS = 9999999999;
const MAX_TOTAL_CENTS = 999999999999;

const ID_COLUMNS = {
    CUSTOMER: 'customer_id',
    CATEGORY: 'category_id',
    PRODUCT: 'product_id',
    PRODUCT_VARIANT: 'variant_id',
    DELIVERY_PERSONNEL: 'delivery_id',
    CUSTOMER_ORDER: 'order_id',
    PAYMENT: 'payment_id',
    SHIPMENT: 'shipment_id'
};

// ---------------------------------------------------------------------
// PART 2 — Input checks (each one throws an Error with a friendly message)
// ---------------------------------------------------------------------

// Required text: trims it and checks the length
function checkText(value, label, maxLength) {
    if (typeof value !== 'string' || !value.trim()) {
        throw new Error(`${label} is required.`);
    }
    const clean = value.trim();
    if (clean.length > maxLength) {
        throw new Error(`${label} must be at most ${maxLength} characters.`);
    }
    return clean;
}

// Optional text: blank becomes null
function checkOptionalText(value, label) {
    if (value == null) {
        return null;
    }
    if (typeof value !== 'string') {
        throw new Error(`${label} must be text.`);
    }
    return value.trim() || null;
}

// Phone number: 7-15 digits, optional + in front
function checkPhone(value, label) {
    const clean = checkText(value, label, 20).replace(/[\s-]/g, '');
    if (!PHONE_PATTERN.test(clean)) {
        throw new Error(`${label} must be a valid phone number (7-15 digits, optional leading +).`);
    }
    return clean;
}

// Database IDs are whole numbers above 0
function checkId(value, label) {
    const id = Number(value);
    if (!Number.isInteger(id) || id <= 0) {
        throw new Error(`${label} must be a positive integer.`);
    }
    return id;
}

// Whole number of at least "min"
function checkInt(value, label, min) {
    const n = Number(value);
    if (value === null || value === '' || !Number.isInteger(n) || n < min) {
        throw new Error(`${label} must be an integer of at least ${min}.`);
    }
    return n;
}

// Size must be one of ALLOWED_SIZES
function checkSize(value) {
    const clean = typeof value === 'string' ? value.trim().toUpperCase() : '';
    if (!ALLOWED_SIZES.includes(clean)) {
        throw new Error(`Invalid size "${value}". Allowed sizes: ${ALLOWED_SIZES.join(', ')}`);
    }
    return clean;
}

// Money is checked in centavos so there are no rounding errors
function toCents(value, label, { allowZero = false, max = MAX_PRICE_CENTS } = {}) {
    const n = Number(value);
    if (value === null || value === '' || !Number.isFinite(n)) {
        throw new Error(`${label} must be a number.`);
    }
    const cents = Math.round(n * 100);
    if (Math.abs(n * 100 - cents) > 1e-6) {
        throw new Error(`${label} can have at most 2 decimal places.`);
    }
    if (allowZero ? cents < 0 : cents <= 0) {
        throw new Error(`${label} must be ${allowZero ? 'zero or more' : 'greater than 0'}.`);
    }
    if (cents > max) {
        throw new Error(`${label} is too large.`);
    }
    return cents;
}

// Centavos back to pesos
function toPesos(cents) {
    return cents / 100;
}

// Runs "work" inside a transaction. If a connection is passed in, the
// caller's transaction is used instead (so several steps commit together).
async function inTransaction(conn, work) {
    if (conn) {
        return work(conn);
    }

    const newConn = await pool.getConnection();
    try {
        await newConn.beginTransaction();
        const result = await work(newConn);
        await newConn.commit();
        return result;
    } catch (err) {
        await newConn.rollback();
        throw err;
    } finally {
        newConn.release();
    }
}

// ---------------------------------------------------------------------
// PART 3 — Read, add and update rows
// ---------------------------------------------------------------------

// One row by its ID, e.g. getRowFromTable('PRODUCT', 3)
export async function getRowFromTable(table, rowId, conn = pool, lock = false) {
    const idColumn = ID_COLUMNS[table];
    if (!idColumn) {
        throw new Error(`Unsupported table: ${table}`);
    }

    const id = checkId(rowId, `${table} ID`);
    const [[row]] = await conn.query(
        `SELECT * FROM ${table} WHERE ${idColumn} = ?${lock ? ' FOR UPDATE' : ''}`,
        [id]
    );
    if (!row) {
        throw new Error(`${table} ID ${id} not found.`);
    }
    return row;
}

async function getRowByOrderId(table, orderId, conn, lock = false) {
    const [[row]] = await conn.query(
        `SELECT * FROM ${table} WHERE order_id = ?${lock ? ' FOR UPDATE' : ''}`,
        [orderId]
    );
    return row ?? null;
}

async function getAmountDueCents(order, conn) {
    const [[totals]] = await conn.query(
        'SELECT IF(SUM(quantity * unit_price) IS NULL, 0, SUM(quantity * unit_price)) AS itemsTotal FROM ORDER_ITEM WHERE order_id = ?',
        [order.order_id]
    );
    return Math.round(Number(totals.itemsTotal) * 100) + Math.round(Number(order.shipping_fee) * 100);
}

export async function addStock(variantId, quantity, conn = null) {
    const id = checkId(variantId, 'Variant ID');
    const qty = checkInt(quantity, 'Quantity', 1);

    return inTransaction(conn, async (c) => {
        const variant = await getRowFromTable('PRODUCT_VARIANT', id, c, true);
        await c.query('UPDATE PRODUCT_VARIANT SET stock_quantity = stock_quantity + ? WHERE variant_id = ?', [qty, id]);
        return { variantId: id, stockQuantity: variant.stock_quantity + qty };
    });
}

export async function deductStock(variantId, quantity, conn = null) {
    const id = checkId(variantId, 'Variant ID');
    const qty = checkInt(quantity, 'Quantity', 1);

    return inTransaction(conn, async (c) => {
        const variant = await getRowFromTable('PRODUCT_VARIANT', id, c, true);
        if (variant.stock_quantity < qty) {
            throw new Error(`Not enough stock for variant ${id}. Available: ${variant.stock_quantity}`);
        }
        await c.query('UPDATE PRODUCT_VARIANT SET stock_quantity = stock_quantity - ? WHERE variant_id = ?', [qty, id]);
        return { variantId: id, stockQuantity: variant.stock_quantity - qty };
    });
}

export async function addCategory(categoryName, conn = null) {
    const name = checkText(categoryName, 'Category name', 100);

    return inTransaction(conn, async (c) => {
        const [result] = await c.query('INSERT INTO CATEGORY (category_name) VALUES (?)', [name]);
        return { categoryId: result.insertId, categoryName: name };
    });
}

export async function addProduct(categoryId, productName, basePrice, prodDescription = null, variants = [], conn = null) {
    const catId = checkId(categoryId, 'Category ID');
    const name = checkText(productName, 'Product name', 100);
    const priceCents = toCents(basePrice, 'Base price');
    const description = checkOptionalText(prodDescription, 'Product description');

    if (!Array.isArray(variants) || variants.length === 0) {
        throw new Error('A product must be created with at least one variant.');
    }

    const seen = new Set();
    const cleanVariants = variants.map((v) => {
        const size = checkSize(v?.size);
        const color = checkText(v?.color, 'Color', 30);
        const stockQuantity = checkInt(v?.stockQuantity ?? 0, 'Stock quantity', 0);
        const key = `${size}|${color.toLowerCase()}`;
        if (seen.has(key)) {
            throw new Error(`Duplicate variant: size ${size}, color ${color}.`);
        }
        seen.add(key);
        return { size, color, stockQuantity };
    });

    return inTransaction(conn, async (c) => {
        await getRowFromTable('CATEGORY', catId, c);

        const [result] = await c.query(
            'INSERT INTO PRODUCT (category_id, product_name, prod_description, base_price) VALUES (?, ?, ?, ?)',
            [catId, name, description, toPesos(priceCents)]
        );
        const productId = result.insertId;

        const createdVariants = [];
        for (const v of cleanVariants) {
            const [vResult] = await c.query(
                'INSERT INTO PRODUCT_VARIANT (product_id, size, color, stock_quantity) VALUES (?, ?, ?, ?)',
                [productId, v.size, v.color, v.stockQuantity]
            );
            createdVariants.push({ variantId: vResult.insertId, ...v });
        }

        return {
            productId,
            categoryId: catId,
            productName: name,
            prodDescription: description,
            basePrice: toPesos(priceCents),
            variants: createdVariants
        };
    });
}

export async function addProductVariant(productId, size, color, stockQuantity = 0, conn = null) {
    const prodId = checkId(productId, 'Product ID');
    const cleanSize = checkSize(size);
    const cleanColor = checkText(color, 'Color', 30);
    const stock = checkInt(stockQuantity, 'Stock quantity', 0);

    return inTransaction(conn, async (c) => {
        await getRowFromTable('PRODUCT', prodId, c);
        const [result] = await c.query(
            'INSERT INTO PRODUCT_VARIANT (product_id, size, color, stock_quantity) VALUES (?, ?, ?, ?)',
            [prodId, cleanSize, cleanColor, stock]
        );
        return { variantId: result.insertId, productId: prodId, size: cleanSize, color: cleanColor, stockQuantity: stock };
    });
}

export async function addDeliveryPersonnel(deliveryName, contactNumber, conn = null) {
    const name = checkText(deliveryName, 'Delivery personnel name', 100);
    const contact = checkPhone(contactNumber, 'Contact number');

    return inTransaction(conn, async (c) => {
        const [result] = await c.query(
            'INSERT INTO DELIVERY_PERSONNEL (delivery_name, contact_number) VALUES (?, ?)',
            [name, contact]
        );
        return { deliveryId: result.insertId, deliveryName: name, contactNumber: contact };
    });
}

export async function updateCategory(categoryId, categoryName, conn = null) {
    const id = checkId(categoryId, 'Category ID');
    const name = checkText(categoryName, 'Category name', 100);

    return inTransaction(conn, async (c) => {
        await getRowFromTable('CATEGORY', id, c, true);
        await c.query('UPDATE CATEGORY SET category_name = ? WHERE category_id = ?', [name, id]);
        return { categoryId: id, categoryName: name };
    });
}

export async function updateProduct(productId, categoryId = null, productName = null, basePrice = null, prodDescription = null, conn = null) {
    const id = checkId(productId, 'Product ID');

    return inTransaction(conn, async (c) => {
        const old = await getRowFromTable('PRODUCT', id, c, true);

        const newCategoryId = categoryId != null ? checkId(categoryId, 'Category ID') : old.category_id;
        if (categoryId != null) {
            await getRowFromTable('CATEGORY', newCategoryId, c);
        }

        const newName = productName != null ? checkText(productName, 'Product name', 100) : old.product_name;
        const newDescription = prodDescription != null ? checkOptionalText(prodDescription, 'Product description') : old.prod_description;
        const newPrice = basePrice != null ? toPesos(toCents(basePrice, 'Base price')) : Number(old.base_price);

        await c.query(
            'UPDATE PRODUCT SET category_id = ?, product_name = ?, prod_description = ?, base_price = ? WHERE product_id = ?',
            [newCategoryId, newName, newDescription, newPrice, id]
        );

        return { productId: id, categoryId: newCategoryId, productName: newName, prodDescription: newDescription, basePrice: newPrice };
    });
}

export async function updateProductVariant(variantId, size = null, color = null, stockQuantity = null, conn = null) {
    const id = checkId(variantId, 'Variant ID');

    return inTransaction(conn, async (c) => {
        const old = await getRowFromTable('PRODUCT_VARIANT', id, c, true);

        const newSize = size != null ? checkSize(size) : old.size;
        const newColor = color != null ? checkText(color, 'Color', 30) : old.color;
        const newStock = stockQuantity != null ? checkInt(stockQuantity, 'Stock quantity', 0) : old.stock_quantity;

        if (newSize !== old.size || newColor !== old.color) {
            const [[used]] = await c.query('SELECT COUNT(*) AS n FROM ORDER_ITEM WHERE variant_id = ?', [id]);
            if (used.n > 0) {
                throw new Error(`Variant ${id} has been ordered before; its size and color cannot change. Add a new variant instead.`);
            }
        }

        await c.query(
            'UPDATE PRODUCT_VARIANT SET size = ?, color = ?, stock_quantity = ? WHERE variant_id = ?',
            [newSize, newColor, newStock, id]
        );

        return { variantId: id, productId: old.product_id, size: newSize, color: newColor, stockQuantity: newStock };
    });
}

export async function updateCustomer(customerId, fullName = null, contactNumber = null, conn = null) {
    const id = checkId(customerId, 'Customer ID');

    return inTransaction(conn, async (c) => {
        const old = await getRowFromTable('CUSTOMER', id, c, true);
        const newName = fullName != null ? checkText(fullName, 'Full name', 100) : old.full_name;
        const newContact = contactNumber != null ? checkPhone(contactNumber, 'Contact number') : old.contact_number;

        await c.query('UPDATE CUSTOMER SET full_name = ?, contact_number = ? WHERE customer_id = ?', [newName, newContact, id]);
        return { customerId: id, fullName: newName, contactNumber: newContact };
    });
}

// ---------------------------------------------------------------------
// PART 4 — Orders
// ---------------------------------------------------------------------

// Saves customer + order + items + COD payment in one transaction.
// Prices always come from the DATABASE, never from the browser.
export async function makeOrder(
    fullName,
    contactNumber,
    recipientName,
    shippingAddress,
    deliveryPhone,
    shippingFee = 0,
    items = [],
    existingCustomerId = null
) {
    const name = checkText(fullName, 'Full name', 100);
    const contact = checkPhone(contactNumber, 'Contact number');
    const recipient = checkText(recipientName, 'Recipient name', 100);
    const address = checkText(shippingAddress, 'Shipping address', 255);
    const phone = checkPhone(deliveryPhone, 'Delivery phone');
    const feeCents = toCents(shippingFee, 'Shipping fee', { allowZero: true });

    if (!Array.isArray(items) || items.length === 0) {
        throw new Error('At least one order item is required.');
    }

    const seen = new Set();
    const cleanItems = items.map((item) => {
        const variantId = checkId(item?.variantId, 'Variant ID');
        const quantity = checkInt(item?.quantity, 'Quantity', 1);
        if (seen.has(variantId)) {
            throw new Error(`Variant ${variantId} appears more than once. Combine it into one line.`);
        }
        seen.add(variantId);
        return { variantId, quantity };
    });
    cleanItems.sort((a, b) => {
        return a.variantId - b.variantId;
    });

    return inTransaction(null, async (c) => {
        let subtotalCents = 0;
        for (const item of cleanItems) {
            const [[row]] = await c.query(
                `SELECT v.stock_quantity, p.base_price
                 FROM PRODUCT_VARIANT v JOIN PRODUCT p ON p.product_id = v.product_id
                 WHERE v.variant_id = ? FOR UPDATE`,
                [item.variantId]
            );
            if (!row) {
                throw new Error(`PRODUCT_VARIANT ID ${item.variantId} not found.`);
            }
            if (row.stock_quantity < item.quantity) {
                throw new Error(`Not enough stock for variant ${item.variantId}. Available: ${row.stock_quantity}`);
            }
            item.unitCents = Math.round(Number(row.base_price) * 100);
            subtotalCents += item.unitCents * item.quantity;
        }

        const totalCents = subtotalCents + feeCents;
        if (totalCents > MAX_TOTAL_CENTS) {
            throw new Error('Order total is too large.');
        }

        let customerId;
        if (existingCustomerId != null) {
            customerId = checkId(existingCustomerId, 'Customer ID');
            const customer = await getRowFromTable('CUSTOMER', customerId, c, true);
            if (customer.full_name.toLowerCase() !== name.toLowerCase() || customer.contact_number !== contact) {
                throw new Error(`Customer ${customerId} does not match the given name and contact number.`);
            }
        } else {
            const [result] = await c.query('INSERT INTO CUSTOMER (full_name, contact_number) VALUES (?, ?)', [name, contact]);
            customerId = result.insertId;
        }

        const [orderResult] = await c.query(
            `INSERT INTO CUSTOMER_ORDER (customer_id, recipient_name, shipping_address, delivery_phone, shipping_fee)
             VALUES (?, ?, ?, ?, ?)`,
            [customerId, recipient, address, phone, toPesos(feeCents)]
        );
        const orderId = orderResult.insertId;

        for (const item of cleanItems) {
            await c.query(
                'INSERT INTO ORDER_ITEM (order_id, variant_id, quantity, unit_price) VALUES (?, ?, ?, ?)',
                [orderId, item.variantId, item.quantity, toPesos(item.unitCents)]
            );
            await c.query(
                'UPDATE PRODUCT_VARIANT SET stock_quantity = stock_quantity - ? WHERE variant_id = ?',
                [item.quantity, item.variantId]
            );
        }

        await c.query("INSERT INTO PAYMENT (order_id, payment_method, payment_status) VALUES (?, 'COD', 'Pending')", [orderId]);

        return {
            orderId,
            customerId,
            orderStatus: 'Pending',
            paymentStatus: 'Pending',
            subtotal: toPesos(subtotalCents),
            shippingFee: toPesos(feeCents),
            totalAmount: toPesos(totalCents)
        };
    });
}

export async function confirmOrder(orderId, conn = null) {
    const id = checkId(orderId, 'Order ID');

    return inTransaction(conn, async (c) => {
        const order = await getRowFromTable('CUSTOMER_ORDER', id, c, true);
        if (order.order_status !== 'Pending') {
            throw new Error(`Only Pending orders can be confirmed. Current status: ${order.order_status}.`);
        }

        await c.query("UPDATE CUSTOMER_ORDER SET order_status = 'Confirmed' WHERE order_id = ?", [id]);
        return { orderId: id, previousStatus: 'Pending', orderStatus: 'Confirmed' };
    });
}

async function getOrCreateShipment(order, c) {
    const existing = await getRowByOrderId('SHIPMENT', order.order_id, c, true);
    if (existing) {
        return existing;
    }

    if (order.order_status !== 'Confirmed') {
        throw new Error(`A shipment can only be created for a Confirmed order. Order ${order.order_id} is ${order.order_status}.`);
    }

    const [result] = await c.query("INSERT INTO SHIPMENT (order_id, shipment_status) VALUES (?, 'Preparing')", [order.order_id]);
    return getRowFromTable('SHIPMENT', result.insertId, c);
}

export async function createShipment(orderId, conn = null) {
    const id = checkId(orderId, 'Order ID');

    return inTransaction(conn, async (c) => {
        const order = await getRowFromTable('CUSTOMER_ORDER', id, c, true);
        return getOrCreateShipment(order, c);
    });
}

export async function assignDeliveryPersonnel(orderId, deliveryId, conn = null) {
    const id = checkId(orderId, 'Order ID');
    const personId = checkId(deliveryId, 'Delivery ID');

    return inTransaction(conn, async (c) => {
        const order = await getRowFromTable('CUSTOMER_ORDER', id, c, true);
        if (order.order_status !== 'Confirmed') {
            throw new Error(`Delivery personnel can only be assigned to a Confirmed order. Order ${id} is ${order.order_status}.`);
        }

        const person = await getRowFromTable('DELIVERY_PERSONNEL', personId, c);
        const shipment = await getOrCreateShipment(order, c);
        if (shipment.shipment_status !== 'Preparing') {
            throw new Error(`Cannot assign delivery personnel when shipment status is ${shipment.shipment_status}.`);
        }

        await c.query('UPDATE SHIPMENT SET delivery_id = ? WHERE shipment_id = ?', [personId, shipment.shipment_id]);
        return {
            orderId: id,
            shipmentId: shipment.shipment_id,
            deliveryId: personId,
            deliveryName: person.delivery_name,
            shipmentStatus: 'Preparing'
        };
    });
}

export async function shipOrder(orderId, deliveryId = null, conn = null) {
    const id = checkId(orderId, 'Order ID');

    return inTransaction(conn, async (c) => {
        const order = await getRowFromTable('CUSTOMER_ORDER', id, c, true);
        if (order.order_status !== 'Confirmed') {
            throw new Error(`Only Confirmed orders can be shipped. Order ${id} is ${order.order_status}.`);
        }

        const payment = await getRowByOrderId('PAYMENT', id, c, true);
        if (payment?.payment_status !== 'Pending') {
            throw new Error(`Order ${id} must have a Pending COD payment to be shipped.`);
        }

        if (deliveryId != null) {
            await assignDeliveryPersonnel(id, deliveryId, c);
        }

        const shipment = await getOrCreateShipment(order, c);
        if (shipment.shipment_status !== 'Preparing') {
            throw new Error(`Cannot dispatch shipment with status ${shipment.shipment_status}.`);
        }
        if (shipment.delivery_id == null) {
            throw new Error(`Assign a delivery person to order ${id} before dispatch.`);
        }

        await c.query("UPDATE SHIPMENT SET shipment_status = 'In Transit' WHERE shipment_id = ?", [shipment.shipment_id]);
        await c.query("UPDATE CUSTOMER_ORDER SET order_status = 'Shipped' WHERE order_id = ?", [id]);

        return {
            orderId: id,
            shipmentId: shipment.shipment_id,
            deliveryId: shipment.delivery_id,
            shipmentStatus: 'In Transit',
            orderStatus: 'Shipped'
        };
    });
}

export async function completeDelivery(orderId, collectedAmount, paidAt = new Date(), conn = null) {
    const id = checkId(orderId, 'Order ID');
    const collectedCents = toCents(collectedAmount, 'Collected amount', { max: MAX_TOTAL_CENTS });
    const paidAtDate = new Date(paidAt);
    if (Number.isNaN(paidAtDate.getTime())) {
        throw new Error('Paid-at time must be a valid date.');
    }

    return inTransaction(conn, async (c) => {
        const order = await getRowFromTable('CUSTOMER_ORDER', id, c, true);
        if (order.order_status !== 'Shipped') {
            throw new Error(`Only Shipped orders can be completed. Order ${id} is ${order.order_status}.`);
        }

        const shipment = await getRowByOrderId('SHIPMENT', id, c, true);
        if (shipment?.shipment_status !== 'In Transit') {
            throw new Error(`Order ${id} has no shipment In Transit.`);
        }

        const payment = await getRowByOrderId('PAYMENT', id, c, true);
        if (payment?.payment_status !== 'Pending') {
            throw new Error(`Order ${id} has no Pending payment to collect.`);
        }

        const dueCents = await getAmountDueCents(order, c);
        if (collectedCents !== dueCents) {
            throw new Error(
                `Collected amount ${toPesos(collectedCents).toFixed(2)} does not equal amount due ` +
                `${toPesos(dueCents).toFixed(2)}. Partial payments are not allowed.`
            );
        }

        await c.query(
            "UPDATE PAYMENT SET payment_status = 'Paid', collected_amount = ?, paid_at = ? WHERE payment_id = ?",
            [toPesos(collectedCents), paidAtDate, payment.payment_id]
        );
        await c.query("UPDATE SHIPMENT SET shipment_status = 'Delivered' WHERE shipment_id = ?", [shipment.shipment_id]);
        await c.query("UPDATE CUSTOMER_ORDER SET order_status = 'Completed' WHERE order_id = ?", [id]);

        return {
            orderId: id,
            shipmentId: shipment.shipment_id,
            paymentId: payment.payment_id,
            shipmentStatus: 'Delivered',
            paymentStatus: 'Paid',
            orderStatus: 'Completed',
            collectedAmount: toPesos(collectedCents),
            paidAt: paidAtDate
        };
    });
}

export async function cancelOrder(orderId, conn = null) {
    const id = checkId(orderId, 'Order ID');

    return inTransaction(conn, async (c) => {
        const order = await getRowFromTable('CUSTOMER_ORDER', id, c, true);
        if (order.order_status === 'Cancelled') {
            throw new Error(`Order ${id} is already cancelled.`);
        }
        if (order.order_status !== 'Pending' && order.order_status !== 'Confirmed') {
            throw new Error(`Cannot cancel order ${id} when status is ${order.order_status}.`);
        }

        const payment = await getRowByOrderId('PAYMENT', id, c, true);
        if (payment?.payment_status !== 'Pending') {
            throw new Error(`Cannot cancel order ${id}: payment is not Pending.`);
        }

        const shipment = await getRowByOrderId('SHIPMENT', id, c, true);
        if (shipment && shipment.shipment_status !== 'Preparing') {
            throw new Error(`Cannot cancel order ${id}: shipment is ${shipment.shipment_status}.`);
        }

        const [items] = await c.query('SELECT variant_id, quantity FROM ORDER_ITEM WHERE order_id = ? ORDER BY variant_id', [id]);
        for (const item of items) {
            await addStock(item.variant_id, item.quantity, c);
        }

        await c.query("UPDATE CUSTOMER_ORDER SET order_status = 'Cancelled' WHERE order_id = ?", [id]);
        await c.query("UPDATE PAYMENT SET payment_status = 'Cancelled' WHERE payment_id = ?", [payment.payment_id]);
        if (shipment) {
            await c.query("UPDATE SHIPMENT SET shipment_status = 'Cancelled' WHERE shipment_id = ?", [shipment.shipment_id]);
        }

        return {
            orderId: id,
            orderStatus: 'Cancelled',
            paymentStatus: 'Cancelled',
            shipmentStatus: shipment ? 'Cancelled' : null,
            restockedItems: items.map((i) => {
                return { variantId: i.variant_id, quantity: i.quantity };
            })
        };
    });
}

export async function getOrderDetails(orderId, conn = pool) {
    const id = checkId(orderId, 'Order ID');
    const order = await getRowFromTable('CUSTOMER_ORDER', id, conn);
    const customer = await getRowFromTable('CUSTOMER', order.customer_id, conn);

    const [items] = await conn.query(
        `SELECT oi.variant_id, p.product_name, v.size, v.color, oi.quantity, oi.unit_price,
                oi.quantity * oi.unit_price AS line_total
         FROM ORDER_ITEM oi
         JOIN PRODUCT_VARIANT v ON v.variant_id = oi.variant_id
         JOIN PRODUCT p ON p.product_id = v.product_id
         WHERE oi.order_id = ?
         ORDER BY oi.variant_id`,
        [id]
    );

    return {
        order,
        customer,
        items,
        amountDue: toPesos(await getAmountDueCents(order, conn)),
        payment: await getRowByOrderId('PAYMENT', id, conn),
        shipment: await getRowByOrderId('SHIPMENT', id, conn)
    };
}

// ---------------------------------------------------------------------
// PART 5 — Shop + admin queries (these used to be in shopQueries.js)
// ---------------------------------------------------------------------
const SIZE_ORDER = "FIELD(size, 'S', 'M', 'L', 'XL', 'XXL')";
const ORDER_STATUSES = ['Pending', 'Confirmed', 'Shipped', 'Completed', 'Cancelled'];
const ORDER_FLOW = ['Pending', 'Confirmed', 'Shipped', 'Completed'];

// DECIMAL columns come back from MySQL as text, so turn them into numbers
function money(value) {
    return Math.round(Number(value) * 100) / 100;
}

// Blank image = no picture (the website shows the placeholder instead)
function checkImage(imageUrl) {
    if (typeof imageUrl !== 'string' || !imageUrl.trim()) {
        return null;
    }
    const image = imageUrl.trim();
    if (image.length > 255) {
        throw new Error('Image URL must be at most 255 characters.');
    }
    return image;
}

// Products with their sizes. The shop leaves hidden products out;
// the admin page asks for them too (includeHidden = true).
export async function listProducts(includeHidden = false) {
    const [products] = await pool.query(
        `SELECT p.product_id, p.product_name, p.prod_description, p.base_price,
                p.image_url, p.is_hidden, c.category_id, c.category_name
         FROM PRODUCT p
         JOIN CATEGORY c ON c.category_id = p.category_id
         WHERE ? OR p.is_hidden = FALSE
         ORDER BY p.product_id`,
        [includeHidden]
    );

    const [variants] = await pool.query(
        `SELECT variant_id, product_id, size, color, stock_quantity
         FROM PRODUCT_VARIANT
         ORDER BY product_id, ${SIZE_ORDER}, color`
    );

    return products.map((p) => {
        // This product's sizes only
        const ownVariants = variants
            .filter((v) => {
                return v.product_id === p.product_id;
            })
            .map((v) => {
                return { variantId: v.variant_id, size: v.size, color: v.color, stock: v.stock_quantity };
            });

        const totalStock = ownVariants.reduce((sum, v) => {
            return sum + v.stock;
        }, 0);

        return {
            productId: p.product_id,
            name: p.product_name,
            description: p.prod_description,
            price: money(p.base_price),
            imageUrl: p.image_url,
            isHidden: Boolean(p.is_hidden),
            categoryId: p.category_id,
            category: p.category_name,
            totalStock: totalStock,
            variants: ownVariants
        };
    });
}

// Hide a product from the shop, or show it again (it stays in the database)
export async function setProductHidden(productId, isHidden) {
    const id = checkId(productId, 'Product ID');
    const [result] = await pool.query(
        'UPDATE PRODUCT SET is_hidden = ? WHERE product_id = ?',
        [Boolean(isHidden), id]
    );
    if (result.affectedRows === 0) {
        throw new Error(`PRODUCT ID ${id} not found.`);
    }
    return { productId: id, isHidden: Boolean(isHidden) };
}

// Change a product's picture
export async function setProductImage(productId, imageUrl) {
    const id = checkId(productId, 'Product ID');
    const image = checkImage(imageUrl);
    const [result] = await pool.query(
        'UPDATE PRODUCT SET image_url = ? WHERE product_id = ?',
        [image, id]
    );
    if (result.affectedRows === 0) {
        throw new Error(`PRODUCT ID ${id} not found.`);
    }
    return { productId: id, imageUrl: image };
}

// Admin "Delete permanently": removes a product and all its sizes from the
// database. Products that were already ordered are NOT deleted — ORDER_ITEM
// still points to their sizes, so deleting them would break order history
// (and the foreign key would reject it anyway, error 1451). Hide those instead.
export async function deleteProduct(productId) {
    const id = checkId(productId, 'Product ID');

    return inTransaction(null, async (c) => {
        // Lock the product so nobody orders it while we delete it
        const product = await getRowFromTable('PRODUCT', id, c, true);

        const [[used]] = await c.query(
            `SELECT COUNT(*) AS orderLines, COUNT(DISTINCT oi.order_id) AS orders
             FROM ORDER_ITEM oi
             JOIN PRODUCT_VARIANT v ON v.variant_id = oi.variant_id
             WHERE v.product_id = ?`,
            [id]
        );
        if (used.orderLines > 0) {
            throw new Error(`"${product.product_name}" is still in ${used.orders} order(s), so it can't be deleted. Hide it from the shop, or delete those orders first.`);
        }

        // Children first (PRODUCT_VARIANT), then the parent (PRODUCT)
        const [sizes] = await c.query('DELETE FROM PRODUCT_VARIANT WHERE product_id = ?', [id]);
        await c.query('DELETE FROM PRODUCT WHERE product_id = ?', [id]);

        return { productId: id, name: product.product_name, sizesDeleted: sizes.affectedRows };
    });
}

// Admin "Delete order": removes an order and every row that belongs to it.
//   Pending / Confirmed  -> stock goes back first (the items never left)
//   Shipped              -> refused, the rider has it; finish or wait first
//   Completed / Cancelled -> just deleted (Cancelled already put stock back)
// Children first (ORDER_ITEM, PAYMENT, SHIPMENT), then CUSTOMER_ORDER.
export async function deleteOrder(orderId) {
    const id = checkId(orderId, 'Order ID');

    return inTransaction(null, async (c) => {
        const order = await getRowFromTable('CUSTOMER_ORDER', id, c, true);

        if (order.order_status === 'Shipped') {
            throw new Error(`Order ${id} is out for delivery, so it can't be deleted right now.`);
        }

        const [items] = await c.query('SELECT variant_id, quantity FROM ORDER_ITEM WHERE order_id = ? ORDER BY variant_id', [id]);
        let restocked = false;
        if (order.order_status === 'Pending' || order.order_status === 'Confirmed') {
            for (const item of items) {
                await addStock(item.variant_id, item.quantity, c);
            }
            restocked = true;
        }

        const [lines] = await c.query('DELETE FROM ORDER_ITEM WHERE order_id = ?', [id]);
        await c.query('DELETE FROM PAYMENT WHERE order_id = ?', [id]);
        await c.query('DELETE FROM SHIPMENT WHERE order_id = ?', [id]);
        await c.query('DELETE FROM CUSTOMER_ORDER WHERE order_id = ?', [id]);

        return { orderId: id, previousStatus: order.order_status, itemsDeleted: lines.affectedRows, restocked: restocked };
    });
}

// Admin "Add product": category (new or existing) + product + sizes + image,
// all in ONE transaction so a failure halfway leaves nothing behind.
export async function createProduct({ categoryName, name, price, description, imageUrl, color, stockBySize }) {
    if (typeof categoryName !== 'string' || !categoryName.trim()) {
        throw new Error('Category is required.');
    }

    // Only make sizes the admin filled in
    const variants = Object.entries(stockBySize || {})
        .filter(([, stock]) => {
            return stock !== '' && stock != null;
        })
        .map(([size, stock]) => {
            return { size: size, color: color, stockQuantity: Number(stock) };
        });

    const image = checkImage(imageUrl);

    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();

        // Find the category by name, or create it
        const [[existing]] = await conn.query(
            'SELECT category_id FROM CATEGORY WHERE category_name = ?',
            [categoryName.trim()]
        );
        let categoryId;
        if (existing) {
            categoryId = existing.category_id;
        } else {
            categoryId = (await addCategory(categoryName, conn)).categoryId;
        }

        // Passing conn makes addProduct run inside this transaction
        const product = await addProduct(categoryId, name, price, description || null, variants, conn);
        await conn.query(
            'UPDATE PRODUCT SET image_url = ? WHERE product_id = ?',
            [image, product.productId]
        );

        await conn.commit();
        return { ...product, imageUrl: image, isHidden: false };
    } catch (err) {
        await conn.rollback();
        throw err;
    } finally {
        conn.release();
    }
}

// Stops customers from ordering hidden products or sizes that don't exist
export async function checkOrderable(variantIds) {
    if (variantIds.length === 0) {
        return;
    }
    const [rows] = await pool.query(
        `SELECT v.variant_id
         FROM PRODUCT_VARIANT v
         JOIN PRODUCT p ON p.product_id = v.product_id
         WHERE v.variant_id IN (?) AND p.is_hidden = FALSE`,
        [variantIds]
    );
    const allowed = rows.map((r) => {
        return r.variant_id;
    });
    const blocked = variantIds.filter((id) => {
        return !allowed.includes(Number(id));
    });
    if (blocked.length > 0) {
        throw new Error('Some items in your bag are no longer available. Please remove them and try again.');
    }
}

// Orders for the admin page, with customer, items and totals.
// status = 'Pending', 'Shipped', ... or 'All'
export async function listOrders(status = 'Pending') {
    let filter = null;   // null = every order
    if (ORDER_STATUSES.includes(status)) {
        filter = status;
    }

    const [orders] = await pool.query(
        `SELECT o.order_id, o.order_date, o.order_status, o.recipient_name, o.shipping_address,
                o.delivery_phone, o.shipping_fee, c.full_name, c.contact_number, pay.payment_status
         FROM CUSTOMER_ORDER o
         JOIN CUSTOMER c ON c.customer_id = o.customer_id
         LEFT JOIN PAYMENT pay ON pay.order_id = o.order_id
         WHERE ? IS NULL OR o.order_status = ?
         ORDER BY o.order_date DESC, o.order_id DESC`,
        [filter, filter]
    );
    if (orders.length === 0) {
        return [];
    }

    const orderIds = orders.map((o) => {
        return o.order_id;
    });
    const [items] = await pool.query(
        `SELECT oi.order_id, p.product_name, v.size, v.color, oi.quantity, oi.unit_price
         FROM ORDER_ITEM oi
         JOIN PRODUCT_VARIANT v ON v.variant_id = oi.variant_id
         JOIN PRODUCT p ON p.product_id = v.product_id
         WHERE oi.order_id IN (?)
         ORDER BY oi.order_id, p.product_name`,
        [orderIds]
    );

    return orders.map((o) => {
        const own = items.filter((i) => {
            return i.order_id === o.order_id;
        });

        // Add up in centavos so totals never get rounding errors
        let itemsCents = 0;
        let totalQuantity = 0;
        own.forEach((i) => {
            itemsCents += Math.round(Number(i.unit_price) * 100) * i.quantity;
            totalQuantity += i.quantity;
        });
        const feeCents = Math.round(Number(o.shipping_fee) * 100);

        return {
            orderId: o.order_id,
            orderDate: o.order_date,
            status: o.order_status,
            paymentStatus: o.payment_status,
            customerName: o.full_name,
            customerContact: o.contact_number,
            recipientName: o.recipient_name,
            shippingAddress: o.shipping_address,
            deliveryPhone: o.delivery_phone,
            items: own.map((i) => {
                return {
                    name: i.product_name,
                    size: i.size,
                    color: i.color,
                    quantity: i.quantity,
                    unitPrice: money(i.unit_price)
                };
            }),
            totalQuantity: totalQuantity,
            shippingFee: feeCents / 100,
            total: (itemsCents + feeCents) / 100
        };
    });
}

// Admin status dropdown. Orders only move FORWARD:
//   Pending → Confirmed → Shipped → Completed   (or Cancelled from Pending/Confirmed)
// Every step calls the PART 4 functions, so stock, PAYMENT and SHIPMENT
// stay correct. All steps share ONE transaction: if one fails, nothing changes.
export async function updateOrderStatus(orderId, newStatus) {
    if (!ORDER_STATUSES.includes(newStatus)) {
        throw new Error(`Status must be one of: ${ORDER_STATUSES.join(', ')}.`);
    }

    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();
        const order = await getRowFromTable('CUSTOMER_ORDER', orderId, conn, true);
        const current = order.order_status;

        if (current === newStatus) {
            throw new Error(`Order ${order.order_id} is already ${current}.`);
        }
        if (current === 'Completed' || current === 'Cancelled') {
            throw new Error(`Order ${order.order_id} is ${current} and can no longer change.`);
        }

        if (newStatus === 'Cancelled') {
            await cancelOrder(order.order_id, conn);   // also puts the stock back
        } else {
            const from = ORDER_FLOW.indexOf(current);
            const to = ORDER_FLOW.indexOf(newStatus);
            if (to < from) {
                throw new Error(`Order ${order.order_id} can't go back from ${current} to ${newStatus}.`);
            }

            // Run every step between the current status and the new one
            for (let step = from + 1; step <= to; step++) {
                if (ORDER_FLOW[step] === 'Confirmed') {
                    await confirmOrder(order.order_id, conn);
                }
                if (ORDER_FLOW[step] === 'Shipped') {
                    await shipWithRider(order.order_id, conn);
                }
                if (ORDER_FLOW[step] === 'Completed') {
                    // Cash on delivery: the rider collects the full amount due
                    const details = await getOrderDetails(order.order_id, conn);
                    await completeDelivery(order.order_id, details.amountDue, new Date(), conn);
                }
            }
        }

        await conn.commit();
        return { orderId: order.order_id, previousStatus: current, orderStatus: newStatus };
    } catch (err) {
        await conn.rollback();
        throw err;
    } finally {
        conn.release();
    }
}

// Shipping needs a rider: use the one already assigned,
// otherwise the first rider in DELIVERY_PERSONNEL
async function shipWithRider(orderId, conn) {
    const [[shipment]] = await conn.query(
        'SELECT delivery_id FROM SHIPMENT WHERE order_id = ?',
        [orderId]
    );
    if (shipment && shipment.delivery_id != null) {
        return shipOrder(orderId, null, conn);
    }

    const [[rider]] = await conn.query(
        'SELECT delivery_id FROM DELIVERY_PERSONNEL ORDER BY delivery_id LIMIT 1'
    );
    if (!rider) {
        throw new Error('No delivery rider in the database yet. Add one to DELIVERY_PERSONNEL before shipping.');
    }
    return shipOrder(orderId, rider.delivery_id, conn);
}

// Numbers for the admin Overview cards
export async function getSummary() {
    const [[counts]] = await pool.query(
        `SELECT
            (SELECT COUNT(*) FROM CUSTOMER) AS customers,
            (SELECT COUNT(*) FROM PRODUCT) AS products,
            (SELECT COUNT(*) FROM PRODUCT WHERE is_hidden = TRUE) AS hiddenProducts,
            (SELECT COALESCE(SUM(stock_quantity), 0) FROM PRODUCT_VARIANT) AS unitsInStock`
    );
    const [byStatus] = await pool.query(
        'SELECT order_status, COUNT(*) AS n FROM CUSTOMER_ORDER GROUP BY order_status'
    );

    // Start every status at 0, then fill in the real counts
    const orders = {};
    ORDER_STATUSES.forEach((status) => {
        orders[status] = 0;
    });
    byStatus.forEach((row) => {
        orders[row.order_status] = row.n;
    });

    return {
        customers: Number(counts.customers),
        products: Number(counts.products),
        hiddenProducts: Number(counts.hiddenProducts),
        unitsInStock: Number(counts.unitsInStock),
        orders: orders
    };
}
