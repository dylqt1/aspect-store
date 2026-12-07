-- =====================================================================
-- db/SQLupdate.sql — run ONCE on your database (after SQLsetup.sql)
-- Adds the two columns the website needs. Existing rows are kept.
--   image_url : picture path shown on the shop page
--   is_hidden : "soft hide" — TRUE hides a product from customers
-- If you already ran this before you'll get "Duplicate column name" — that's fine.
-- =====================================================================
USE infoman_db;

ALTER TABLE PRODUCT
    ADD COLUMN image_url VARCHAR(255) NULL,
    ADD COLUMN is_hidden BOOLEAN NOT NULL DEFAULT FALSE;
