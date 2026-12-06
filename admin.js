// MyShop admin script
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => '₦' + Number(n).toLocaleString();
const token = localStorage.getItem('token');
let products = [];
let editingId = null;

async function api(url, method = 'GET', body) {
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Something went wrong.');
  return data;
}

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 2500);
}

async function init() {
  try {
    const { user } = await api('/api/me');
    if (user.role !== 'admin') throw new Error('not admin');
  } catch {
    $('#denied').hidden = false;
    return;
  }
  $('#adminArea').hidden = false;
  await loadProducts();
  await loadOrders();
}

async function loadProducts() {
  products = await api('/api/products');
  $('#productRows').innerHTML = products.map((p) => `
    <tr>
      <td>${esc(p.name)}</td>
      <td>${money(p.price)}</td>
      <td>${p.stock}</td>
      <td>
        <button class="link" data-edit="${esc(p.id)}">Edit</button>
        <button class="link" data-del="${esc(p.id)}">Delete</button>
      </td>
    </tr>`).join('') || '<tr><td colspan="4">No products yet.</td></tr>';
}

function resetForm() {
  editingId = null;
  $('#productForm').reset();
  $('#formTitle').textContent = 'Add a product';
  $('#saveBtn').textContent = 'Add product';
  $('#cancelEdit').hidden = true;
}

$('#productRows').addEventListener('click', async (e) => {
  const edit = e.target.dataset.edit, del = e.target.dataset.del;
  if (edit) {
    const p = products.find((x) => x.id === edit);
    editingId = p.id;
    $('#pName').value = p.name;
    $('#pPrice').value = p.price;
    $('#pStock').value = p.stock;
    $('#pImage').value = p.image || '';
    $('#pDesc').value = p.description || '';
    $('#formTitle').textContent = 'Edit product';
    $('#saveBtn').textContent = 'Save changes';
    $('#cancelEdit').hidden = false;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  if (del && confirm('Delete this product?')) {
    try { await api('/api/products/' + del, 'DELETE'); toast('Product deleted'); loadProducts(); }
    catch (err) { toast(err.message); }
  }
});

$('#cancelEdit').addEventListener('click', resetForm);

$('#productForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const body = {
    name: $('#pName').value,
    price: $('#pPrice').value,
    stock: $('#pStock').value,
    image: $('#pImage').value,
    description: $('#pDesc').value
  };
  try {
    if (editingId) await api('/api/products/' + editingId, 'PUT', body);
    else await api('/api/products', 'POST', body);
    toast(editingId ? 'Changes saved' : 'Product added');
    resetForm();
    loadProducts();
  } catch (err) {
    toast(err.message);
  }
});

async function loadOrders() {
  const orders = await api('/api/orders');
  $('#orderRows').innerHTML = orders.map((o) => `
    <tr>
      <td>${esc(o.customerName)}<br><small>${esc(o.customerEmail)}</small></td>
      <td>${o.items.map((i) => esc(i.name) + ' × ' + i.qty).join('<br>')}</td>
      <td>${money(o.total)}</td>
      <td>${esc(o.address)}<br><small>${esc(o.phone)}</small></td>
      <td>
        <select data-order="${esc(o.id)}">
          ${['pending', 'confirmed', 'delivered', 'cancelled'].map((s) => `<option ${s === o.status ? 'selected' : ''}>${s}</option>`).join('')}
        </select>
      </td>
    </tr>`).join('') || '<tr><td colspan="5">No orders yet.</td></tr>';
}

$('#orderRows').addEventListener('change', async (e) => {
  if (!e.target.dataset.order) return;
  try { await api('/api/orders/' + e.target.dataset.order, 'PATCH', { status: e.target.value }); toast('Order updated'); }
  catch (err) { toast(err.message); }
});

init();
