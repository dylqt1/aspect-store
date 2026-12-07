/* =====================================================================
   ASPECT — js/app.js
   Shared by every page. Like the reference repo, each page says which
   page it is with <body data-page="...">, and the bottom of this file
   runs only that page's code.

     1. Session + fetch helpers   (login token, apiRequest, header links)
     2. Mobile menu
     3. Bag (localStorage) + bag dialog
     4. Contact form validation
     5. Shop / Home   → initShop()      GET  /api/products
     6. Checkout      → initCheckout()  POST /api/orders
     7. Start the right code for this page
   js/admin.js has the login page + admin page code.
   ===================================================================== */

/* ---------- 1. SESSION + FETCH HELPERS ---------------------------------- */
const SESSION_KEY = 'aspectSession';

/* ---------- Session (sessionStorage = cleared when the tab closes) ---------- */
function getSession() {
  return JSON.parse(sessionStorage.getItem(SESSION_KEY)) || null;   // { token, username, role }
}

function saveSession(session) {
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

function clearSession() {
  sessionStorage.removeItem(SESSION_KEY);
}

/* ---------- fetch() wrapper -------------------------------------------
   Example: const products = await apiRequest('/api/products');
            await apiRequest('/api/orders', 'POST', { ...order });
   - sends JSON
   - adds the login token so the server knows who we are
   - throws an Error with the server's message if something went wrong   */
async function apiRequest(url, method = 'GET', body = null) {
  const options = { method: method, headers: {} };
  const session = getSession();

  if (session) options.headers['Authorization'] = 'Bearer ' + session.token;
  if (body !== null) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetch(url, options);
  } catch (networkError) {
    throw new Error('Cannot reach the store server. Is it running? (npm start)');
  }

  const data = await response.json().catch(function () { return {}; });

  if (response.status === 401) clearSession();   // token expired or server restarted
  if (!response.ok) throw new Error(data.error || 'Something went wrong (' + response.status + ').');
  return data;
}

/* ---------- Logout (used by every "Log out" button) ---------- */
async function logout() {
  try { await apiRequest('/api/logout', 'POST'); } catch (e) { /* ignore — we log out locally anyway */ }
  clearSession();
  window.location.href = 'login.html';
}

/* ---------- Header: Login/Logout link + role-only elements ---------- */
function updateHeaderForSession() {
  const session = getSession();
  const authLink = document.querySelector('.auth-link');

  if (authLink) {
    if (session) {
      authLink.textContent = 'Logout';
      authLink.setAttribute('href', '#');
      authLink.setAttribute('aria-label', 'Log out (' + session.username + ')');
      authLink.addEventListener('click', function (event) {
        event.preventDefault();
        logout();
      });
    }
  }

  // Anything with class "admin-only" / "customer-only" shows only for that role
  document.querySelectorAll('.admin-only').forEach(function (el) {
    el.hidden = !(session && session.role === 'admin');
  });
  document.querySelectorAll('.customer-only').forEach(function (el) {
    el.hidden = !(session && session.role === 'customer');
  });

  document.querySelectorAll('.logout-btn').forEach(function (btn) {
    btn.addEventListener('click', logout);
  });
}

/* ---------- Small helpers ---------- */
// The database size ENUM says "XXL"; the original site shows it as "2XL"
function sizeLabel(size) {
  return size === 'XXL' ? '2XL' : size;
}

function formatPeso(amount) {
  return '₱' + Number(amount).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// Product names come from the database (typed by the admin), so we escape
// them before putting them inside innerHTML. This stops HTML/script injection.
function escapeHTML(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/* ---------- 2. MOBILE MENU ------------------------------------------ */
const menuBtn = document.querySelector('.menu-btn');
const mainNav = document.querySelector('.main-nav');

if (menuBtn && mainNav) {
  menuBtn.addEventListener('click', function () {
    const isOpen = mainNav.classList.toggle('open');
    // aria-expanded tells screen readers whether the menu is open
    menuBtn.setAttribute('aria-expanded', isOpen);
    menuBtn.querySelector('.menu-text').textContent = isOpen ? 'Close' : 'Menu';
  });

  // Close the menu with the Escape key
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && mainNav.classList.contains('open')) {
      mainNav.classList.remove('open');
      menuBtn.setAttribute('aria-expanded', 'false');
      menuBtn.querySelector('.menu-text').textContent = 'Menu';
      menuBtn.focus();
    }
  });
}


/* ---------- 3. BAG --------------------------------------------------
   The bag is an array saved in localStorage, so it survives page changes.
   Each item remembers the database variant (product + size) it belongs to:
   { variantId: 3, name: "See the World Tee", size: "M", price: 570, qty: 2 }
   Prices here are only for display — the server uses the database price. */
const BAG_KEY = 'aspectBag';

function getBag() {
  // JSON.parse turns the saved text back into an array
  return JSON.parse(localStorage.getItem(BAG_KEY)) || [];
}

function saveBag(bag) {
  localStorage.setItem(BAG_KEY, JSON.stringify(bag));
  updateBagCount();
}

function getBagCount() {
  return getBag().reduce(function (total, item) { return total + item.qty; }, 0);
}

function updateBagCount() {
  const count = getBagCount();
  document.querySelectorAll('.bag-count').forEach(function (el) {
    el.textContent = count;
  });
  const bagButton = document.querySelector('.bag-btn');
  if (bagButton) bagButton.setAttribute('aria-label', 'Bag, ' + count + ' items');
}

// Short message at the bottom of the screen (role="status" = read aloud)
const toast = document.querySelector('.toast');
let toastTimer;
function showToast(message) {
  if (!toast) return;
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { toast.hidden = true; }, 2500);
}

// Adds one piece. If the same product + size is already in the bag, add to its quantity.
function addToBag(variantId, name, size, price, maxStock) {
  const bag = getBag();
  const existing = bag.find(function (item) { return item.variantId === variantId; });

  if (existing) {
    if (existing.qty >= maxStock) {
      showToast('Only ' + maxStock + ' left in size ' + size + '.');
      return;
    }
    existing.qty += 1;
  } else {
    bag.push({ variantId: variantId, name: name, size: size, price: price, qty: 1 });
  }

  saveBag(bag);
  showToast('Added to bag: ' + name + ' (' + size + ')');
}

// Bag dialog: list items, remove them, show the total
const bagDialog = document.querySelector('#bag-dialog');
const bagBtn = document.querySelector('.bag-btn');

function renderBag() {
  const bag = getBag();
  const list = bagDialog.querySelector('.bag-list');
  let sum = 0;

  list.innerHTML = '';
  bag.forEach(function (item, index) {
    sum += item.price * item.qty;
    const li = document.createElement('li');
    li.innerHTML =
      '<span><strong>' + escapeHTML(item.name) + '</strong><br>Size ' + escapeHTML(item.size) +
      ' · Qty ' + item.qty + ' · ' + formatPeso(item.price * item.qty) + '</span>' +
      '<button type="button" class="remove-btn" data-index="' + index + '">Remove' +
      '<span class="visually-hidden"> ' + escapeHTML(item.name) + '</span></button>';
    list.appendChild(li);
  });

  bagDialog.querySelector('.bag-empty').hidden = bag.length > 0;
  bagDialog.querySelector('.checkout-btn').hidden = bag.length === 0;
  bagDialog.querySelector('.bag-total-amount').textContent = formatPeso(sum);
}

if (bagDialog && bagBtn) {
  bagBtn.addEventListener('click', function () {
    renderBag();
    bagDialog.showModal();   // showModal() keeps focus inside and closes on Esc
  });

  bagDialog.addEventListener('click', function (event) {
    const removeButton = event.target.closest('.remove-btn');
    if (removeButton) {
      const bag = getBag();
      bag.splice(Number(removeButton.dataset.index), 1);
      saveBag(bag);
      renderBag();
      bagDialog.querySelector('.close-btn').focus();
    }
    if (event.target.closest('.close-btn')) bagDialog.close();
  });
}

updateBagCount();

/* ---------- 4. CONTACT FORM VALIDATION ------------------------------- */
const contactForm = document.querySelector('#contact-form');

// Shows or clears the error under one field. Returns true if valid.
function checkField(input, isValid, message) {
  const errorEl = document.querySelector('#' + input.id + '-error');
  if (isValid) {
    input.classList.remove('invalid');
    input.removeAttribute('aria-invalid');
    errorEl.textContent = '';
  } else {
    input.classList.add('invalid');
    input.setAttribute('aria-invalid', 'true');
    errorEl.textContent = message;
  }
  return isValid;
}

if (contactForm) {
  const nameInput = document.querySelector('#name');
  const emailInput = document.querySelector('#email');
  const phoneInput = document.querySelector('#phone');
  const topicInput = document.querySelector('#topic');
  const messageInput = document.querySelector('#message');
  const formMessage = document.querySelector('#form-message');

  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;   // something@something.something
  const phonePattern = /^(09|\+639)\d{9}$/;           // 09171234567 or +639171234567

  contactForm.addEventListener('submit', function (event) {
    event.preventDefault();   // stop the page from reloading

    const phone = phoneInput.value.replace(/[\s-]/g, '');   // ignore spaces and dashes

    // Check every field (the & makes sure ALL checks run, not just the first)
    const allValid =
      checkField(nameInput, nameInput.value.trim().length >= 2, 'Please enter your name.') &
      checkField(emailInput, emailPattern.test(emailInput.value.trim()), 'Please enter a valid email, like juan@example.com.') &
      checkField(phoneInput, phone === '' || phonePattern.test(phone), 'Use a PH mobile number like 0917 123 4567, or leave it blank.') &
      checkField(topicInput, topicInput.value !== '', 'Please choose a topic.') &
      checkField(messageInput, messageInput.value.trim().length >= 10, 'Your message should be at least 10 characters.');

    formMessage.hidden = false;
    if (allValid) {
      formMessage.className = 'form-message success';
      formMessage.textContent = 'Thanks, ' + nameInput.value.trim().split(' ')[0] + '! Your message was sent. We reply within 1 business day.';
      contactForm.reset();
      // BACKEND HOOK: send the form data to your Express route here, e.g.
      // fetch('/api/contact', { method: 'POST', body: new FormData(contactForm) });
    } else {
      formMessage.className = 'form-message fail';
      formMessage.textContent = 'Please fix the highlighted fields below.';
      contactForm.querySelector('.invalid').focus();   // jump to the first problem
    }
  });
}

/* ---------- 4b. FOOTER YEAR ------------------------------------------- */
document.querySelectorAll('.year').forEach(function (el) {
  el.textContent = new Date().getFullYear();
});

/* ---------- 5. SHOP + HOME: product cards from the database ------------ */
function initShop() {
  const productList = document.querySelector('#product-list');      // Shop page
  const featuredList = document.querySelector('#featured-list');    // Home page
  let allProducts = [];                                              // filled after loading

  /* ---------- 5a. LOAD PRODUCTS ------------------------------------------ */
  async function loadProducts() {
    const target = productList || featuredList;
    if (!target) return;

    try {
      const data = await apiRequest('/api/products');   // { products: [...] }
      allProducts = data.products;
    } catch (error) {
      target.innerHTML = '<li class="notice">' + escapeHTML(error.message) + '</li>';
      const resultText = document.querySelector('.result-text');
      if (resultText) resultText.textContent = '';
      return;
    }

    if (featuredList) {
      // Home page: only the first few products (data-limit="4")
      const limit = Number(featuredList.dataset.limit) || 4;
      renderCards(featuredList, allProducts.slice(0, limit));
    }

    if (productList) {
      buildFilterButtons();
      renderCards(productList, allProducts);
      applyFilter(new URLSearchParams(window.location.search).get('category') || 'all');
    }
  }

  /* ---------- 5b. PRODUCT CARDS ------------------------------------------ */
  // Works out the tag shown on the card from the stock numbers
  function stockTag(product) {
    if (product.totalStock === 0) return '<span class="tag tag-soldout">Sold out</span>';
    if (product.totalStock <= 10) return '<span class="tag tag-new">Low stock</span>';
    return '';
  }

  // <option> for each size. Sizes with 0 stock are shown but can't be picked.
  function sizeOptions(product) {
    let firstInStock = true;
    return product.variants.map(function (v) {
      const soldOut = v.stock === 0;
      const selected = !soldOut && firstInStock ? ' selected' : '';
      if (selected) firstInStock = false;
      return '<option value="' + v.variantId + '"' + (soldOut ? ' disabled' : '') + selected + '>' +
        escapeHTML(sizeLabel(v.size)) + (soldOut ? ' — sold out' : '') + '</option>';
    }).join('');
  }

  function cardHTML(product) {
    const soldOut = product.totalStock === 0;
    const image = product.imageUrl || 'assets/images/products/placeholder.svg';
    const name = escapeHTML(product.name);

    return '' +
      '<article class="product-card' + (soldOut ? ' sold-out' : '') + '" data-id="' + product.productId + '">' +
        '<div class="product-image">' +
          '<img src="' + escapeHTML(image) + '" alt="' + name + ', ' + escapeHTML(product.category) + ' — product photo" width="600" height="600" loading="lazy">' +
          stockTag(product) +
        '</div>' +
        '<div class="product-info">' +
          '<h3>' + name + '</h3>' +
          '<p class="price">' + formatPeso(product.price) + '</p>' +
          '<p class="desc">' + escapeHTML(product.description || '') + '</p>' +
          '<div class="card-actions">' +
            '<div class="size-field">' +
              '<label for="size-' + product.productId + '">Size</label>' +
              '<select id="size-' + product.productId + '"' + (soldOut ? ' disabled' : '') + '>' + sizeOptions(product) + '</select>' +
            '</div>' +
            (soldOut
              ? '<button type="button" class="btn btn-small" disabled>Sold out</button>'
              : '<button type="button" class="btn btn-small add-btn">Add to bag<span class="visually-hidden">: ' + name + '</span></button>') +
            (productList
              ? '<button type="button" class="btn btn-small btn-outline details-btn">View details<span class="visually-hidden">: ' + name + '</span></button>'
              : '<a class="btn btn-small btn-outline" href="products.html">View in shop</a>') +
          '</div>' +
        '</div>' +
      '</article>';
  }

  function renderCards(list, products) {
    if (products.length === 0) {
      list.innerHTML = '<li class="notice">No products available right now.</li>';
      return;
    }
    list.innerHTML = products.map(function (p) {
      return '<li data-category="' + escapeHTML(p.category.toLowerCase()) + '">' + cardHTML(p) + '</li>';
    }).join('');
  }

  function findProduct(productId) {
    return allProducts.find(function (p) { return p.productId === Number(productId); });
  }

  // Adds the size chosen in a <select> to the bag
  function addSelectedSize(product, select) {
    const variant = product.variants.find(function (v) { return v.variantId === Number(select.value); });
    if (!variant || variant.stock === 0) {
      showToast('Please choose a size that is in stock.');
      return;
    }
    addToBag(variant.variantId, product.name, sizeLabel(variant.size), product.price, variant.stock);
  }

  /* ---------- 5c. CATEGORY FILTER ---------------------------------------- */
  function buildFilterButtons() {
    const filters = document.querySelector('#filters');
    const categories = [];
    allProducts.forEach(function (p) {
      if (!categories.includes(p.category)) categories.push(p.category);
    });

    filters.innerHTML = ['All'].concat(categories).map(function (name) {
      const value = name === 'All' ? 'all' : name.toLowerCase();
      return '<button type="button" class="filter-btn" data-category="' + escapeHTML(value) + '" aria-pressed="false">' + escapeHTML(name) + '</button>';
    }).join('');

    filters.addEventListener('click', function (event) {
      const button = event.target.closest('.filter-btn');
      if (button) applyFilter(button.dataset.category);
    });
  }

  function applyFilter(category) {
    let shown = 0;
    document.querySelectorAll('.filter-btn').forEach(function (b) {
      const active = b.dataset.category === category;
      b.classList.toggle('active', active);
      b.setAttribute('aria-pressed', active);
    });
    productList.querySelectorAll(':scope > li').forEach(function (item) {
      const match = category === 'all' || item.dataset.category === category;
      item.hidden = !match;
      if (match) shown++;
    });
    document.querySelector('.result-text').textContent = 'Showing ' + shown + ' product' + (shown === 1 ? '' : 's');
  }

  /* ---------- 5d. ADD TO BAG + DETAILS DIALOG ---------------------------- */
  // One click listener for the whole page (works for cards added later too)
  document.addEventListener('click', function (event) {
    const card = event.target.closest('.product-card');
    if (!card) return;
    const product = findProduct(card.dataset.id);

    if (event.target.closest('.add-btn')) {
      addSelectedSize(product, card.querySelector('select'));
    }
    if (event.target.closest('.details-btn')) {
      openDetails(product);
    }
  });

  const detailsDialog = document.querySelector('#details-dialog');
  let detailsProduct = null;

  function openDetails(product) {
    detailsProduct = product;
    detailsDialog.querySelector('#details-title').textContent = product.name;
    const img = detailsDialog.querySelector('.details-img');
    img.src = product.imageUrl || 'assets/images/products/placeholder.svg';
    img.alt = product.name + ' — product photo';
    detailsDialog.querySelector('.details-price').textContent = formatPeso(product.price);
    detailsDialog.querySelector('.details-desc').textContent = product.description || '';
    detailsDialog.querySelector('.details-category').textContent =
      'Category: ' + product.category + ' · ' + product.totalStock + ' in stock';
    detailsDialog.querySelector('#details-size').innerHTML = sizeOptions(product);

    const addButton = detailsDialog.querySelector('.details-add');
    addButton.disabled = product.totalStock === 0;
    addButton.textContent = addButton.disabled ? 'Sold out' : 'Add to bag';
    detailsDialog.showModal();
  }

  if (detailsDialog) {
    detailsDialog.addEventListener('click', function (event) {
      if (event.target.closest('.close-btn')) detailsDialog.close();
      if (event.target.closest('.details-add') && detailsProduct) {
        addSelectedSize(detailsProduct, detailsDialog.querySelector('#details-size'));
        detailsDialog.close();
      }
    });
  }

  loadProducts();
}

/* ---------- 6. CHECKOUT (customer only) --------------------------------- */
function initCheckout() {
  const checkoutArea = document.querySelector('#checkout-area');
  const checkoutForm = document.querySelector('#checkout-form');
  const checkoutMessage = document.querySelector('#checkout-message');
  const sameRecipient = document.querySelector('#same-recipient');
  let shippingFee = 0;

  const fields = {
    fullName: document.querySelector('#fullName'),
    contactNumber: document.querySelector('#contactNumber'),
    recipientName: document.querySelector('#recipientName'),
    deliveryPhone: document.querySelector('#deliveryPhone'),
    shippingAddress: document.querySelector('#shippingAddress')
  };

  /* ---------- 6a. Guard ---------- */
  async function startCheckout() {
    const session = getSession();

    if (!session || session.role !== 'customer') {
      document.querySelector('#checkout-guard').hidden = false;
      if (session && session.role === 'admin') {
        document.querySelector('#guard-text').textContent =
          'You are logged in as admin. Log out, then log in with the customer account to place an order.';
      }
      return;
    }
    if (getBag().length === 0) {
      document.querySelector('#checkout-empty').hidden = false;
      return;
    }

    try {
      const settings = await apiRequest('/api/settings');
      shippingFee = settings.shippingFee;
    } catch (error) {
      showMessage(error.message);
    }

    checkoutArea.hidden = false;
    renderSummary();
  }

  /* ---------- 6b. Summary ---------- */
  function renderSummary() {
    const bag = getBag();
    let subtotal = 0;

    document.querySelector('#summary-list').innerHTML = bag.map(function (item) {
      subtotal += item.price * item.qty;
      return '<li><span>' + escapeHTML(item.name) + ' <span class="muted">(' + escapeHTML(item.size) + ' × ' + item.qty + ')</span></span>' +
        '<span>' + formatPeso(item.price * item.qty) + '</span></li>';
    }).join('');

    document.querySelector('#sum-subtotal').textContent = formatPeso(subtotal);
    document.querySelector('#sum-shipping').textContent = formatPeso(shippingFee);
    document.querySelector('#sum-total').textContent = formatPeso(subtotal + shippingFee);
  }

  /* ---------- 6c. Validation ---------- */
  // "Recipient is me" copies your name + number into the recipient fields
  function syncRecipient() {
    if (!sameRecipient.checked) return;
    fields.recipientName.value = fields.fullName.value;
    fields.deliveryPhone.value = fields.contactNumber.value;
  }
  fields.fullName.addEventListener('input', syncRecipient);
  fields.contactNumber.addEventListener('input', syncRecipient);
  sameRecipient.addEventListener('change', syncRecipient);

  // Same phone rule as Database.js: 7–15 digits, optional + in front
  const phonePattern = /^\+?[0-9]{7,15}$/;
  const cleanPhone = function (value) { return value.replace(/[\s-]/g, ''); };

  function validateCheckout() {
    syncRecipient();
    // "&" (not "&&") so every field is checked and every error is shown
    return Boolean(
      checkField(fields.fullName, fields.fullName.value.trim().length >= 2, 'Please enter your full name.') &
      checkField(fields.contactNumber, phonePattern.test(cleanPhone(fields.contactNumber.value)), 'Enter a mobile number like +639171234567.') &
      checkField(fields.recipientName, fields.recipientName.value.trim().length >= 2, 'Please enter the recipient’s name.') &
      checkField(fields.deliveryPhone, phonePattern.test(cleanPhone(fields.deliveryPhone.value)), 'Enter a mobile number like +639171234567.') &
      checkField(fields.shippingAddress, fields.shippingAddress.value.trim().length >= 10, 'Please enter your full delivery address.')
    );
  }

  // After the first "Place order" click, re-check as the user types so old errors disappear
  let triedToSubmit = false;
  checkoutForm.addEventListener('input', function () {
    if (triedToSubmit) validateCheckout();
  });

  function showMessage(text) {
    checkoutMessage.hidden = false;
    checkoutMessage.className = 'form-message fail';
    checkoutMessage.textContent = text;
  }

  /* ---------- 6d. Place the order ---------- */
  checkoutForm.addEventListener('submit', async function (event) {
    event.preventDefault();
    checkoutMessage.hidden = true;
    triedToSubmit = true;

    if (!validateCheckout()) {
      checkoutForm.querySelector('.invalid').focus();
      return;
    }

    const button = document.querySelector('#place-order');
    button.disabled = true;
    button.textContent = 'Placing order…';

    // Only IDs and quantities are sent — the server looks up the real prices
    const order = {
      fullName: fields.fullName.value.trim(),
      contactNumber: cleanPhone(fields.contactNumber.value),
      recipientName: fields.recipientName.value.trim(),
      deliveryPhone: cleanPhone(fields.deliveryPhone.value),
      shippingAddress: fields.shippingAddress.value.trim(),
      items: getBag().map(function (item) {
        return { variantId: item.variantId, quantity: item.qty };
      })
    };

    try {
      const result = await apiRequest('/api/orders', 'POST', order);   // { order: { orderId, totalAmount, ... } }
      saveBag([]);                                   // empty the bag
      checkoutArea.hidden = true;
      document.querySelector('#success-id').textContent = '#' + result.order.orderId;
      document.querySelector('#success-total').textContent = formatPeso(result.order.totalAmount);
      const success = document.querySelector('#order-success');
      success.hidden = false;
      success.focus();
    } catch (error) {
      showMessage(error.message);   // e.g. "Not enough stock for variant 7. Available: 1"
      checkoutMessage.focus();
      button.disabled = false;
      button.textContent = 'Place order (cash on delivery)';
    }
  });

  startCheckout();
}

/* ---------- 7. START ---------------------------------------------------- */
updateHeaderForSession();

const currentPage = document.body.dataset.page;
if (currentPage === 'home' || currentPage === 'shop') initShop();
if (currentPage === 'checkout') initCheckout();
