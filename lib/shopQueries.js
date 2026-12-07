// =====================================================================
// shopQueries.js
// Extra database functions the website needs. Database.js is NOT
// changed — we import its pool and reuse its add/update functions.
//
//   listProducts       products + their size variants (for shop & admin)
//   setProductHidden   soft hide / show a product
//   setProductImage    change a product's picture
//   createProduct      add a product, its sizes and its image in one go
//   checkOrderable     make sure customers only order visible products
//   listOrders         orders with customer, items and totals (admin)
//   updateOrderStatus  move an order to a new status (admin dropdown)
//   getSummary         small counts for the admin dashboard
// =====================================================================
import {
    pool, addCategory, addProduct, getRowFromTable, getOrderDetails,
    confirmOrder, shipOrder, completeDelivery, cancelOrder
} from './Database.js';

const SIZE_ORDER = "FIELD(size, 'S', 'M', 'L', 'XL', 'XXL')";

// DECIMAL columns come back from MySQL as strings, so convert to numbers
const money = (value) => Math.round(Number(value) * 100) / 100;

// ---------------------------------------------------------------------
// Products
// ---------------------------------------------------------------------
export async function listProducts({ includeHidden = false } = {}) {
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

    // Attach each product's variants to it
    return products.map((p) => {
        const ownVariants = variants
            .filter((v) => v.product_id === p.product_id)
            .map((v) => ({ variantId: v.variant_id, size: v.size, color: v.color, stock: v.stock_quantity }));

        return {
            productId: p.product_id,
            name: p.product_name,
            description: p.prod_description,
            price: money(p.base_price),
            imageUrl: p.image_url,
            isHidden: Boolean(p.is_hidden),
            categoryId: p.category_id,
            category: p.category_name,
            totalStock: ownVariants.reduce((sum, v) => sum + v.stock, 0),
            variants: ownVariants
        };
    });
}

export async function setProductHidden(productId, isHidden) {
    const id = Number(productId);
    if (!Number.isInteger(id) || id <= 0) {
        throw new Error('Product ID must be a positive integer.');
    }
    const [result] = await pool.query(
        'UPDATE PRODUCT SET is_hidden = ? WHERE product_id = ?',
        [Boolean(isHidden), id]
    );
    if (result.affectedRows === 0) {
        throw new Error(`PRODUCT ID ${id} not found.`);
    }
    return { productId: id, isHidden: Boolean(isHidden) };
}

export async function setProductImage(productId, imageUrl) {
    const id = Number(productId);
    if (!Number.isInteger(id) || id <= 0) {
        throw new Error('Product ID must be a positive integer.');
    }
    const image = typeof imageUrl === 'string' && imageUrl.trim() ? imageUrl.trim() : null;  // blank = no picture
    if (image && image.length > 255) {
        throw new Error('Image URL must be at most 255 characters.');
    }
    const [result] = await pool.query('UPDATE PRODUCT SET image_url = ? WHERE product_id = ?', [image, id]);
    if (result.affectedRows === 0) {
        throw new Error(`PRODUCT ID ${id} not found.`);
    }
    return { productId: id, imageUrl: image };
}

// Adds category (if new) + product + variants + image inside ONE transaction,
// so a failure halfway leaves nothing behind.
export async function createProduct({ categoryName, name, price, description, imageUrl, color, stockBySize }) {
    if (typeof categoryName !== 'string' || !categoryName.trim()) {
        throw new Error('Category is required.');
    }
    // Only create variants for sizes the admin filled in
    const variants = Object.entries(stockBySize || {})
        .filter(([, stock]) => stock !== '' && stock != null)
        .map(([size, stock]) => ({ size, color, stockQuantity: Number(stock) }));

    const image = typeof imageUrl === 'string' && imageUrl.trim() ? imageUrl.trim() : null;
    if (image && image.length > 255) {
        throw new Error('Image URL must be at most 255 characters.');
    }

    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();

        // Find the category by name, or create it
        const [[existing]] = await conn.query(
            'SELECT category_id FROM CATEGORY WHERE category_name = ?',
            [categoryName.trim()]
        );
        const categoryId = existing
            ? existing.category_id
            : (await addCategory(categoryName, conn)).categoryId;

        // Passing conn makes Database.js run inside our transaction
        const product = await addProduct(categoryId, name, price, description || null, variants, conn);

        await conn.query('UPDATE PRODUCT SET image_url = ? WHERE product_id = ?', [image, product.productId]);

        await conn.commit();
        return { ...product, imageUrl: image, isHidden: false };
    } catch (err) {
        await conn.rollback();
        throw err;
    } finally {
        conn.release();
    }
}

// Rejects orders that include a hidden product or an unknown variant
export async function checkOrderable(variantIds) {
    if (variantIds.length === 0) return;
    const [rows] = await pool.query(
        `SELECT v.variant_id
         FROM PRODUCT_VARIANT v
         JOIN PRODUCT p ON p.product_id = v.product_id
         WHERE v.variant_id IN (?) AND p.is_hidden = FALSE`,
        [variantIds]
    );
    const allowed = new Set(rows.map((r) => r.variant_id));
    const blocked = variantIds.filter((id) => !allowed.has(Number(id)));
    if (blocked.length > 0) {
        throw new Error('Some items in your bag are no longer available. Please remove them and try again.');
    }
}

// ---------------------------------------------------------------------
// Orders (admin)
// ---------------------------------------------------------------------
const ORDER_STATUSES = ['Pending', 'Confirmed', 'Shipped', 'Completed', 'Cancelled'];

export async function listOrders(status = 'Pending') {
    const filter = ORDER_STATUSES.includes(status) ? status : null; // null = all orders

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
    if (orders.length === 0) return [];

    const [items] = await pool.query(
        `SELECT oi.order_id, p.product_name, v.size, v.color, oi.quantity, oi.unit_price
         FROM ORDER_ITEM oi
         JOIN PRODUCT_VARIANT v ON v.variant_id = oi.variant_id
         JOIN PRODUCT p ON p.product_id = v.product_id
         WHERE oi.order_id IN (?)
         ORDER BY oi.order_id, p.product_name`,
        [orders.map((o) => o.order_id)]
    );

    return orders.map((o) => {
        const own = items.filter((i) => i.order_id === o.order_id);
        // Work in centavos so totals never get rounding errors
        const itemsCents = own.reduce((sum, i) => sum + Math.round(Number(i.unit_price) * 100) * i.quantity, 0);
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
            items: own.map((i) => ({
                name: i.product_name, size: i.size, color: i.color,
                quantity: i.quantity, unitPrice: money(i.unit_price)
            })),
            totalQuantity: own.reduce((sum, i) => sum + i.quantity, 0),
            shippingFee: feeCents / 100,
            total: (itemsCents + feeCents) / 100
        };
    });
}

// ---------------------------------------------------------------------
// Change an order's status from the admin dropdown.
// Orders can only move FORWARD:  Pending → Confirmed → Shipped → Completed
// (or to Cancelled from Pending/Confirmed). Instead of a plain UPDATE we
// call the Database.js functions for every step, so stock, PAYMENT and
// SHIPMENT rows stay correct. All steps run in ONE transaction: if any
// step fails, nothing changes.
// ---------------------------------------------------------------------
const FLOW = ['Pending', 'Confirmed', 'Shipped', 'Completed'];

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
            await cancelOrder(order.order_id, conn);            // also puts the stock back
        } else {
            const from = FLOW.indexOf(current);
            const to = FLOW.indexOf(newStatus);
            if (to < from) {
                throw new Error(`Order ${order.order_id} can't go back from ${current} to ${newStatus}.`);
            }
            // Run each step between the current and the new status
            for (let step = from + 1; step <= to; step++) {
                if (FLOW[step] === 'Confirmed') await confirmOrder(order.order_id, conn);
                if (FLOW[step] === 'Shipped') await shipWithRider(order.order_id, conn);
                if (FLOW[step] === 'Completed') {
                    // COD: the rider collects the full amount due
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

// Shipping needs a delivery person. Use the one already assigned,
// otherwise the first rider in DELIVERY_PERSONNEL.
async function shipWithRider(orderId, conn) {
    const [[shipment]] = await conn.query('SELECT delivery_id FROM SHIPMENT WHERE order_id = ?', [orderId]);
    if (shipment && shipment.delivery_id != null) {
        return shipOrder(orderId, null, conn);
    }
    const [[rider]] = await conn.query('SELECT delivery_id FROM DELIVERY_PERSONNEL ORDER BY delivery_id LIMIT 1');
    if (!rider) {
        throw new Error('No delivery rider in the database yet. Add one to DELIVERY_PERSONNEL before shipping.');
    }
    return shipOrder(orderId, rider.delivery_id, conn);
}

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

    const orders = Object.fromEntries(ORDER_STATUSES.map((s) => [s, 0]));
    byStatus.forEach((row) => { orders[row.order_status] = row.n; });

    return {
        customers: Number(counts.customers),
        products: Number(counts.products),
        hiddenProducts: Number(counts.hiddenProducts),
        unitsInStock: Number(counts.unitsInStock),
        orders
    };
}
