CREATE DATABASE IF NOT EXISTS infoman_db;
USE infoman_db;

CREATE TABLE CUSTOMER (
    customer_id INT AUTO_INCREMENT PRIMARY KEY,
    full_name VARCHAR(100) NOT NULL,
    contact_number VARCHAR(20) NOT NULL,

    CONSTRAINT chk_customer_name_nonblank CHECK (TRIM(full_name) <> '')
);

CREATE TABLE CATEGORY (
    category_id INT AUTO_INCREMENT PRIMARY KEY,
    category_name VARCHAR(100) NOT NULL UNIQUE,

    CONSTRAINT chk_category_name_nonblank CHECK (TRIM(category_name) <> '')
);

CREATE TABLE PRODUCT (
    product_id INT AUTO_INCREMENT PRIMARY KEY,
    category_id INT NOT NULL,
    product_name VARCHAR(100) NOT NULL,
    prod_description TEXT NULL,
    base_price DECIMAL(10, 2) NOT NULL,

    FOREIGN KEY (category_id) REFERENCES CATEGORY(category_id),
    CONSTRAINT chk_product_name_nonblank CHECK (TRIM(product_name) <> ''),
    CONSTRAINT chk_base_price_0 CHECK (base_price > 0)
);

CREATE TABLE PRODUCT_VARIANT (
    variant_id INT AUTO_INCREMENT PRIMARY KEY,
    product_id INT NOT NULL,
    size ENUM('S', 'M', 'L', 'XL', 'XXL') NOT NULL,
    color VARCHAR(30) NOT NULL,
    stock_quantity INT NOT NULL DEFAULT 0,

    UNIQUE (product_id, size, color),
    FOREIGN KEY (product_id) REFERENCES PRODUCT(product_id),
    CONSTRAINT chk_variant_color_nonblank CHECK (TRIM(color) <> ''),
    CONSTRAINT chk_prodvariant_stock_0 CHECK (stock_quantity >= 0)
);

CREATE TABLE DELIVERY_PERSONNEL (
    delivery_id INT AUTO_INCREMENT PRIMARY KEY,
    delivery_name VARCHAR(100) NOT NULL,
    contact_number VARCHAR(20) NOT NULL,

    CONSTRAINT chk_delivery_name_nonblank CHECK (TRIM(delivery_name) <> '')
);

CREATE TABLE CUSTOMER_ORDER (
    order_id INT AUTO_INCREMENT PRIMARY KEY,
    customer_id INT NOT NULL,
    order_date DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    recipient_name VARCHAR(100) NOT NULL,
    shipping_address VARCHAR(255) NOT NULL,
    delivery_phone VARCHAR(20) NOT NULL,
    shipping_fee DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
    order_status ENUM('Pending', 'Confirmed', 'Shipped', 'Completed', 'Cancelled') NOT NULL DEFAULT 'Pending',

    FOREIGN KEY (customer_id) REFERENCES CUSTOMER(customer_id),
    CONSTRAINT chk_order_recipient_nonblank CHECK (TRIM(recipient_name) <> ''),
    CONSTRAINT chk_order_address_nonblank CHECK (TRIM(shipping_address) <> ''),
    CONSTRAINT chk_order_shipping_fee_0 CHECK (shipping_fee >= 0)
);

CREATE TABLE ORDER_ITEM (
    order_id INT NOT NULL,
    variant_id INT NOT NULL,
    quantity INT NOT NULL,
    unit_price DECIMAL(10, 2) NOT NULL,

    PRIMARY KEY (order_id, variant_id),
    FOREIGN KEY (order_id) REFERENCES CUSTOMER_ORDER(order_id),
    FOREIGN KEY (variant_id) REFERENCES PRODUCT_VARIANT(variant_id),
    CONSTRAINT chk_order_item_qty_0 CHECK (quantity > 0),
    CONSTRAINT chk_order_item_price_0 CHECK (unit_price > 0)
);

CREATE TABLE PAYMENT (
    payment_id INT AUTO_INCREMENT PRIMARY KEY,
    order_id INT NOT NULL UNIQUE,
    payment_method ENUM('COD') NOT NULL DEFAULT 'COD',
    payment_status ENUM('Pending', 'Paid', 'Cancelled') NOT NULL DEFAULT 'Pending',
    collected_amount DECIMAL(12, 2) NULL,
    paid_at DATETIME NULL,

    FOREIGN KEY (order_id) REFERENCES CUSTOMER_ORDER(order_id),
    CONSTRAINT chk_payment_status_amount CHECK (
        (payment_status IN ('Pending', 'Cancelled') AND collected_amount IS NULL AND paid_at IS NULL)
        OR (payment_status = 'Paid' AND collected_amount > 0 AND paid_at IS NOT NULL)
    )
);

CREATE TABLE SHIPMENT (
    shipment_id INT AUTO_INCREMENT PRIMARY KEY,
    order_id INT NOT NULL UNIQUE,
    delivery_id INT NULL,
    shipment_status ENUM('Preparing', 'In Transit', 'Delivered', 'Cancelled') NOT NULL DEFAULT 'Preparing',

    FOREIGN KEY (order_id) REFERENCES CUSTOMER_ORDER(order_id),
    FOREIGN KEY (delivery_id) REFERENCES DELIVERY_PERSONNEL(delivery_id)
);


SELECT * FROM CUSTOMER;
SELECT * FROM CATEGORY;
SELECT * FROM PRODUCT;
SELECT * FROM PRODUCT_VARIANT;
SELECT * FROM DELIVERY_PERSONNEL;
SELECT * FROM CUSTOMER_ORDER;
SELECT * FROM ORDER_ITEM;
SELECT * FROM PAYMENT;
SELECT * FROM SHIPMENT;