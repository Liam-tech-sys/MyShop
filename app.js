// MyShop storefront script
const $ = (s) => document.querySelector(s);
// Escape text before putting it in HTML so nobody can inject scripts (XSS).
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => '₦' + Number(n).toLocaleString();

let products = [];
let user = null;
let token = localStorage.getItem('token');
let cart = JSON.parse(localStorage.getItem('cart') || '[]'); // [{id, qty}]
let signupMode = false;

async function api(url, method = 'GET', body) {
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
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

// ---------- products ----------
async function loadProducts() {
  products = await api('/api/products');
  renderProducts();
  renderCart();
}

function renderProducts() {
  const q = $('#search').value.toLowerCase();
  const list = products.filter((p) => p.name.toLowerCase().includes(q));
  $('#products').innerHTML = list.map((p) => `
    <article class="card">
      <div class="img">${p.image ? `<img src="${esc(p.image)}" alt="${esc(p.name)}">` : '🛍️'}</div>
      <h3>${esc(p.name)}</h3>
      <p class="desc">${esc(p.description || '')}</p>
      <div class="row"><strong>${money(p.price)}</strong><span class="stock">${p.stock > 0 ? p.stock + ' left' : 'Out of stock'}</span></div>
      <button data-add="${esc(p.id)}" ${p.stock < 1 ? 'disabled' : ''}>Add to cart</button>
    </article>`).join('') || '<p>No products match your search.</p>';
}

// ---------- cart ----------
function saveCart() {
  localStorage.setItem('cart', JSON.stringify(cart));
  renderCart();
}

function addToCart(id) {
  const product = products.find((p) => p.id === id);
  if (!product) return;
  const line = cart.find((c) => c.id === id);
  const current = line ? line.qty : 0;
  if (current >= product.stock) return toast('No more stock for this item.');
  if (line) line.qty++; else cart.push({ id, qty: 1 });
  saveCart();
  toast('Added to cart');
}

function renderCart() {
  // drop items that no longer exist
  cart = cart.filter((c) => products.some((p) => p.id === c.id));
  const count = cart.reduce((n, c) => n + c.qty, 0);
  $('#cartCount').textContent = count;
  let total = 0;
  $('#cartItems').innerHTML = cart.map((c) => {
    const p = products.find((x) => x.id === c.id);
    total += p.price * c.qty;
    return `<div class="cart-line">
      <div><strong>${esc(p.name)}</strong><br>${money(p.price)}</div>
      <div class="qty">
        <button data-dec="${esc(c.id)}" aria-label="Decrease">−</button>
        <span>${c.qty}</span>
        <button data-inc="${esc(c.id)}" aria-label="Increase">+</button>
      </div>
      <button class="link" data-rm="${esc(c.id)}">Remove</button>
    </div>`;
  }).join('') || '<p>Your cart is empty. Add something from the shop.</p>';
  $('#cartTotal').textContent = money(total);
  $('#checkoutForm').hidden = cart.length === 0;
}

$('#cartItems').addEventListener('click', (e) => {
  const inc = e.target.dataset.inc, dec = e.target.dataset.dec, rm = e.target.dataset.rm;
  if (inc) addToCart(inc);
  if (dec) {
    const line = cart.find((c) => c.id === dec);
    if (line && --line.qty <= 0) cart = cart.filter((c) => c.id !== dec);
    saveCart();
  }
  if (rm) { cart = cart.filter((c) => c.id !== rm); saveCart(); }
});

$('#products').addEventListener('click', (e) => { if (e.target.dataset.add) addToCart(e.target.dataset.add); });
$('#search').addEventListener('input', renderProducts);
$('#cartBtn').addEventListener('click', () => { $('#cart').hidden = false; });
$('#closeCart').addEventListener('click', () => { $('#cart').hidden = true; });

$('#checkoutForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!user) { openAuth(false); return toast('Log in to place your order.'); }
  try {
    await api('/api/orders', 'POST', {
      items: cart.map((c) => ({ productId: c.id, qty: c.qty })),
      address: $('#address').value,
      phone: $('#phone').value
    });
    cart = [];
    saveCart();
    $('#checkoutForm').reset();
    $('#cart').hidden = true;
    await loadProducts();
    toast('Order placed. Pay when it arrives.');
    showOrders();
  } catch (err) {
    toast(err.message);
  }
});

// ---------- auth ----------
function updateNav() {
  $('#authBtn').textContent = user ? 'Log out (' + user.name.split(' ')[0] + ')' : 'Log in';
  $('#ordersLink').hidden = !user;
  $('#adminLink').hidden = !(user && user.role === 'admin');
}

async function restoreSession() {
  if (!token) return updateNav();
  try {
    user = (await api('/api/me')).user;
  } catch {
    token = null;
    localStorage.removeItem('token');
  }
  updateNav();
}

function openAuth(signup) {
  signupMode = signup;
  $('#authTitle').textContent = signup ? 'Create account' : 'Log in';
  $('#authSubmit').textContent = signup ? 'Create account' : 'Log in';
  $('#authToggle').textContent = signup ? 'Have an account? Log in' : 'New here? Create an account';
  $('#nameField').hidden = !signup;
  $('#name').required = signup;
  $('#authError').textContent = '';
  $('#authModal').hidden = false;
}

$('#authBtn').addEventListener('click', async () => {
  if (!user) return openAuth(false);
  try { await api('/api/logout', 'POST'); } catch {}
  token = null; user = null;
  localStorage.removeItem('token');
  updateNav();
  showShop();
  toast('Logged out');
});
$('#authToggle').addEventListener('click', () => openAuth(!signupMode));
$('#authCancel').addEventListener('click', () => { $('#authModal').hidden = true; });

$('#authForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const data = await api(signupMode ? '/api/register' : '/api/login', 'POST', {
      name: $('#name').value,
      email: $('#email').value,
      password: $('#password').value
    });
    token = data.token;
    user = data.user;
    localStorage.setItem('token', token);
    $('#authForm').reset();
    $('#authModal').hidden = true;
    updateNav();
    toast('Welcome, ' + user.name.split(' ')[0]);
  } catch (err) {
    $('#authError').textContent = err.message;
  }
});

// ---------- orders ----------
function showShop() { $('#ordersView').hidden = true; $('#shopView').hidden = false; }

async function showOrders() {
  if (!user) return openAuth(false);
  $('#shopView').hidden = true;
  $('#ordersView').hidden = false;
  const orders = await api('/api/orders/mine');
  $('#orders').innerHTML = orders.map((o) => `
    <div class="order">
      <header>
        <strong>Order ${esc(o.id.slice(0, 8))}</strong>
        <span class="status ${esc(o.status)}">${esc(o.status)}</span>
      </header>
      <small>${new Date(o.createdAt).toLocaleString()} · ${esc(o.payment)}</small>
      <ul>${o.items.map((i) => `<li>${esc(i.name)} × ${i.qty} — ${money(i.price * i.qty)}</li>`).join('')}</ul>
      <strong>Total: ${money(o.total)}</strong>
      <p>Deliver to: ${esc(o.address)} (${esc(o.phone)})</p>
    </div>`).join('') || '<p>You have not placed any orders yet.</p>';
}

$('#ordersLink').addEventListener('click', showOrders);
$('#backToShop').addEventListener('click', showShop);

// ---------- start ----------
restoreSession();
loadProducts();
