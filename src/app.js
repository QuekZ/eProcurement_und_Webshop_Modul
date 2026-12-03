// Express-Anwendung: Middleware-Kette und Routen.
// Reihenfolge ist wichtig – jede Middleware baut auf der vorherigen auf.
const path = require('node:path');
const express = require('express');
const session = require('express-session');
const helmet = require('helmet');
const config = require('./config');
require('./db/database'); // legt Tabellen an, falls nötig

const { flash, csrf } = require('./middleware/security');
const { loadCustomer, loadAdmin } = require('./middleware/auth');
const { attachAccess } = require('./middleware/marketAccess');
const locals = require('./middleware/locals');

const app = express();
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.set('trust proxy', 1);

// 1. Sicherheits-Header (Content-Security-Policy etc.)
app.use(helmet({ contentSecurityPolicy: { directives: { upgradeInsecureRequests: null } } }));
// 2. Statische Dateien (CSS, JS, Produktbilder)
app.use(express.static(path.join(config.ROOT, 'public')));
// 3. Formulardaten und JSON parsen
app.use(express.urlencoded({ extended: true, limit: '1mb' }));
app.use(express.json({ limit: '1mb' }));

// 4. Partner-API (eigene Authentifizierung per API-Key, daher vor Session/CSRF)
app.use('/api', require('./routes/api'));

// 5. Session (Warenkorb, Login)
app.use(session({
  name: 'eshop.sid',
  secret: config.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', secure: config.IS_PROD, maxAge: 7 * 24 * 3600 * 1000 },
}));
// 6. Flash-Meldungen, angemeldete Personen, Marktzugang, Template-Variablen, CSRF
app.use(flash);
app.use(loadCustomer);
app.use(loadAdmin);
app.use(attachAccess);
app.use(locals);
app.use(csrf);

// 7. Routen
app.use('/admin', require('./routes/admin'));
app.use('/konto', require('./routes/account'));
app.use('/support', require('./routes/support'));
app.use('/', require('./routes/cart'));
app.use('/', require('./routes/shop'));

// 8. 404 und Fehlerbehandlung
app.use((req, res) => res.status(404).render('error', { title: 'Seite nicht gefunden', message: 'Die angeforderte Seite existiert nicht.' }));
app.use((err, req, res, _next) => {
  if (err.status !== 400) console.error(err);
  // API-Aufrufe (und Fehler vor dem Laden der Template-Variablen) bekommen JSON statt HTML
  if (req.originalUrl.startsWith('/api') || !res.locals.settings) {
    return res.status(err.status || 500).json({ error: err.status === 400 ? 'Ungültige Anfrage.' : 'Interner Fehler.' });
  }
  res.status(err.status || 500).render('error', { title: 'Fehler', message: config.IS_PROD ? 'Ein unerwarteter Fehler ist aufgetreten.' : err.message });
});

module.exports = app;
