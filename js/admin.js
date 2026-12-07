/* =====================================================================
   ASPECT — js/admin.js   (loaded after js/app.js)
   Same structure as the reference repo's admin.js:
     initLogin()  → login.html   <body data-page="login">
     initAdmin()  → admin.html   <body data-page="admin">

   API used (one file per route in /api):
     POST  /api/login            { user, pass } → { ok, user, role, token }
     GET   /api/session          is the saved token still the admin?
     GET   /api/admin/summary    overview numbers
     GET   /api/admin/orders?status=…      PATCH /api/admin/orders   { orderId, status }
     GET   /api/admin/products             POST  /api/admin/products (add)
     PATCH /api/admin/products  { productId, price | isHidden | imageUrl }
     PATCH /api/admin/variants  { variantId, stock }
   ===================================================================== */

/* ---------- LOGIN PAGE -------------------------------------------------- */
function initLogin() {
  const form = document.querySelector('#login-form');
  const errorBox = document.querySelector('#login-error');
  const userInput = document.querySelector('#login-user');
  const passInput = document.querySelector('#login-pass');

  // Where each account goes after logging in
  function pageForRole(role) {
    if (role === 'admin') return 'admin.html';
    // ?next=checkout.html sends the customer back to checkout.
    // Only our own .html pages are allowed (no redirects to other sites).
    const next = new URLSearchParams(window.location.search).get('next');
    if (next && /^[a-z]+\.html$/.test(next) && next !== 'admin.html') return next;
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

  document.querySelector('#show-password').addEventListener('change', function (event) {
    passInput.type = event.target.checked ? 'text' : 'password';
  });

  function showError(message, input) {
    errorBox.textContent = message;
    if (input) {
      input.setAttribute('aria-invalid', 'true');
      input.focus();
    }
  }

  form.addEventListener('submit', async function (event) {
    event.preventDefault();
    const user = userInput.value.trim();
    const pass = passInput.value;
    userInput.removeAttribute('aria-invalid');
    passInput.removeAttribute('aria-invalid');

    // Simple checks before asking the server
    if (user === '') return showError('Please enter your username.', userInput);
    if (pass === '') return showError('Please enter your password.', passInput);

    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    button.textContent = 'Logging in…';

    try {
      // The SERVER checks the username + password (api/login.js)
      const data = await apiRequest('/api/login', 'POST', { user: user, pass: pass });
      saveSession({ token: data.token, username: data.user, role: data.role });
      errorBox.textContent = '';
      window.location.href = pageForRole(data.role);
    } catch (error) {
      showError(error.message);     // e.g. "Incorrect username or password."
      passInput.value = '';
      passInput.focus();
      button.disabled = false;
      button.textContent = 'Log in';
    }
  });
}

/* ---------- ADMIN PAGE -------------------------------------------------- */
function initAdmin() {
  const adminApp = document.querySelector('#admin-app');
  const adminGuard = document.querySelector('#admin-guard');

  /* ---------- 1. GUARD ---------------------------------------------------- */
  async function startAdmin() {
    const session = getSession();
    if (!session || session.role !== 'admin') {
      showGuard(session ? 'You are logged in as ' + session.username + '. This page is for the admin account only.' : null);
      return;
    }

    // The browser's copy of the session could be old — confirm with the server
    try {
      const serverSession = await apiRequest('/api/session');
      if (serverSession.role !== 'admin') throw new Error('Not admin');
    } catch (error) {
      showGuard('Your admin session has ended. Please log in again.');
      return;
    }

    adminApp.hidden = false;
    loadSummary();
    loadOrders();
    loadProducts();
  }

  function showGuard(text) {
    adminGuard.hidden = false;
    if (text) document.querySelector('#admin-guard-text').textContent = text;
  }

  /* ---------- 2. OVERVIEW ------------------------------------------------- */
  async function loadSummary() {
    try {
      const s = (await apiRequest('/api/admin/summary')).summary;
      const values = {
        pending: s.orders.Pending, customers: s.customers, products: s.products,
        hidden: s.hiddenProducts, units: s.unitsInStock
      };
      Object.keys(values).forEach(function (key) {
        document.querySelector('[data-stat="' + key + '"]').textContent = values[key];
      });
    } catch (error) {
      showToast(error.message);
    }
  }

  /* ---------- 3. ORDERS --------------------------------------------------- */
  const orderStatus = document.querySelector('#order-status');
  const ordersBody = document.querySelector('#orders-table tbody');

  async function loadOrders() {
    ordersBody.innerHTML = '<tr><td colspan="9">Loading…</td></tr>';
    try {
      const orders = (await apiRequest('/api/admin/orders?status=' + encodeURIComponent(orderStatus.value))).orders;
      document.querySelector('#orders-empty').hidden = orders.length > 0;
      ordersBody.innerHTML = orders.map(orderRow).join('');
    } catch (error) {
      ordersBody.innerHTML = '<tr><td colspan="9" class="error">' + escapeHTML(error.message) + '</td></tr>';
    }
  }

  function orderRow(o) {
    const items = o.items.map(function (i) {
      return '<li>' + escapeHTML(i.name) + ' — ' + escapeHTML(sizeLabel(i.size)) + ' × ' + i.quantity + '</li>';
    }).join('');

    // Status dropdown. Orders only move forward (rules in shopQueries.js):
    //   Pending → Confirmed → Shipped → Completed, or Cancelled from Pending/Confirmed.
    // Options the order can't move to are shown but disabled.
    const statusSelect = statusDropdown(o);
    // data-label is shown on phones, where each row becomes a card (see CSS)
    return '<tr>' +
      '<td data-label="Order"><strong>#' + o.orderId + '</strong></td>' +
      '<td data-label="Date">' + new Date(o.orderDate).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' }) + '</td>' +
      '<td data-label="Customer">' + escapeHTML(o.customerName) + '<br><span class="muted small">' + escapeHTML(o.customerContact) + '</span>' +
        '<br><span class="muted small">' + escapeHTML(o.shippingAddress) + '</span></td>' +
      '<td data-label="Items"><ul class="item-list">' + items + '</ul></td>' +
      '<td data-label="Qty">' + o.totalQuantity + '</td>' +
      '<td data-label="Total">' + formatPeso(o.total) + '</td>' +
      '<td data-label="Payment">COD · ' + escapeHTML(o.paymentStatus || '—') + '</td>' +
      '<td data-label="Status"><span class="status status-' + o.status.toLowerCase() + '">' + o.status + '</span></td>' +
      '<td data-label="Change status">' + statusSelect + '</td>' +
    '</tr>';
  }

  const STATUS_FLOW = ['Pending', 'Confirmed', 'Shipped', 'Completed'];

  function canMoveTo(current, next) {
    if (current === 'Completed' || current === 'Cancelled') return false;    // finished orders are locked
    if (next === 'Cancelled') return current === 'Pending' || current === 'Confirmed';
    return STATUS_FLOW.indexOf(next) > STATUS_FLOW.indexOf(current);         // forward only
  }

  function statusDropdown(o) {
    const locked = o.status === 'Completed' || o.status === 'Cancelled';
    const options = STATUS_FLOW.concat('Cancelled').map(function (status) {
      const isCurrent = status === o.status;
      const allowed = isCurrent || canMoveTo(o.status, status);
      return '<option value="' + status + '"' + (isCurrent ? ' selected' : '') + (allowed ? '' : ' disabled') + '>' +
        status + (isCurrent ? ' (current)' : '') + '</option>';
    }).join('');

    return '<div class="status-edit">' +
      '<label class="visually-hidden" for="status-' + o.orderId + '">New status for order #' + o.orderId + '</label>' +
      '<select id="status-' + o.orderId + '" data-current="' + o.status + '"' + (locked ? ' disabled' : '') + '>' + options + '</select>' +
      '<button type="button" class="btn btn-small" data-action="status" data-id="' + o.orderId + '"' + (locked ? ' disabled' : '') + '>Update</button>' +
    '</div>';
  }

  orderStatus.addEventListener('change', loadOrders);
  document.querySelector('#refresh-orders').addEventListener('click', function () {
    loadOrders();
    loadSummary();
  });

  ordersBody.addEventListener('click', async function (event) {
    const button = event.target.closest('[data-action="status"]');
    if (!button) return;
    const id = button.dataset.id;
    const select = document.querySelector('#status-' + id);
    const newStatus = select.value;

    if (newStatus === select.dataset.current) {
      showToast('Choose a different status first.');
      return;
    }
    if (newStatus === 'Cancelled' && !confirm('Cancel order #' + id + '? Its items go back into stock.')) return;
    if (newStatus === 'Completed' && !confirm('Mark order #' + id + ' as Completed? This records the COD payment as paid.')) return;

    button.disabled = true;
    try {
      // PATCH /api/admin/orders → updateOrderStatus() in lib/shopQueries.js
      await apiRequest('/api/admin/orders', 'PATCH', { orderId: Number(id), status: newStatus });
      showToast('Order #' + id + ' is now ' + newStatus + '.');
      loadOrders();                                   // the SHOW filter still applies
      loadSummary();
      if (newStatus === 'Cancelled') loadProducts();  // stock was put back
    } catch (error) {
      showToast(error.message);
      select.value = select.dataset.current;          // put the dropdown back
      button.disabled = false;
    }
  });

  /* ---------- 4. PRODUCTS ------------------------------------------------- */
  const productsBody = document.querySelector('#products-table tbody');

  async function loadProducts() {
    try {
      const products = (await apiRequest('/api/admin/products')).products;
      productsBody.innerHTML = products.map(productRow).join('');
      fillCategoryOptions(products);
    } catch (error) {
      productsBody.innerHTML = '<tr><td colspan="4" class="error">' + escapeHTML(error.message) + '</td></tr>';
    }
  }

  function productRow(p) {
    const stockInputs = p.variants.map(function (v) {
      const inputId = 'stock-' + v.variantId;
      return '<div class="stock-cell">' +
        '<label for="' + inputId + '">' + escapeHTML(sizeLabel(v.size)) + '</label>' +
        '<input type="number" id="' + inputId + '" min="0" step="1" value="' + v.stock + '" data-variant="' + v.variantId + '" data-original="' + v.stock + '">' +
      '</div>';
    }).join('');

    return '<tr class="' + (p.isHidden ? 'is-hidden' : '') + '" data-id="' + p.productId + '">' +
      '<td data-label="Product"><div class="product-cell">' +
        '<img src="' + escapeHTML(p.imageUrl || 'assets/images/products/placeholder.svg') + '" alt="' + escapeHTML(p.name) + ' thumbnail" width="56" height="56">' +
        '<div><strong>' + escapeHTML(p.name) + '</strong><br><span class="muted small">' + escapeHTML(p.category) + ' · ID ' + p.productId + '</span></div>' +
      '</div>' +
      '<div class="inline-edit image-edit">' +
        '<label class="visually-hidden" for="image-' + p.productId + '">Image URL for ' + escapeHTML(p.name) + '</label>' +
        '<input type="text" id="image-' + p.productId + '" maxlength="255" placeholder="images/file.png" value="' + escapeHTML(p.imageUrl || '') + '">' +
        '<button type="button" class="btn btn-small btn-outline" data-action="image">Save image</button>' +
      '</div></td>' +
      '<td data-label="Price (₱)"><div class="inline-edit">' +
        '<label class="visually-hidden" for="price-' + p.productId + '">Price for ' + escapeHTML(p.name) + '</label>' +
        '<input type="number" id="price-' + p.productId + '" min="1" step="0.01" value="' + p.price.toFixed(2) + '">' +
        '<button type="button" class="btn btn-small" data-action="price">Save</button>' +
      '</div></td>' +
      '<td data-label="Stock per size"><div class="stock-row">' + (stockInputs || '<span class="muted small">No sizes</span>') + '</div>' +
        (stockInputs ? '<button type="button" class="btn btn-small btn-outline" data-action="stock">Save stock</button>' : '') +
        '<p class="muted small">' + p.totalStock + ' in stock</p></td>' +
      '<td data-label="Visibility">' +
        '<span class="status ' + (p.isHidden ? 'status-cancelled' : 'status-completed') + '">' + (p.isHidden ? 'Hidden' : 'Visible') + '</span>' +
        '<button type="button" class="btn btn-small btn-outline" data-action="visibility" aria-pressed="' + p.isHidden + '">' +
          (p.isHidden ? 'Show in shop' : 'Hide from shop') + '<span class="visually-hidden">: ' + escapeHTML(p.name) + '</span></button>' +
      '</td>' +
    '</tr>';
  }

  productsBody.addEventListener('click', async function (event) {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const row = button.closest('tr');
    const id = row.dataset.id;
    button.disabled = true;

    try {
      if (button.dataset.action === 'visibility') {
        const hide = !row.classList.contains('is-hidden');
        await apiRequest('/api/admin/products', 'PATCH', { productId: Number(id), isHidden: hide });
        showToast(hide ? 'Product hidden from the shop.' : 'Product is visible in the shop again.');
      }

      if (button.dataset.action === 'price') {
        const price = row.querySelector('#price-' + id).value;
        if (price === '' || Number(price) <= 0) throw new Error('Price must be more than 0.');
        await apiRequest('/api/admin/products', 'PATCH', { productId: Number(id), price: Number(price) });
        showToast('Price saved.');
      }

      if (button.dataset.action === 'image') {
        const imageUrl = row.querySelector('#image-' + id).value.trim();
        await apiRequest('/api/admin/products', 'PATCH', { productId: Number(id), imageUrl: imageUrl });
        showToast(imageUrl ? 'Image saved.' : 'Image removed — the placeholder will show.');
      }

      if (button.dataset.action === 'stock') {
        // Only send the sizes that actually changed
        const changed = Array.from(row.querySelectorAll('[data-variant]')).filter(function (input) {
          return input.value !== input.dataset.original;
        });
        if (changed.length === 0) throw new Error('No stock numbers were changed.');
        for (const input of changed) {
          if (input.value === '' || !Number.isInteger(Number(input.value)) || Number(input.value) < 0) {
            throw new Error('Stock must be a whole number of 0 or more.');
          }
          await apiRequest('/api/admin/variants', 'PATCH', { variantId: Number(input.dataset.variant), stock: Number(input.value) });
        }
        showToast('Stock saved for ' + changed.length + ' size' + (changed.length === 1 ? '' : 's') + '.');
      }

      loadProducts();   // redraw with the new values from the database
      loadSummary();
    } catch (error) {
      showToast(error.message);
      button.disabled = false;
    }
  });

  /* ---------- 5. ADD PRODUCT ---------------------------------------------- */
  const addForm = document.querySelector('#add-product-form');
  const addMessage = document.querySelector('#add-message');
  const SIZES = ['S', 'M', 'L', 'XL', 'XXL'];

  function fillCategoryOptions(products) {
    const names = [];
    products.forEach(function (p) { if (!names.includes(p.category)) names.push(p.category); });
    document.querySelector('#category-options').innerHTML = names.map(function (n) {
      return '<option value="' + escapeHTML(n) + '">';
    }).join('');
  }

  addForm.addEventListener('submit', async function (event) {
    event.preventDefault();
    addMessage.hidden = true;

    const name = document.querySelector('#new-name');
    const category = document.querySelector('#new-category');
    const price = document.querySelector('#new-price');
    const color = document.querySelector('#new-color');

    // Stock per size: blank = size not sold
    const stockBySize = {};
    let stockOk = true;
    SIZES.forEach(function (size) {
      const value = document.querySelector('#new-stock-' + size).value;
      if (value === '') return;
      if (!Number.isInteger(Number(value)) || Number(value) < 0) stockOk = false;
      stockBySize[size] = Number(value);
    });
    const stockError = document.querySelector('#new-stock-error');
    stockError.textContent = !stockOk
      ? 'Stock must be whole numbers of 0 or more.'
      : Object.keys(stockBySize).length === 0 ? 'Fill in stock for at least one size.' : '';

    const valid = Boolean(
      checkField(name, name.value.trim() !== '', 'Please enter a product name.') &
      checkField(category, category.value.trim() !== '', 'Please enter or pick a category.') &
      checkField(price, Number(price.value) > 0, 'Price must be more than 0.') &
      checkField(color, color.value.trim() !== '', 'Please enter a colour.')
    ) && stockError.textContent === '';

    if (!valid) {
      const firstProblem = addForm.querySelector('.invalid') || document.querySelector('#new-stock-S');
      firstProblem.focus();
      return;
    }

    try {
      const product = (await apiRequest('/api/admin/products', 'POST', {
        name: name.value.trim(),
        categoryName: category.value.trim(),
        price: Number(price.value),
        color: color.value.trim(),
        imageUrl: document.querySelector('#new-image').value.trim(),
        description: document.querySelector('#new-description').value.trim(),
        stockBySize: stockBySize
      })).product;
      addMessage.hidden = false;
      addMessage.className = 'form-message success';
      addMessage.textContent = '“' + product.productName + '” was added (ID ' + product.productId + '). It is now visible in the shop.';
      addForm.reset();
      loadProducts();
      loadSummary();
    } catch (error) {
      addMessage.hidden = false;
      addMessage.className = 'form-message fail';
      addMessage.textContent = error.message;
    }
  });

  startAdmin();
}

/* ---------- START: run the code for this page --------------------------- */
if (document.body.dataset.page === 'login') initLogin();
if (document.body.dataset.page === 'admin') initAdmin();
