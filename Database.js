import sql from 'mysql2';
import dotenv from 'dotenv';
dotenv.config();

export const pool = sql.createPool({
    host: process.env.HOST,
    user: process.env.USER,
    password: process.env.PASSWORD,
    database: process.env.DATABASE,

}).promise();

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

function checkOptionalText(value, label) {
    if (value == null) {
        return null;
    }
    if (typeof value !== 'string') {
        throw new Error(`${label} must be text.`);
    }
    return value.trim() || null;
}

function checkPhone(value, label) {
    const clean = checkText(value, label, 20).replace(/[\s-]/g, '');
    if (!PHONE_PATTERN.test(clean)) {
        throw new Error(`${label} must be a valid phone number (7-15 digits, optional leading +).`);
    }
    return clean;
}

function checkId(value, label) {
    const id = Number(value);
    if (!Number.isInteger(id) || id <= 0) {
        throw new Error(`${label} must be a positive integer.`);
    }
    return id;
}

function checkInt(value, label, min) {
    const n = Number(value);
    if (value === null || value === '' || !Number.isInteger(n) || n < min) {
        throw new Error(`${label} must be an integer of at least ${min}.`);
    }
    return n;
}

function checkSize(value) {
    const clean = typeof value === 'string' ? value.trim().toUpperCase() : '';
    if (!ALLOWED_SIZES.includes(clean)) {
        throw new Error(`Invalid size "${value}". Allowed sizes: ${ALLOWED_SIZES.join(', ')}`);
    }
    return clean;
}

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

const toPesos = (cents) => cents / 100;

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
    cleanItems.sort((a, b) => a.variantId - b.variantId);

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
            restockedItems: items.map((i) => ({ variantId: i.variant_id, quantity: i.quantity }))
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