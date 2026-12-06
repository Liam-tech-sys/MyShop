// MyShop backend: Node.js + Express. Data is stored in db.json (no database install needed).
const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const app = express();
const PORT = process.env.PORT || 3000;
const DB_FILE = path.join(__dirname, 'db.json');

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ---------- tiny file database ----------
function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}
function checkPassword(password, stored) {
  const [salt, hash] = stored.split(':');
  const test = crypto.scryptSync(password, salt, 64);
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), test);
}
function uid() {
  return crypto.randomBytes(8).toString('hex');
}

let db;
function saveDB() {
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
}
function loadDB() {
  if (fs.existsSync(DB_FILE)) {
    db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    return;
  }
  db = {
    users: [
      // Default admin. CHANGE THIS PASSWORD before putting the site online.
      { id: uid(), name: 'Admin', email: 'admin@myshop.com', password: hashPassword('admin123'), role: 'admin' }
    ],
    products: [
      { id: uid(), name: 'Wireless Earbuds', description: 'Bluetooth earbuds with charging case.', price: 15000, stock: 20, image: '' },
      { id: uid(), name: 'Canvas Backpack', description: 'Strong everyday bag with laptop pocket.', price: 12500, stock: 15, image: '' },
      { id: uid(), name: 'Stainless Water Bottle', description: 'Keeps drinks cold for 12 hours.', price: 6000, stock: 40, image: '' },
      { id: uid(), name: 'Desk Lamp', description: 'LED lamp with adjustable brightness.', price: 9000, stock: 12, image: '' }
    ],
    orders: [],
    sessions: {}
  };
  saveDB();
}
loadDB();

// ---------- auth helpers ----------
function auth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  const userId = db.sessions[token];
  const user = db.users.find((u) => u.id === userId);
  if (!user) return res.status(401).json({ error: 'Please log in first.' });
  req.user = user;
  req.token = token;
  next();
}
function adminOnly(req, res, next) {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admins only.' });
  next();
}
const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email, role: u.role });

// ---------- auth routes ----------
app.post('/api/register', (req, res) => {
  const name = String(req.body.name || '').trim();
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  if (!name || !email.includes('@')) return res.status(400).json({ error: 'Enter your name and a valid email.' });
  if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  if (db.users.some((u) => u.email === email)) return res.status(400).json({ error: 'That email is already registered.' });

  const user = { id: uid(), name, email, password: hashPassword(password), role: 'customer' };
  db.users.push(user);
  const token = crypto.randomBytes(24).toString('hex');
  db.sessions[token] = user.id;
  saveDB();
  res.json({ token, user: publicUser(user) });
});

app.post('/api/login', (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const user = db.users.find((u) => u.email === email);
  if (!user || !checkPassword(password, user.password)) {
    return res.status(401).json({ error: 'Wrong email or password.' });
  }
  const token = crypto.randomBytes(24).toString('hex');
  db.sessions[token] = user.id;
  saveDB();
  res.json({ token, user: publicUser(user) });
});

app.post('/api/logout', auth, (req, res) => {
  delete db.sessions[req.token];
  saveDB();
  res.json({ ok: true });
});

app.get('/api/me', auth, (req, res) => res.json({ user: publicUser(req.user) }));

// ---------- products ----------
app.get('/api/products', (req, res) => res.json(db.products));

function readProduct(body) {
  const name = String(body.name || '').trim();
  const price = Number(body.price);
  const stock = parseInt(body.stock, 10);
  if (!name) return { error: 'Product name is required.' };
  if (!(price >= 0)) return { error: 'Enter a valid price.' };
  if (!(stock >= 0)) return { error: 'Enter a valid stock number.' };
  return {
    value: {
      name,
      description: String(body.description || '').trim(),
      price,
      stock,
      image: String(body.image || '').trim()
    }
  };
}

app.post('/api/products', auth, adminOnly, (req, res) => {
  const { error, value } = readProduct(req.body);
  if (error) return res.status(400).json({ error });
  const product = { id: uid(), ...value };
  db.products.push(product);
  saveDB();
  res.json(product);
});

app.put('/api/products/:id', auth, adminOnly, (req, res) => {
  const product = db.products.find((p) => p.id === req.params.id);
  if (!product) return res.status(404).json({ error: 'Product not found.' });
  const { error, value } = readProduct(req.body);
  if (error) return res.status(400).json({ error });
  Object.assign(product, value);
  saveDB();
  res.json(product);
});

app.delete('/api/products/:id', auth, adminOnly, (req, res) => {
  const before = db.products.length;
  db.products = db.products.filter((p) => p.id !== req.params.id);
  if (db.products.length === before) return res.status(404).json({ error: 'Product not found.' });
  saveDB();
  res.json({ ok: true });
});

// ---------- orders (pay on delivery) ----------
app.post('/api/orders', auth, (req, res) => {
  const { items, address, phone } = req.body;
  if (!Array.isArray(items) || items.length === 0) return res.status(400).json({ error: 'Your cart is empty.' });
  if (!String(address || '').trim() || !String(phone || '').trim()) {
    return res.status(400).json({ error: 'Enter your delivery address and phone number.' });
  }

  const lines = [];
  let total = 0;
  for (const item of items) {
    const product = db.products.find((p) => p.id === item.productId);
    const qty = parseInt(item.qty, 10);
    if (!product || !(qty >= 1 && qty <= 99)) return res.status(400).json({ error: 'Invalid item in cart.' });
    if (product.stock < qty) return res.status(400).json({ error: `Only ${product.stock} of "${product.name}" left.` });
    // Price is always taken from the server, never from the browser.
    lines.push({ productId: product.id, name: product.name, price: product.price, qty });
    total += product.price * qty;
  }
  // Only reduce stock after every line passed the checks.
  for (const line of lines) {
    db.products.find((p) => p.id === line.productId).stock -= line.qty;
  }

  const order = {
    id: uid(),
    userId: req.user.id,
    customerName: req.user.name,
    customerEmail: req.user.email,
    items: lines,
    total,
    address: String(address).trim(),
    phone: String(phone).trim(),
    payment: 'Pay on delivery',
    status: 'pending',
    createdAt: new Date().toISOString()
  };
  db.orders.push(order);
  saveDB();
  res.json(order);
});

app.get('/api/orders/mine', auth, (req, res) => {
  res.json(db.orders.filter((o) => o.userId === req.user.id).reverse());
});

app.get('/api/orders', auth, adminOnly, (req, res) => res.json([...db.orders].reverse()));

app.patch('/api/orders/:id', auth, adminOnly, (req, res) => {
  const order = db.orders.find((o) => o.id === req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found.' });
  const allowed = ['pending', 'confirmed', 'delivered', 'cancelled'];
  if (!allowed.includes(req.body.status)) return res.status(400).json({ error: 'Invalid status.' });
  order.status = req.body.status;
  saveDB();
  res.json(order);
});

app.listen(PORT, () => console.log(`MyShop running at http://localhost:${PORT}`));
