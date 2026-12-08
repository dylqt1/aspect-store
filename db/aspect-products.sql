-- =====================================================================
-- db/aspect-products.sql — the products from aspectofficial.com
-- Taken from the live site's shop + product pages:
--   Collection "Drop 01" — 3 tees, ₱570 each, sizes S, M, L, XL, 2XL (all in stock)
-- Images point to LOCAL files saved by "npm run images" (images/products/).
--
-- Safe to run on an empty or an existing database, and safe to run again:
-- rows are only inserted if they don't exist yet.
-- Run db/SQLupdate.sql once first (it adds image_url + is_hidden).
-- =====================================================================
USE infoman_db;

-- 1. Category (the site calls it the "Drop 01" collection)
INSERT INTO CATEGORY (category_name)
SELECT 'Drop 01' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM CATEGORY WHERE category_name = 'Drop 01');

-- 2. Products — names and prices exactly as on the site.
--    (The site has no written descriptions, so each uses its tagline from the site's home page.)
INSERT INTO PRODUCT (category_id, product_name, prod_description, base_price, image_url)
SELECT c.category_id, t.product_name, t.prod_description, 570.00, t.image_url
FROM CATEGORY c
JOIN (
    SELECT 'Aspect - See the World' AS product_name,
           'You’ll never truly know what’s out there until you step out.' AS prod_description,
           'images/products/see-the-world-both.png' AS image_url
    UNION ALL
    SELECT 'Aspect - Shift Focus',
           'Different angle, same hustle.',
           'images/products/shift-focus-both.png'
    UNION ALL
    SELECT 'Aspect - Live by Perspective',
           'Live by your own perspective. Est. 2025.',
           'images/products/live-by-perspective-both.png'
) AS t
WHERE c.category_name = 'Drop 01'
  AND NOT EXISTS (SELECT 1 FROM PRODUCT p WHERE p.product_name = t.product_name);

-- 3. Sizes. The site sells S, M, L, XL and 2XL; your size ENUM calls 2XL "XXL".
--    The site doesn't show stock numbers, so each size starts at 20 (change them on the admin page).
INSERT INTO PRODUCT_VARIANT (product_id, size, color, stock_quantity)
SELECT p.product_id, s.size, 'Black', 20
FROM PRODUCT p
CROSS JOIN (SELECT 'S' AS size UNION ALL SELECT 'M' UNION ALL SELECT 'L'
            UNION ALL SELECT 'XL' UNION ALL SELECT 'XXL') AS s
WHERE p.product_name IN ('Aspect - See the World', 'Aspect - Shift Focus', 'Aspect - Live by Perspective')
  AND NOT EXISTS (SELECT 1 FROM PRODUCT_VARIANT v
                  WHERE v.product_id = p.product_id AND v.size = s.size AND v.color = 'Black');

-- 4. Make sure the images use the local files (in case these products already existed)
UPDATE PRODUCT SET image_url = 'images/products/see-the-world-both.png'       WHERE product_name = 'Aspect - See the World';
UPDATE PRODUCT SET image_url = 'images/products/shift-focus-both.png'         WHERE product_name = 'Aspect - Shift Focus';
UPDATE PRODUCT SET image_url = 'images/products/live-by-perspective-both.png' WHERE product_name = 'Aspect - Live by Perspective';

-- 5. A delivery rider, so orders can be moved to "Shipped" on the admin page
INSERT INTO DELIVERY_PERSONNEL (delivery_name, contact_number)
SELECT 'Rider One', '+639170000001' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM DELIVERY_PERSONNEL);

-- 6. Image folder was renamed from assets/images/ to images/
--    (fixes any product an admin added with the old path)
UPDATE PRODUCT SET image_url = REPLACE(image_url, 'assets/images/', 'images/')
WHERE image_url LIKE 'assets/images/%';

-- 7. Check
SELECT p.product_id, p.product_name, c.category_name, p.base_price, p.image_url,
       (SELECT SUM(stock_quantity) FROM PRODUCT_VARIANT v WHERE v.product_id = p.product_id) AS stock
FROM PRODUCT p JOIN CATEGORY c ON c.category_id = p.category_id
ORDER BY p.product_id;
