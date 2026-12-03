// CSRF-Schutz und Flash-Meldungen.
const crypto = require('node:crypto');

// Jedes Formular enthält ein verstecktes Feld _csrf (siehe views/partials/csrf.ejs).
// POST-Requests ohne gültiges Token werden abgewiesen.
function csrf(req, res, next) {
  if (!req.session.csrfToken) req.session.csrfToken = crypto.randomBytes(24).toString('hex');
  res.locals.csrfToken = req.session.csrfToken;
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  // Datei-Uploads (multipart) werden erst nach multer geprüft -> verifyCsrf in der Route
  if (req.is('multipart/form-data')) return next();
  return verifyCsrf(req, res, next);
}

function verifyCsrf(req, res, next) {
  const sent = String((req.body && req.body._csrf) || req.get('x-csrf-token') || '');
  const expected = req.session.csrfToken || '';
  if (sent.length === expected.length && sent.length > 0 && crypto.timingSafeEqual(Buffer.from(sent), Buffer.from(expected))) return next();
  res.status(403).render('error', { title: 'Sitzung abgelaufen', message: 'Das Formular ist abgelaufen. Bitte laden Sie die Seite neu und versuchen Sie es erneut.' });
}

// req.flash('success' | 'error' | 'info', text) -> wird beim nächsten Seitenaufruf angezeigt
function flash(req, res, next) {
  req.flash = (type, message) => { (req.session.flash ||= []).push({ type, message }); };
  res.locals.flash = req.session.flash || [];
  delete req.session.flash;
  next();
}

module.exports = { csrf, verifyCsrf, flash };
