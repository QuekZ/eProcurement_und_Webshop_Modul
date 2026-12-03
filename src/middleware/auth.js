// Anmeldung von Kunden (Shop) und Backoffice-Benutzern (Admin) – getrennt in der Session.
const customers = require('../domain/customers');
const users = require('../domain/users');

// Lädt den Kunden bei jedem Request frisch aus der DB (z. B. falls er inzwischen gesperrt wurde).
function loadCustomer(req, res, next) {
  req.customer = null;
  if (req.session.customerId) {
    const customer = customers.getById(req.session.customerId);
    if (customer && customer.status !== 'blocked') req.customer = customer;
    else delete req.session.customerId;
  }
  res.locals.customer = req.customer;
  next();
}

function loadAdmin(req, res, next) {
  req.admin = req.session.adminId ? users.getById(req.session.adminId) : null;
  res.locals.admin = req.admin;
  next();
}

function requireCustomer(req, res, next) {
  if (req.customer) return next();
  req.flash('info', 'Bitte melden Sie sich an.');
  res.redirect(`/konto/login?next=${encodeURIComponent(req.originalUrl)}`);
}

function requireAdmin(req, res, next) {
  if (req.admin) return next();
  res.redirect('/admin/login');
}

// requireRole('admin') – nur Administratoren; Redakteure (editor) werden abgewiesen.
const requireRole = (...roles) => (req, res, next) => {
  if (req.admin && roles.includes(req.admin.role)) return next();
  res.status(403).render('admin/forbidden', { title: 'Keine Berechtigung' });
};

module.exports = { loadCustomer, loadAdmin, requireCustomer, requireAdmin, requireRole };
