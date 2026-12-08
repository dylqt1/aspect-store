/* =====================================================================
   ASPECT — frontend-js/app.js
   Shared by every page. Each page says which page it is with
   <body data-page="...">, and section 8 runs only that page's code.

     1. Helper functions   getSession, saveSession, clearSession,
                           apiRequest, formatPeso, sizeLabel, showNotification
     2. Session requests   updateHeaderForSession, logout
     3. Mobile menu        open / close the menu on small screens
     4. Bag functions      the shopping bag (saved in localStorage)
     5. User forms         form validation, contact form, login form
     6. Shop               product cards, category filter, details pop-up
     7. Checkout           order summary + place the order
     8. Start              run the code for this page

   frontend-js/admin.js has the Admin page code.
   ===================================================================== */


/* =====================================================================
   1. HELPER FUNCTIONS
   ===================================================================== */
const SESSION_KEY = 'aspectSession';

// The saved login { token, username, role }, or null if nobody is logged in.
// sessionStorage is cleared when the browser tab closes.
function getSession() {
  const saved = sessionStorage.getItem(SESSION_KEY);
  if (!saved) {
    return null;
  }
  return JSON.parse(saved);
}

// Remembers the login after a successful log in
function saveSession(session) {
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

// Forgets the login
function clearSession() {
  sessionStorage.removeItem(SESSION_KEY);
}

// Talks to the server. Examples:
//   const data = await apiRequest('/api/viewproducts');
//   await apiRequest('/api/placeorder', 'POST', order);
// Sends the login token, sends/reads JSON, and throws an Error with the
// server's message if something went wrong.
async function apiRequest(url, method = 'GET', body = null) {
  const options = { method: method, headers: {} };

  const session = getSession();
  if (session) {
    options.headers.Authorization = session.token;
  }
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

  let data = {};
  try {
    data = await response.json();
  } catch (notJson) {
    data = {};
  }

  // 401 = the token expired or the server restarted
  if (response.status === 401) {
    clearSession();
  }
  if (!response.ok) {
    throw new Error(data.error || 'Something went wrong (' + response.status + ').');
  }
  return data;
}

// 570 → "₱570.00"
function formatPeso(amount) {
  const text = Number(amount).toLocaleString('en-PH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
  return '₱' + text;
}

// The database says "XXL"; the website shows it as "2XL"
function sizeLabel(size) {
  if (size === 'XXL') {
    return '2XL';
  }
  return size;
}

// Short pop-up message at the bottom of the screen
const notification = document.querySelector('.notification');
let notificationTimer;

function showNotification(message) {
  if (!notification) {
    return;
  }
  notification.textContent = message;
  notification.hidden = false;

  clearTimeout(notificationTimer);
  notificationTimer = setTimeout(function () {
    notification.hidden = true;
  }, 2500);
}


/* =====================================================================
   2. SESSION REQUESTS
   ===================================================================== */

// Header: "Login" becomes "Logout" when someone is logged in, and
// elements with class "admin-only" / "customer-only" show for that role
function updateHeaderForSession() {
  const session = getSession();
  const authLink = document.querySelector('.auth-link');

  if (authLink && session) {
    authLink.textContent = 'Logout';
    authLink.setAttribute('href', '#');
    authLink.addEventListener('click', function (event) {
      event.preventDefault();
      logout();
    });
  }

  const isAdmin = session !== null && session.role === 'admin';
  const isCustomer = session !== null && session.role === 'customer';

  document.querySelectorAll('.admin-only').forEach(function (el) {
    el.hidden = !isAdmin;
  });
  document.querySelectorAll('.customer-only').forEach(function (el) {
    el.hidden = !isCustomer;
  });
  document.querySelectorAll('.logout-btn').forEach(function (button) {
    button.addEventListener('click', logout);
  });
}

// Tells the server to forget the token, then goes to the login page
async function logout() {
  try {
    await apiRequest('/api/logout', 'POST');
  } catch (error) {
    // Ignore — we log out in the browser anyway
  }
  clearSession();
  window.location.href = 'login.html';
}


/* =====================================================================
   3. MOBILE MENU (the ☰ Menu button on phones and tablets)
   ===================================================================== */
const menuBtn = document.querySelector('.menu-btn');
const mainNav = document.querySelector('.main-nav');

// Opens or closes the menu and updates the button text
function setMenuOpen(isOpen) {
  mainNav.classList.toggle('open', isOpen);
  if (isOpen) {
    menuBtn.querySelector('.menu-text').textContent = 'Close';
  } else {
    menuBtn.querySelector('.menu-text').textContent = 'Menu';
  }
}

if (menuBtn && mainNav) {
  menuBtn.addEventListener('click', function () {
    setMenuOpen(!mainNav.classList.contains('open'));
  });

  // The Escape key closes the menu
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && mainNav.classList.contains('open')) {
      setMenuOpen(false);
      menuBtn.focus();
    }
  });
}


/* =====================================================================
   4. BAG FUNCTIONS
   The bag is kept as an ARRAY OF OBJECTS while the page is open:
     [{ variantId: 3, name: "Aspect - Shift Focus", size: "M", price: 570, qty: 2 }]
   It only becomes text (JSON) when it's saved to localStorage, so it
   survives changing pages. Prices here are for display only — the
   server uses the database price.
   ===================================================================== */
const BAG_KEY = 'aspectBag';
let bag = loadBag();   // read once when the page opens

// Reads the saved bag (text) and turns it back into an array
function loadBag() {
  const saved = localStorage.getItem(BAG_KEY);
  if (!saved) {
    return [];
  }
  return JSON.parse(saved);
}

// Turns the array into text only here, when saving it
function saveBag() {
  localStorage.setItem(BAG_KEY, JSON.stringify(bag));
  updateBagCount();
}

// Total number of pieces in the bag
function getBagCount() {
  let count = 0;
  bag.forEach(function (item) {
    count += item.qty;
  });
  return count;
}

// Updates the number on the Bag button
function updateBagCount() {
  const count = getBagCount();
  document.querySelectorAll('.bag-count').forEach(function (el) {
    el.textContent = count;
  });
}

// Adds one piece. If that product + size is already in the bag, add 1 to its quantity.
function addToBag(variantId, name, size, price, maxStock) {
  const existing = bag.find(function (item) {
    return item.variantId === variantId;
  });

  if (existing) {
    if (existing.qty >= maxStock) {
      showNotification('Only ' + maxStock + ' left in size ' + size + '.');
      return;
    }
    existing.qty += 1;
  } else {
    bag.push({ variantId: variantId, name: name, size: size, price: price, qty: 1 });
  }

  saveBag();
  showNotification('Added to bag: ' + name + ' (' + size + ')');
}

// Removes one line from the bag
function removeFromBag(index) {
  bag.splice(index, 1);
  saveBag();
}

// Empties the bag (after an order is placed)
function emptyBag() {
  bag = [];
  saveBag();
}

// HTML for one line in the bag pop-up
function bagItemHTML(item, index) {
  return `
    <li>
      <span>
        <strong>${item.name}</strong><br>
        Size ${item.size} · Qty ${item.qty} · ${formatPeso(item.price * item.qty)}
      </span>
      <button type="button" class="remove-btn" data-index="${index}">Remove</button>
    </li>`;
}

// Bag pop-up: list the items and the total
const bagDialog = document.querySelector('#bag-dialog');
const bagBtn = document.querySelector('.bag-btn');

function renderBag() {
  let total = 0;
  let html = '';
  bag.forEach(function (item, index) {
    total += item.price * item.qty;
    html += bagItemHTML(item, index);
  });

  bagDialog.querySelector('.bag-list').innerHTML = html;
  bagDialog.querySelector('.bag-empty').hidden = bag.length > 0;
  bagDialog.querySelector('.checkout-btn').hidden = bag.length === 0;
  bagDialog.querySelector('.bag-total-amount').textContent = formatPeso(total);
}

if (bagDialog && bagBtn) {
  bagBtn.addEventListener('click', function () {
    renderBag();
    bagDialog.showModal();   // closes with the Esc key too
  });

  bagDialog.addEventListener('click', function (event) {
    const removeButton = event.target.closest('.remove-btn');
    if (removeButton) {
      removeFromBag(Number(removeButton.dataset.index));
      renderBag();
    }
    if (event.target.closest('.close-btn')) {
      bagDialog.close();
    }
  });
}

updateBagCount();


/* =====================================================================
   5. USER FORMS
   ===================================================================== */

// ---------- 5a. Form validation ----------
// Shows or clears the red message under one field. Returns true if valid.
// The message goes in the element with id "<field id>-error".
function checkField(input, isValid, message) {
  const errorEl = document.querySelector('#' + input.id + '-error');
  if (isValid) {
    input.classList.remove('invalid');
    errorEl.textContent = '';
  } else {
    input.classList.add('invalid');
    errorEl.textContent = message;
  }
  return isValid;
}

// ---------- 5b. Contact form (contact.html) ----------
function initContactForm() {
  const contactForm = document.querySelector('#contact-form');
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

    // The & (not &&) makes sure EVERY field is checked, so every error shows
    const allValid =
      checkField(nameInput, nameInput.value.trim().length >= 2, 'Please enter your name.') &
      checkField(emailInput, emailPattern.test(emailInput.value.trim()), 'Please enter a valid email, like juan@example.com.') &
      checkField(phoneInput, phone === '' || phonePattern.test(phone), 'Use a PH mobile number like 0917 123 4567, or leave it blank.') &
      checkField(topicInput, topicInput.value !== '', 'Please choose a topic.') &
      checkField(messageInput, messageInput.value.trim().length >= 10, 'Your message should be at least 10 characters.');

    formMessage.hidden = false;
    if (allValid) {
      const firstName = nameInput.value.trim().split(' ')[0];
      formMessage.className = 'form-message success';
      formMessage.textContent = 'Thanks, ' + firstName + '! Your message was sent. We reply within 1 business day.';
      contactForm.reset();
    } else {
      formMessage.className = 'form-message fail';
      formMessage.textContent = 'Please fix the highlighted fields below.';
      contactForm.querySelector('.invalid').focus();   // jump to the first problem
    }
  });
}

// ---------- 5c. Login form (login.html) ----------
function initLogin() {
  const form = document.querySelector('#login-form');
  const errorBox = document.querySelector('#login-error');
  const userInput = document.querySelector('#login-user');
  const passInput = document.querySelector('#login-pass');

  // Where each account goes after logging in
  function pageForRole(role) {
    if (role === 'admin') {
      return 'admin.html';
    }
    // ?next=checkout.html sends the customer back to checkout.
    // Only our own .html pages are allowed (no redirects to other sites).
    const next = new URLSearchParams(window.location.search).get('next');
    if (next && /^[a-z]+\.html$/.test(next) && next !== 'admin.html') {
      return next;
    }
    return 'products.html';
  }

  // Already logged in? Show "Continue" instead of the form.
  const current = getSession();
  if (current) {
    form.hidden = true;
    document.querySelector('#logged-in-box').hidden = false;
    document.querySelector('#logged-in-name').textContent = current.username + ' (' + current.role + ')';
    document.querySelector('#continue-link').href = pageForRole(current.role);
    return;
  }

  // "Show password" checkbox
  document.querySelector('#show-password').addEventListener('change', function (event) {
    if (event.target.checked) {
      passInput.type = 'text';
    } else {
      passInput.type = 'password';
    }
  });

  // Puts a message under the form, outlines the field in red and moves the cursor there
  function showError(message, input) {
    errorBox.textContent = message;
    if (input) {
      input.classList.add('invalid');
      input.focus();
    }
  }

  form.addEventListener('submit', async function (event) {
    event.preventDefault();
    const user = userInput.value.trim();
    const pass = passInput.value;
    userInput.classList.remove('invalid');
    passInput.classList.remove('invalid');

    // Simple checks before asking the server
    if (user === '') {
      showError('Please enter your username.', userInput);
      return;
    }
    if (pass === '') {
      showError('Please enter your password.', passInput);
      return;
    }

    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    button.textContent = 'Logging in…';

    try {
      // The SERVER checks the username + password (actions/account.js)
      const data = await apiRequest('/api/login', 'POST', { user: user, pass: pass });
      saveSession({ token: data.token, username: data.user, role: data.role });
      errorBox.textContent = '';
      window.location.href = pageForRole(data.role);
    } catch (error) {
      showError(error.message, passInput);   // e.g. "Incorrect username or password."
      passInput.value = '';
      button.disabled = false;
      button.textContent = 'Log in';
    }
  });
}


/* =====================================================================
   6. SHOP (products.html) + featured products (index.html)
   ===================================================================== */
function initShop() {
  const productList = document.querySelector('#product-list');      // Shop page
  const featuredList = document.querySelector('#featured-list');    // Home page
  const detailsDialog = document.querySelector('#details-dialog');
  let allProducts = [];                                              // filled after loading
  let detailsProduct = null;                                         // product in the pop-up

  // ---------- 6a. Load the products from the database ----------
  async function loadProducts() {
    const target = productList || featuredList;
    if (!target) {
      return;
    }

    try {
      const data = await apiRequest('/api/viewproducts');   // { products, shippingFee }
      allProducts = data.products;
    } catch (error) {
      target.innerHTML = '<li class="notice">' + error.message + '</li>';
      const resultText = document.querySelector('.result-text');
      if (resultText) {
        resultText.textContent = '';
      }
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
      const category = new URLSearchParams(window.location.search).get('category');
      applyFilter(category || 'all');
    }
  }

  // ---------- 6b. Product cards ----------
  // "Sold out" / "Low stock" tag on the card
  function stockTagHTML(product) {
    if (product.totalStock === 0) {
      return '<span class="tag tag-soldout">Sold out</span>';
    }
    if (product.totalStock <= 10) {
      return '<span class="tag tag-new">Low stock</span>';
    }
    return '';
  }

  // <option> for each size. Sold-out sizes are shown but can't be picked.
  function sizeOptionsHTML(product) {
    let html = '';
    let pickedOne = false;

    product.variants.forEach(function (v) {
      const soldOut = v.stock === 0;
      let extra = '';
      if (soldOut) {
        extra = ' disabled';
      } else if (!pickedOne) {
        extra = ' selected';   // first size in stock is chosen by default
        pickedOne = true;
      }

      let label = sizeLabel(v.size);
      if (soldOut) {
        label += ' — sold out';
      }
      html += `<option value="${v.variantId}"${extra}>${label}</option>`;
    });
    return html;
  }

  // Buttons at the bottom of a card
  function cardButtonsHTML(product) {
    let addButton = '<button type="button" class="btn btn-small add-btn">Add to bag</button>';
    if (product.totalStock === 0) {
      addButton = '<button type="button" class="btn btn-small" disabled>Sold out</button>';
    }

    // Shop page: "View details" pop-up. Home page: link to the shop.
    let secondButton = '<a class="btn btn-small btn-outline" href="products.html">View in shop</a>';
    if (productList) {
      secondButton = '<button type="button" class="btn btn-small btn-outline details-btn">View details</button>';
    }
    return addButton + secondButton;
  }

  // One product card
  function cardHTML(product) {
    const soldOut = product.totalStock === 0;
    const image = product.imageUrl || 'images/products/placeholder.svg';

    return `
      <article class="product-card${soldOut ? ' sold-out' : ''}" data-id="${product.productId}">
        <div class="product-image">
          <img src="${image}" alt="${product.name}, ${product.category} — product photo"
               width="600" height="600" loading="lazy">
          ${stockTagHTML(product)}
        </div>
        <div class="product-info">
          <h3>${product.name}</h3>
          <p class="price">${formatPeso(product.price)}</p>
          <p class="desc">${product.description || ''}</p>
          <div class="card-actions">
            <div class="size-field">
              <label for="size-${product.productId}">Size</label>
              <select id="size-${product.productId}"${soldOut ? ' disabled' : ''}>
                ${sizeOptionsHTML(product)}
              </select>
            </div>
            ${cardButtonsHTML(product)}
          </div>
        </div>
      </article>`;
  }

  // Puts the cards in the list
  function renderCards(list, products) {
    if (products.length === 0) {
      list.innerHTML = '<li class="notice">No products available right now.</li>';
      return;
    }

    let html = '';
    products.forEach(function (product) {
      html += `<li data-category="${product.category.toLowerCase()}">${cardHTML(product)}</li>`;
    });
    list.innerHTML = html;
  }

  function findProduct(productId) {
    return allProducts.find(function (p) {
      return p.productId === Number(productId);
    });
  }

  // Adds the size chosen in a <select> to the bag
  function addSelectedSize(product, select) {
    const variant = product.variants.find(function (v) {
      return v.variantId === Number(select.value);
    });
    if (!variant || variant.stock === 0) {
      showNotification('Please choose a size that is in stock.');
      return;
    }
    addToBag(variant.variantId, product.name, sizeLabel(variant.size), product.price, variant.stock);
  }

  // ---------- 6c. Category filter buttons ----------
  function buildFilterButtons() {
    const filters = document.querySelector('#filters');

    // Every category once, in order
    const categories = [];
    allProducts.forEach(function (p) {
      if (!categories.includes(p.category)) {
        categories.push(p.category);
      }
    });

    let html = '<button type="button" class="filter-btn" data-category="all">All</button>';
    categories.forEach(function (name) {
      html += `<button type="button" class="filter-btn" data-category="${name.toLowerCase()}">${name}</button>`;
    });
    filters.innerHTML = html;

    filters.addEventListener('click', function (event) {
      const button = event.target.closest('.filter-btn');
      if (button) {
        applyFilter(button.dataset.category);
      }
    });
  }

  // Shows only the cards in one category ("all" = every card)
  function applyFilter(category) {
    document.querySelectorAll('.filter-btn').forEach(function (button) {
      button.classList.toggle('active', button.dataset.category === category);
    });

    let shown = 0;
    productList.querySelectorAll(':scope > li').forEach(function (item) {
      const match = category === 'all' || item.dataset.category === category;
      item.hidden = !match;
      if (match) {
        shown++;
      }
    });

    let text = 'Showing ' + shown + ' product';
    if (shown !== 1) {
      text += 's';
    }
    document.querySelector('.result-text').textContent = text;
  }

  // ---------- 6d. Details pop-up ----------
  function openDetails(product) {
    detailsProduct = product;
    detailsDialog.querySelector('#details-title').textContent = product.name;

    const img = detailsDialog.querySelector('.details-img');
    img.src = product.imageUrl || 'images/products/placeholder.svg';
    img.alt = product.name + ' — product photo';

    detailsDialog.querySelector('.details-price').textContent = formatPeso(product.price);
    detailsDialog.querySelector('.details-desc').textContent = product.description || '';
    detailsDialog.querySelector('.details-category').textContent =
      'Category: ' + product.category + ' · ' + product.totalStock + ' in stock';
    detailsDialog.querySelector('#details-size').innerHTML = sizeOptionsHTML(product);

    const addButton = detailsDialog.querySelector('.details-add');
    addButton.disabled = product.totalStock === 0;
    if (addButton.disabled) {
      addButton.textContent = 'Sold out';
    } else {
      addButton.textContent = 'Add to bag';
    }
    detailsDialog.showModal();
  }

  // ---------- 6e. Clicks ----------
  // One click listener for all cards (works for cards added later too)
  document.addEventListener('click', function (event) {
    const card = event.target.closest('.product-card');
    if (!card) {
      return;
    }
    const product = findProduct(card.dataset.id);

    if (event.target.closest('.add-btn')) {
      addSelectedSize(product, card.querySelector('select'));
    }
    if (event.target.closest('.details-btn')) {
      openDetails(product);
    }
  });

  if (detailsDialog) {
    detailsDialog.addEventListener('click', function (event) {
      if (event.target.closest('.close-btn')) {
        detailsDialog.close();
      }
      if (event.target.closest('.details-add') && detailsProduct) {
        addSelectedSize(detailsProduct, detailsDialog.querySelector('#details-size'));
        detailsDialog.close();
      }
    });
  }

  loadProducts();
}


/* =====================================================================
   7. CHECKOUT (checkout.html — customer account only)
   ===================================================================== */
function initCheckout() {
  const checkoutArea = document.querySelector('#checkout-area');
  const checkoutForm = document.querySelector('#checkout-form');
  const checkoutMessage = document.querySelector('#checkout-message');
  const sameRecipient = document.querySelector('#same-recipient');
  const placeButton = document.querySelector('#place-order');
  let shippingFee = 0;
  let triedToSubmit = false;

  const fields = {
    fullName: document.querySelector('#fullName'),
    contactNumber: document.querySelector('#contactNumber'),
    recipientName: document.querySelector('#recipientName'),
    deliveryPhone: document.querySelector('#deliveryPhone'),
    shippingAddress: document.querySelector('#shippingAddress')
  };

  // Same phone rule as Database.js: 7–15 digits, optional + in front
  const phonePattern = /^\+?[0-9]{7,15}$/;

  // ---------- 7a. Who can check out ----------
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
    if (bag.length === 0) {
      document.querySelector('#checkout-empty').hidden = false;
      return;
    }

    // The shipping fee comes from the server (Database.js → SHIPPING_FEE)
    try {
      const data = await apiRequest('/api/viewproducts');
      shippingFee = data.shippingFee;
    } catch (error) {
      showMessage(error.message);
    }

    checkoutArea.hidden = false;
    renderSummary();
  }

  // ---------- 7b. Order summary ----------
  // One line in the summary box
  function summaryItemHTML(item) {
    return `
      <li>
        <span>${item.name} <span class="muted">(${item.size} × ${item.qty})</span></span>
        <span>${formatPeso(item.price * item.qty)}</span>
      </li>`;
  }

  function renderSummary() {
    let subtotal = 0;
    let html = '';
    bag.forEach(function (item) {
      subtotal += item.price * item.qty;
      html += summaryItemHTML(item);
    });

    document.querySelector('#summary-list').innerHTML = html;
    document.querySelector('#sum-subtotal').textContent = formatPeso(subtotal);
    document.querySelector('#sum-shipping').textContent = formatPeso(shippingFee);
    document.querySelector('#sum-total').textContent = formatPeso(subtotal + shippingFee);
  }

  // ---------- 7c. Form validation ----------
  // Removes spaces and dashes from a phone number
  function cleanPhone(value) {
    return value.replace(/[\s-]/g, '');
  }

  // "Recipient is me" copies your name + number into the recipient fields
  function syncRecipient() {
    if (!sameRecipient.checked) {
      return;
    }
    fields.recipientName.value = fields.fullName.value;
    fields.deliveryPhone.value = fields.contactNumber.value;
  }

  function validateCheckout() {
    syncRecipient();
    // "&" (not "&&") so every field is checked and every error is shown
    const allValid =
      checkField(fields.fullName, fields.fullName.value.trim().length >= 2, 'Please enter your full name.') &
      checkField(fields.contactNumber, phonePattern.test(cleanPhone(fields.contactNumber.value)), 'Enter a mobile number like +639171234567.') &
      checkField(fields.recipientName, fields.recipientName.value.trim().length >= 2, 'Please enter the recipient’s name.') &
      checkField(fields.deliveryPhone, phonePattern.test(cleanPhone(fields.deliveryPhone.value)), 'Enter a mobile number like +639171234567.') &
      checkField(fields.shippingAddress, fields.shippingAddress.value.trim().length >= 10, 'Please enter your full delivery address.');
    return Boolean(allValid);
  }

  // Red message above the form
  function showMessage(text) {
    checkoutMessage.hidden = false;
    checkoutMessage.className = 'form-message fail';
    checkoutMessage.textContent = text;
  }

  fields.fullName.addEventListener('input', syncRecipient);
  fields.contactNumber.addEventListener('input', syncRecipient);
  sameRecipient.addEventListener('change', syncRecipient);

  // After the first "Place order" click, re-check while typing so old errors disappear
  checkoutForm.addEventListener('input', function () {
    if (triedToSubmit) {
      validateCheckout();
    }
  });

  // ---------- 7d. Place the order ----------
  // Only IDs and quantities are sent — the server looks up the real prices
  function buildOrder() {
    return {
      fullName: fields.fullName.value.trim(),
      contactNumber: cleanPhone(fields.contactNumber.value),
      recipientName: fields.recipientName.value.trim(),
      deliveryPhone: cleanPhone(fields.deliveryPhone.value),
      shippingAddress: fields.shippingAddress.value.trim(),
      items: bag.map(function (item) {
        return { variantId: item.variantId, quantity: item.qty };
      })
    };
  }

  // Thank-you box after a successful order
  function showSuccess(order) {
    checkoutArea.hidden = true;
    document.querySelector('#success-id').textContent = '#' + order.orderId;
    document.querySelector('#success-total').textContent = formatPeso(order.totalAmount);
    const success = document.querySelector('#order-success');
    success.hidden = false;
    success.focus();
  }

  checkoutForm.addEventListener('submit', async function (event) {
    event.preventDefault();
    checkoutMessage.hidden = true;
    triedToSubmit = true;

    if (!validateCheckout()) {
      checkoutForm.querySelector('.invalid').focus();
      return;
    }

    placeButton.disabled = true;
    placeButton.textContent = 'Placing order…';

    try {
      const result = await apiRequest('/api/placeorder', 'POST', buildOrder());
      emptyBag();
      showSuccess(result.order);
    } catch (error) {
      showMessage(error.message);   // e.g. "Not enough stock for variant 7. Available: 1"
      checkoutMessage.focus();
      placeButton.disabled = false;
      placeButton.textContent = 'Place order (cash on delivery)';
    }
  });

  startCheckout();
}


/* =====================================================================
   8. START — run the code for this page
   ===================================================================== */
updateHeaderForSession();

// Footer year
document.querySelectorAll('.year').forEach(function (el) {
  el.textContent = new Date().getFullYear();
});

const currentPage = document.body.dataset.page;

if (currentPage === 'home' || currentPage === 'shop') {
  initShop();
}
if (currentPage === 'checkout') {
  initCheckout();
}
if (currentPage === 'contact') {
  initContactForm();
}
if (currentPage === 'login') {
  initLogin();
}
