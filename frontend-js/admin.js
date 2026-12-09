/* =====================================================================
   ASPECT — frontend-js/admin.js   (admin.html, loaded after app.js)

     1. Guard        only the admin account can use this page
     2. Overview     the number cards
     3. Orders       orders table + status dropdown
     4. Products     price, image, stock, hide/show and delete
     5. Add product  the "Add product" form
     6. Start

   Actions used (all in actions/admin.js on the server):
     GET  /api/session                  is the saved token still the admin?
     GET  /api/admin/summary            overview numbers
     GET  /api/admin/vieworders?status= orders table
     POST /api/admin/updateorder        { orderId, status }
     POST /api/admin/deleteorder        { orderId }
     GET  /api/admin/viewproducts       products table
     POST /api/admin/updateproduct      { productId, price | isHidden | imageUrl }
     POST /api/admin/updatestock        { variantId, stock }
     POST /api/admin/deleteproduct      { productId }
     POST /api/admin/addproduct         new product
   Uses helpers from app.js: getSession, apiRequest, checkField,
   showNotification, formatPeso, sizeLabel.
   ===================================================================== */
function initAdmin() {
  const adminApp = document.querySelector('#admin-app');
  const adminGuard = document.querySelector('#admin-guard');
  const orderStatus = document.querySelector('#order-status');
  const ordersBody = document.querySelector('#orders-table tbody');
  const productsBody = document.querySelector('#products-table tbody');
  const addForm = document.querySelector('#add-product-form');
  const addMessage = document.querySelector('#add-message');

  const SIZES = ['S', 'M', 'L', 'XL', 'XXL'];
  const STATUS_FLOW = ['Pending', 'Confirmed', 'Shipped', 'Completed'];
  const PLACEHOLDER = 'images/products/placeholder.svg';


  /* ---------- 1. GUARD ---------------------------------------------------- */
  // Shows "Admins only" instead of the admin tools
  function showGuard(text) {
    adminGuard.hidden = false;
    if (text) {
      document.querySelector('#admin-guard-text').textContent = text;
    }
  }

  async function startAdmin() {
    const session = getSession();
    if (!session) {
      showGuard(null);
      return;
    }
    if (session.role !== 'admin') {
      showGuard('You are logged in as ' + session.username + '. This page is for the admin account only.');
      return;
    }

    // The browser's copy of the login could be old — ask the server
    try {
      const serverSession = await apiRequest('/api/session');
      if (serverSession.role !== 'admin') {
        throw new Error('Not admin');
      }
    } catch (error) {
      showGuard('Your admin session has ended. Please log in again.');
      return;
    }

    adminApp.hidden = false;
    loadSummary();
    loadOrders();
    loadProducts();
  }


  /* ---------- 2. OVERVIEW ------------------------------------------------- */
  async function loadSummary() {
    try {
      const summary = (await apiRequest('/api/admin/summary')).summary;
      const values = {
        pending: summary.orders.Pending,
        customers: summary.customers,
        products: summary.products,
        hidden: summary.hiddenProducts,
        units: summary.unitsInStock
      };
      Object.keys(values).forEach(function (key) {
        document.querySelector('[data-stat="' + key + '"]').textContent = values[key];
      });
    } catch (error) {
      showNotification(error.message);
    }
  }


  /* ---------- 3. ORDERS --------------------------------------------------- */
  async function loadOrders() {
    ordersBody.innerHTML = '<tr><td colspan="10">Loading…</td></tr>';
    try {
      const url = '/api/admin/vieworders?status=' + encodeURIComponent(orderStatus.value);
      const orders = (await apiRequest(url)).orders;
      document.querySelector('#orders-empty').hidden = orders.length > 0;

      let html = '';
      orders.forEach(function (order) {
        html += orderRowHTML(order);
      });
      ordersBody.innerHTML = html;
    } catch (error) {
      ordersBody.innerHTML = '<tr><td colspan="10" class="error">' + error.message + '</td></tr>';
    }
  }

  // Can an order move from "current" to "next"?
  //   Pending → Confirmed → Shipped → Completed (forward only),
  //   or Cancelled from Pending/Confirmed. Finished orders are locked.
  function canMoveTo(current, next) {
    if (current === 'Completed' || current === 'Cancelled') {
      return false;
    }
    if (next === 'Cancelled') {
      return current === 'Pending' || current === 'Confirmed';
    }
    return STATUS_FLOW.indexOf(next) > STATUS_FLOW.indexOf(current);
  }

  // Status dropdown + Update button. Statuses it can't move to are disabled.
  function statusDropdownHTML(order) {
    const locked = order.status === 'Completed' || order.status === 'Cancelled';
    let options = '';

    STATUS_FLOW.concat('Cancelled').forEach(function (status) {
      const isCurrent = status === order.status;
      const allowed = isCurrent || canMoveTo(order.status, status);
      let label = status;
      if (isCurrent) {
        label += ' (current)';
      }
      options += `<option value="${status}"${isCurrent ? ' selected' : ''}${allowed ? '' : ' disabled'}>${label}</option>`;
    });

    return `
      <div class="status-edit">
        <label class="visually-hidden" for="status-${order.orderId}">New status for order #${order.orderId}</label>
        <select id="status-${order.orderId}" data-current="${order.status}"${locked ? ' disabled' : ''}>
          ${options}
        </select>
        <button type="button" class="btn btn-small" data-action="status" data-id="${order.orderId}"${locked ? ' disabled' : ''}>Update</button>
      </div>`;
  }

  // One row in the orders table. data-label is shown on phones,
  // where each row becomes a card (see admin.css).
  function orderRowHTML(order) {
    let items = '';
    order.items.forEach(function (item) {
      items += `<li>${item.name} — ${sizeLabel(item.size)} × ${item.quantity}</li>`;
    });
    const date = new Date(order.orderDate).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' });

    return `
      <tr>
        <td data-label="Order"><strong>#${order.orderId}</strong></td>
        <td data-label="Date">${date}</td>
        <td data-label="Customer">
          ${order.customerName}<br>
          <span class="muted small">${order.customerContact}</span><br>
          <span class="muted small">${order.shippingAddress}</span>
        </td>
        <td data-label="Items"><ul class="item-list">${items}</ul></td>
        <td data-label="Qty">${order.totalQuantity}</td>
        <td data-label="Total">${formatPeso(order.total)}</td>
        <td data-label="Payment">COD · ${order.paymentStatus || '—'}</td>
        <td data-label="Status"><span class="status status-${order.status.toLowerCase()}">${order.status}</span></td>
        <td data-label="Change status">${statusDropdownHTML(order)}</td>
        <td data-label="Delete">
          <button type="button" class="btn btn-small btn-danger" data-action="delete-order" data-id="${order.orderId}" data-status="${order.status}"${order.status === 'Shipped' ? ' disabled title="Out for delivery"' : ''}>Delete</button>
        </td>
      </tr>`;
  }

  // "Delete" button in an order row — asks first
  async function deleteOrderRow(button) {
    const id = button.dataset.id;
    const sure = confirm(
      'Delete order #' + id + ' permanently?\n\n' +
      'This removes the order, its items, payment and shipment from the database. ' +
      'If it was still Pending or Confirmed, its items go back into stock.\n\n' +
      (button.dataset.status === 'Completed' ? 'This order is Completed, so its paid COD record is deleted too.\n\n' : '') +
      'It cannot be undone.'
    );
    if (!sure) {
      return;
    }

    button.disabled = true;
    try {
      const result = (await apiRequest('/api/admin/deleteorder', 'POST', { orderId: Number(id) })).deleted;
      showNotification('Order #' + id + ' was deleted.');
      loadOrders();
      loadSummary();
      if (result.restocked) {
        loadProducts();   // the stock was put back
      }
    } catch (error) {
      showNotification(error.message);
      button.disabled = false;
    }
  }

  // "Update" button in an order row
  async function changeStatus(button) {
    const id = button.dataset.id;
    const select = document.querySelector('#status-' + id);
    const newStatus = select.value;

    if (newStatus === select.dataset.current) {
      showNotification('Choose a different status first.');
      return;
    }
    if (newStatus === 'Cancelled') {
      if (!confirm('Cancel order #' + id + '? Its items go back into stock.')) {
        return;
      }
    }
    if (newStatus === 'Completed') {
      if (!confirm('Mark order #' + id + ' as Completed? This records the COD payment as paid.')) {
        return;
      }
    }

    button.disabled = true;
    try {
      await apiRequest('/api/admin/updateorder', 'POST', { orderId: Number(id), status: newStatus });
      showNotification('Order #' + id + ' is now ' + newStatus + '.');
      loadOrders();
      loadSummary();
      if (newStatus === 'Cancelled') {
        loadProducts();   // the stock was put back
      }
    } catch (error) {
      showNotification(error.message);
      select.value = select.dataset.current;   // put the dropdown back
      button.disabled = false;
    }
  }


  /* ---------- 4. PRODUCTS ------------------------------------------------- */
  async function loadProducts() {
    try {
      const products = (await apiRequest('/api/admin/viewproducts')).products;
      let html = '';
      products.forEach(function (product) {
        html += productRowHTML(product);
      });
      productsBody.innerHTML = html;
      fillCategoryOptions(products);
    } catch (error) {
      productsBody.innerHTML = '<tr><td colspan="4" class="error">' + error.message + '</td></tr>';
    }
  }

  // A number box for each size's stock
  function stockInputsHTML(product) {
    let html = '';
    product.variants.forEach(function (v) {
      html += `
        <div class="stock-cell">
          <label for="stock-${v.variantId}">${sizeLabel(v.size)}</label>
          <input type="number" id="stock-${v.variantId}" min="0" step="1" value="${v.stock}"
                 data-variant="${v.variantId}" data-original="${v.stock}">
        </div>`;
    });
    return html;
  }

  // One row in the products table
  function productRowHTML(p) {
    let stockInputs = stockInputsHTML(p);
    let saveStockButton = '<button type="button" class="btn btn-small btn-outline" data-action="stock">Save stock</button>';
    if (!stockInputs) {
      stockInputs = '<span class="muted small">No sizes</span>';
      saveStockButton = '';
    }

    let visibility = '<span class="status status-completed">Visible</span>';
    let visibilityButton = 'Hide from shop';
    if (p.isHidden) {
      visibility = '<span class="status status-cancelled">Hidden</span>';
      visibilityButton = 'Show in shop';
    }

    return `
      <tr class="${p.isHidden ? 'is-hidden' : ''}" data-id="${p.productId}" data-name="${p.name}">
        <td data-label="Product">
          <div class="product-cell">
            <img src="${p.imageUrl || PLACEHOLDER}" alt="${p.name} thumbnail" width="56" height="56">
            <div>
              <strong>${p.name}</strong><br>
              <span class="muted small">${p.category} · ID ${p.productId}</span>
            </div>
          </div>
          <div class="inline-edit image-edit">
            <label class="visually-hidden" for="image-${p.productId}">Image for ${p.name}</label>
            <input type="text" id="image-${p.productId}" maxlength="255" placeholder="images/products/file.png" value="${p.imageUrl || ''}">
            <button type="button" class="btn btn-small btn-outline" data-action="image">Save image</button>
          </div>
        </td>
        <td data-label="Price (₱)">
          <div class="inline-edit">
            <label class="visually-hidden" for="price-${p.productId}">Price for ${p.name}</label>
            <input type="number" id="price-${p.productId}" min="1" step="0.01" value="${p.price.toFixed(2)}">
            <button type="button" class="btn btn-small" data-action="price">Save</button>
          </div>
        </td>
        <td data-label="Stock per size">
          <div class="stock-row">${stockInputs}</div>
          ${saveStockButton}
          <p class="muted small">${p.totalStock} in stock</p>
        </td>
        <td data-label="Visibility">
          ${visibility}
          <button type="button" class="btn btn-small btn-outline" data-action="visibility">${visibilityButton}</button>
          <button type="button" class="btn btn-small btn-danger" data-action="delete">Delete permanently</button>
        </td>
      </tr>`;
  }

  // Hide / show button
  async function toggleVisibility(row, id) {
    const hide = !row.classList.contains('is-hidden');
    await apiRequest('/api/admin/updateproduct', 'POST', { productId: id, isHidden: hide });
    if (hide) {
      showNotification('Product hidden from the shop.');
    } else {
      showNotification('Product is visible in the shop again.');
    }
  }

  // "Delete permanently" — asks first. Returns false if the admin said no.
  async function deleteProductRow(row, id) {
    const name = row.dataset.name;
    const sure = confirm(
      'Delete "' + name + '" permanently?\n\n' +
      'This removes the product and all its sizes from the database and the shop. ' +
      'It cannot be undone.\n\n' +
      'Products that are still in an order cannot be deleted. Use "Hide from shop", or delete those orders first.'
    );
    if (!sure) {
      return false;
    }
    await apiRequest('/api/admin/deleteproduct', 'POST', { productId: id });
    showNotification('"' + name + '" was deleted.');
    return true;
  }

  // "Save" next to the price
  async function savePrice(row, id) {
    const price = row.querySelector('#price-' + id).value;
    if (price === '' || Number(price) <= 0) {
      throw new Error('Price must be more than 0.');
    }
    await apiRequest('/api/admin/updateproduct', 'POST', { productId: id, price: Number(price) });
    showNotification('Price saved.');
  }

  // "Save image"
  async function saveImage(row, id) {
    const imageUrl = row.querySelector('#image-' + id).value.trim();
    await apiRequest('/api/admin/updateproduct', 'POST', { productId: id, imageUrl: imageUrl });
    if (imageUrl) {
      showNotification('Image saved.');
    } else {
      showNotification('Image removed — the placeholder will show.');
    }
  }

  // "Save stock" — only sends the sizes that changed
  async function saveStock(row) {
    const changed = Array.from(row.querySelectorAll('[data-variant]')).filter(function (input) {
      return input.value !== input.dataset.original;
    });
    if (changed.length === 0) {
      throw new Error('No stock numbers were changed.');
    }

    for (const input of changed) {
      const stock = Number(input.value);
      if (input.value === '' || !Number.isInteger(stock) || stock < 0) {
        throw new Error('Stock must be a whole number of 0 or more.');
      }
      await apiRequest('/api/admin/updatestock', 'POST', { variantId: Number(input.dataset.variant), stock: stock });
    }

    let message = 'Stock saved for ' + changed.length + ' size';
    if (changed.length !== 1) {
      message += 's';
    }
    showNotification(message + '.');
  }

  // Any button in the products table
  async function handleProductButton(button) {
    const row = button.closest('tr');
    const id = Number(row.dataset.id);
    const action = button.dataset.action;
    button.disabled = true;

    try {
      if (action === 'delete') {
        const deleted = await deleteProductRow(row, id);
        if (!deleted) {
          button.disabled = false;   // the admin pressed Cancel
          return;
        }
      }
      if (action === 'visibility') {
        await toggleVisibility(row, id);
      }
      if (action === 'price') {
        await savePrice(row, id);
      }
      if (action === 'image') {
        await saveImage(row, id);
      }
      if (action === 'stock') {
        await saveStock(row);
      }
      loadProducts();   // redraw with the new values from the database
      loadSummary();
    } catch (error) {
      showNotification(error.message);
      button.disabled = false;
    }
  }


  /* ---------- 5. ADD PRODUCT ---------------------------------------------- */
  // Category suggestions (the dropdown arrow on the Category box)
  function fillCategoryOptions(products) {
    const names = [];
    products.forEach(function (p) {
      if (!names.includes(p.category)) {
        names.push(p.category);
      }
    });

    let html = '';
    names.forEach(function (name) {
      html += `<option value="${name}">`;
    });
    document.querySelector('#category-options').innerHTML = html;
  }

  // Reads the stock boxes. Blank = that size isn't made.
  function readStockBySize() {
    const stockBySize = {};
    let allWholeNumbers = true;

    SIZES.forEach(function (size) {
      const value = document.querySelector('#new-stock-' + size).value;
      if (value === '') {
        return;
      }
      if (!Number.isInteger(Number(value)) || Number(value) < 0) {
        allWholeNumbers = false;
      }
      stockBySize[size] = Number(value);
    });

    return { stockBySize: stockBySize, allWholeNumbers: allWholeNumbers };
  }

  // Green or red message above the form
  function showAddMessage(text, isSuccess) {
    addMessage.hidden = false;
    addMessage.textContent = text;
    if (isSuccess) {
      addMessage.className = 'form-message success';
    } else {
      addMessage.className = 'form-message fail';
    }
  }

  async function submitNewProduct(event) {
    event.preventDefault();
    addMessage.hidden = true;

    const name = document.querySelector('#new-name');
    const category = document.querySelector('#new-category');
    const price = document.querySelector('#new-price');
    const color = document.querySelector('#new-color');
    const stockError = document.querySelector('#new-stock-error');
    const stock = readStockBySize();

    if (!stock.allWholeNumbers) {
      stockError.textContent = 'Stock must be whole numbers of 0 or more.';
    } else if (Object.keys(stock.stockBySize).length === 0) {
      stockError.textContent = 'Fill in stock for at least one size.';
    } else {
      stockError.textContent = '';
    }

    // "&" so every field is checked and every error shows
    const fieldsValid =
      checkField(name, name.value.trim() !== '', 'Please enter a product name.') &
      checkField(category, category.value.trim() !== '', 'Please enter or pick a category.') &
      checkField(price, Number(price.value) > 0, 'Price must be more than 0.') &
      checkField(color, color.value.trim() !== '', 'Please enter a colour.');

    if (!fieldsValid || stockError.textContent !== '') {
      const firstProblem = addForm.querySelector('.invalid') || document.querySelector('#new-stock-S');
      firstProblem.focus();
      return;
    }

    const newProduct = {
      name: name.value.trim(),
      categoryName: category.value.trim(),
      price: Number(price.value),
      color: color.value.trim(),
      imageUrl: document.querySelector('#new-image').value.trim(),
      description: document.querySelector('#new-description').value.trim(),
      stockBySize: stock.stockBySize
    };

    try {
      const product = (await apiRequest('/api/admin/addproduct', 'POST', newProduct)).product;
      showAddMessage('“' + product.productName + '” was added (ID ' + product.productId + '). It is now visible in the shop.', true);
      addForm.reset();
      loadProducts();
      loadSummary();
    } catch (error) {
      showAddMessage(error.message, false);
    }
  }


  /* ---------- 6. START ---------------------------------------------------- */
  orderStatus.addEventListener('change', loadOrders);

  document.querySelector('#refresh-orders').addEventListener('click', function () {
    loadOrders();
    loadSummary();
  });

  ordersBody.addEventListener('click', function (event) {
    const statusButton = event.target.closest('[data-action="status"]');
    if (statusButton) {
      changeStatus(statusButton);
    }
    const deleteButton = event.target.closest('[data-action="delete-order"]');
    if (deleteButton) {
      deleteOrderRow(deleteButton);
    }
  });

  productsBody.addEventListener('click', function (event) {
    const button = event.target.closest('[data-action]');
    if (button) {
      handleProductButton(button);
    }
  });

  addForm.addEventListener('submit', submitNewProduct);

  startAdmin();
}

if (document.body.dataset.page === 'admin') {
  initAdmin();
}
