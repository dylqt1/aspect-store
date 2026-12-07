// =====================================================================
// scripts/download-images.js — run ONCE:   npm run images
// Saves EVERY image used on aspectofficial.com into assets/images/, so
// the website only uses LOCAL files (no links to the original site).
// List collected from every page: /, /shop, /collections/drop-01,
// /cart and the 3 product pages. Needs Node 18+ (built-in fetch).
// =====================================================================
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const UPLOADS = 'https://aspect-clothing-official-10bd801.ingress-haven.ewp.live/wp-content/uploads/2026/10/';
const SITE = 'https://www.aspectofficial.com/images/';

// [ where to save it (inside the project) , original address on the website ]
const IMAGES = [
    // ---- Product photos (from the 3 product pages) ----
    ['assets/images/products/see-the-world-both.png',        UPLOADS + 'SeeTheWorld-backtoback.png'],
    ['assets/images/products/see-the-world-front.png',       UPLOADS + 'SeeTheWorld-Front.png'],
    ['assets/images/products/see-the-world-design.png',      UPLOADS + 'SeeTheWorld.png'],
    ['assets/images/products/see-the-world-photo.jpg',       UPLOADS + 'seetheworld_1.jpg'],
    ['assets/images/products/shift-focus-both.png',          UPLOADS + 'ShiftFocus-backtoback.png'],
    ['assets/images/products/shift-focus-front.png',         UPLOADS + 'ShiftFocus-Front.png'],
    ['assets/images/products/shift-focus-back.png',          UPLOADS + 'ShiftFocus-Back.png'],
    ['assets/images/products/live-by-perspective-both.png',  UPLOADS + 'LiveByPerspective-backtoback.png'],
    ['assets/images/products/live-by-perspective-front.png', UPLOADS + 'LiveByPerspective-Front.png'],
    ['assets/images/products/live-by-perspective-back.png',  UPLOADS + 'LiveByPerspective-Back.png'],

    // ---- Lookbook photos (home page) ----
    ['assets/images/lookbook/lookbook-1.jpg', SITE + 'person_1.jpg'],
    ['assets/images/lookbook/lookbook-2.jpg', SITE + 'person_2.jpg'],
    ['assets/images/lookbook/lookbook-3.jpg', SITE + 'person_3.jpg'],
    ['assets/images/lookbook/lookbook-4.jpg', SITE + 'person_4.jpg'],
    ['assets/images/lookbook/lookbook-5.jpg', SITE + 'person_5.jpg'],
    ['assets/images/lookbook/lookbook-6.jpg', SITE + 'person_6.jpg'],

    // ---- Home page hero background (the original site loads it from Unsplash) ----
    ['assets/images/hero.jpg', 'https://images.unsplash.com/photo-1523398002811-999ca8dec234?auto=format&fit=crop&w=2000&q=80']
];

let failed = 0;
for (const [saveAs, url] of IMAGES) {
    const target = path.join(ROOT, saveAs);
    try {
        const response = await fetch(url);
        if (!response.ok) throw new Error('HTTP ' + response.status);
        const bytes = Buffer.from(await response.arrayBuffer());
        await fs.mkdir(path.dirname(target), { recursive: true });
        await fs.writeFile(target, bytes);
        console.log(`✓ ${saveAs}  (${Math.round(bytes.length / 1024)} KB)`);
    } catch (err) {
        failed++;
        console.log(`✗ ${saveAs}  — ${err.message}`);
    }
}

console.log(failed === 0
    ? `\nAll ${IMAGES.length} images saved in assets/images/. Start the site with: npm start`
    : `\n${failed} image(s) failed. Check your internet connection and run "npm run images" again.`);
