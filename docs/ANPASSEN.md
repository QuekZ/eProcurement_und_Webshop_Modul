# Selbst anpassen

Praktische Anleitungen für typische Änderungen. Nach Code-Änderungen den Server neu starten – oder gleich mit `npm run dev` arbeiten, dann passiert das automatisch.

**Inhalt**
- [Was geht ohne Programmieren?](#was-geht-ohne-programmieren)
- [Design ändern](#design-ändern)
- [Texte und Seiten ändern](#texte-und-seiten-ändern)
- [Neue Einstellung hinzufügen](#neue-einstellung-hinzufügen)
- [Neues Produktfeld hinzufügen](#neues-produktfeld-hinzufügen)
- [Neue Produktart (Objekttyp)](#neue-produktart-objekttyp)
- [Neue Zahlungsart](#neue-zahlungsart)
- [Produktberater-Gewichte ändern](#produktberater-gewichte-ändern)
- [Neue Seite / Route](#neue-seite--route)
- [Neuer Bereich im Admin-Panel](#neuer-bereich-im-admin-panel)
- [Datenbank ansehen und zurücksetzen](#datenbank-ansehen-und-zurücksetzen)
- [Konfiguration über Umgebungsvariablen](#konfiguration-über-umgebungsvariablen)
- [Deployment](#deployment)
- [Fehlersuche](#fehlersuche)

---

## Was geht ohne Programmieren?

Im **Admin-Panel** (`/admin`):

| Was | Wo |
|---|---|
| Produkte anlegen, bearbeiten, löschen, deaktivieren, Bilder hochladen | Produkte |
| Kategorien, Anbieter, FAQ | jeweiliger Menüpunkt |
| Shop-Name, Slogan, Währung, MwSt.-Satz, Versandkosten, Versandkostenfrei-Grenze | Einstellungen |
| Marktzugang offen/beschränkt/geschlossen | Einstellungen → Marktzugang |
| Zahlungsarten an/aus, Bonitätsstufen für Rechnungskauf, Bankverbindung | Einstellungen → Zahlung |
| AGB, Widerrufsbelehrung, Datenschutz, Impressum | Einstellungen → Rechtliches |
| EDI-Kennungen (GLN), API-Schlüssel | Einstellungen → Schnittstellen |
| Mitarbeiter anlegen (Rolle Admin oder Datenpflege) | Benutzer |

## Design ändern

Alle Farben, Rundungen und Schriften stehen als CSS-Variablen ganz oben in [public/css/style.css](../public/css/style.css):

```css
:root {
  --primary: #1f6feb;      /* Hauptfarbe: Buttons, Links */
  --accent: #f08c2b;       /* Warenkorb-Badge */
  --radius: 10px;          /* Eckenrundung */
  --font: system-ui, …;    /* Schriftart */
  --type-digital: #2f7de1; /* Badge-Farben der Produktarten */
}
```

Den Kopfbereich (Logo, Navigation) ändert man in [src/views/partials/header.ejs](../src/views/partials/header.ejs), den Fußbereich in `footer.ejs`. Ein Logo-Bild z. B. nach `public/img/logo.png` legen und im Header `<a class="logo" href="/"><img src="/img/logo.png" alt="…"></a>` einsetzen.

> Wegen der Content-Security-Policy funktioniert kein Inline-JavaScript (`onclick="…"`). Eigene Skripte gehören in [public/js/app.js](../public/js/app.js).

## Texte und Seiten ändern

- Seitentexte stehen direkt in den Templates unter `src/views/` (z. B. Startseite: `home.ejs`).
- `<%= wert %>` gibt einen Wert **escaped** aus (sicher), `<%- … %>` gibt rohes HTML aus – nur für eingebundene Partials verwenden.
- Rechtstexte werden im Admin gepflegt und unter `/seite/agb`, `/seite/widerruf`, `/seite/datenschutz`, `/seite/impressum` angezeigt.

## Neue Einstellung hinzufügen

Beispiel: ein **Mindestbestellwert**.

1. In [src/domain/settings.js](../src/domain/settings.js) im Array `SCHEMA` ergänzen – das Admin-Formular erscheint automatisch:
   ```js
   { key: 'min_order_cents', group: 'Preise & Versand', label: 'Mindestbestellwert', type: 'money', default: '0' },
   ```
   Typen: `text`, `textarea`, `number`, `money` (wird in Cent gespeichert), `select`, `multiselect` (jeweils mit `options`).
2. Den Wert in der Logik verwenden, z. B. in `place()` in [src/domain/orders.js](../src/domain/orders.js):
   ```js
   if (cart.totals.subtotal < settings.getInt('min_order_cents')) throw new Error('Mindestbestellwert nicht erreicht.');
   ```
   In Templates steht jede Einstellung als `settings.<key>` zur Verfügung.

## Neues Produktfeld hinzufügen

Beispiel: **EAN/GTIN**.

1. **Datenbank:** In [src/db/schema.sql](../src/db/schema.sql) in `products` die Spalte `ean TEXT,` ergänzen (für neue Datenbanken).
   Da das Schema nur fehlende *Tabellen* anlegt, zusätzlich in [src/db/database.js](../src/db/database.js) die Liste `ADDED_COLUMNS` erweitern – dann wird die Spalte in bestehenden Datenbanken beim nächsten Start automatisch angelegt, ohne Datenverlust:
   ```js
   ['products', 'ean', 'TEXT'],
   ```
2. **Admin-Formular:** In [src/views/admin/products/form.ejs](../src/views/admin/products/form.ejs) ein Feld ergänzen:
   ```html
   <div class="field"><label for="ean">EAN</label><input type="text" id="ean" name="ean" value="<%= product.ean || '' %>"></div>
   ```
3. **Speichern:** In [src/routes/admin/products.js](../src/routes/admin/products.js) im Objekt `data` ergänzen: `ean: b.ean || null,`
4. **Anzeigen:** In [src/views/product.ejs](../src/views/product.ejs) z. B. in der Spezifikationen-Tabelle `<tr><th>EAN</th><td><%= product.ean %></td></tr>`.
5. Optional: in `productsToXml()` ([src/domain/edi.js](../src/domain/edi.js)) `a.ele('EAN').txt(p.ean || '')` und in der Suche (`products.search`).

> Einfache Merkmale (Farbe, Größe, Material …) brauchen **kein** neues Feld – dafür gibt es die frei pflegbaren **Spezifikationen** („Merkmal: Wert“).

## Neue Produktart (Objekttyp)

1. In [src/domain/objectTypes.js](../src/domain/objectTypes.js) einen Eintrag mit allen Regeln ergänzen, z. B. `service` (Dienstleistung: kein Versand, kein Lager, kein Download).
2. In [src/db/schema.sql](../src/db/schema.sql) den `CHECK`-Constraint von `products.object_type` erweitern. Bei bestehender Datenbank: `npm run reset` (SQLite kann CHECK-Constraints nicht nachträglich ändern).
3. Optional eine Badge-Farbe in `style.css`: `.type-service { background: … }`.

Alles andere (Filter, Admin-Auswahl, Versandlogik, EDI) liest die Regeln automatisch aus `objectTypes.js`.

### Stornierungsregeln ändern

- **Welche Produktarten stornierbar sind:** Regel `cancellable` in [src/domain/objectTypes.js](../src/domain/objectTypes.js) (z. B. `cancellable: true` auch bei `semi_digital`).
- **Bis zu welchem Bestellstatus:** `CANCEL_ALLOWED_STATUS` in [src/domain/orders.js](../src/domain/orders.js), getrennt für Kunde und Admin.

## Neue Zahlungsart

Zahlungsarten sind Provider in [src/domain/payments.js](../src/domain/payments.js). Ein neuer Provider braucht `label`, `description`, `isAvailable()` und `authorize()`:

```js
paypal: {
  label: 'PayPal',
  description: 'Bezahlen mit Ihrem PayPal-Konto.',
  isAvailable: () => ({ ok: true }),
  authorize: (order, input) => {
    // Hier die API des Zahlungsanbieters aufrufen.
    return { status: 'pending', reference: null, message: 'Weiterleitung zu PayPal …' };
  },
},
```

Danach in [src/domain/settings.js](../src/domain/settings.js) bei `payment_methods` eine Option `{ value: 'paypal', label: 'PayPal' }` ergänzen und im Admin aktivieren.

> Echte Anbieter (Stripe, PayPal, Mollie) arbeiten meist mit **Weiterleitung + Webhook**: `authorize()` liefert `pending` und eine Weiterleitungs-URL; der Anbieter meldet das Ergebnis später an eine eigene Route (ähnlich `/api/logistics/status`), die dann `orders.updateStatus(id, { payment_status: 'paid' })` aufruft. `authorize()` darf dafür `async` werden – dann in `orders.place` und `routes/cart.js` mit `await` aufrufen.

## Produktberater-Gewichte ändern

In [src/domain/matching.js](../src/domain/matching.js):

```js
const WEIGHTS = { keywords: 35, category: 20, objectType: 15, budget: 15, delivery: 10, quality: 5 };
```

Die Werte müssen nicht 100 ergeben – der Score wird auf die tatsächlich angegebenen Präferenzen normiert. Die Qualitätsstufen im Formular stehen in [src/views/advisor.ejs](../src/views/advisor.ejs).

## Neue Seite / Route

Beispiel: Seite „Über uns“ unter `/ueber-uns`.

1. Route in [src/routes/shop.js](../src/routes/shop.js):
   ```js
   router.get('/ueber-uns', (req, res) => res.render('about', { title: 'Über uns' }));
   ```
2. Template `src/views/about.ejs`:
   ```html
   <%- include('partials/header') %>
   <div class="panel"><h1>Über uns</h1><p>…</p></div>
   <%- include('partials/footer') %>
   ```
3. Link in `partials/header.ejs` oder `footer.ejs` ergänzen.

**Formulare** (POST) brauchen immer das CSRF-Feld: `<%- include('partials/csrf') %>` – sonst antwortet der Server mit 403.

## Neuer Bereich im Admin-Panel

1. Router-Datei `src/routes/admin/meinbereich.js` anlegen (Vorlage: `tickets.js`).
2. In [src/routes/admin/index.js](../src/routes/admin/index.js) einbinden – mit oder ohne `requireRole('admin')`:
   ```js
   router.use('/meinbereich', requireRole('admin'), require('./meinbereich'));
   ```
3. Template unter `src/views/admin/` mit `<%- include('partials/header') %>` / `footer`.
4. Menüeintrag in [src/views/admin/partials/header.ejs](../src/views/admin/partials/header.ejs): `<%- nav('/admin/meinbereich', 'meinbereich', 'Mein Bereich') %>`.

## Datenbank ansehen und zurücksetzen

- Die Datenbank ist die Datei `data/shop.db`. Ansehen z. B. mit [DB Browser for SQLite](https://sqlitebrowser.org/) oder der VS-Code-Erweiterung „SQLite Viewer“ (Server vorher stoppen, wenn man schreibt).
- `npm run reset` löscht die Datenbank und legt die Demo-Daten neu an. Hochgeladene Bilder in `public/uploads/` bleiben liegen.
- Eigene Startdaten: [src/db/seed.js](../src/db/seed.js) anpassen.

## Konfiguration über Umgebungsvariablen

| Variable | Standard | Bedeutung |
|---|---|---|
| `PORT` | `3000` | HTTP-Port |
| `DB_PATH` | `data/shop.db` | Pfad zur SQLite-Datei |
| `DATA_DIR` | `data/` | Ordner für Datenbank, Downloads, EDI-Postausgang |
| `SESSION_SECRET` | zufällig, in `data/.session-secret` | Geheimnis zum Signieren der Session-Cookies |
| `NODE_ENV` | – | `production` aktiviert sichere Cookies (nur HTTPS) und versteckt Fehlerdetails |

Beispiel (PowerShell): `$env:PORT=8080; npm start` · (Bash): `PORT=8080 npm start`

## Deployment

Checkliste für den Betrieb im Internet:

1. Alle Demo-Passwörter ändern bzw. Demo-Kunden löschen, **API-Schlüssel neu setzen**.
2. `NODE_ENV=production` und ein eigenes `SESSION_SECRET` setzen.
3. Hinter einem Reverse-Proxy mit **HTTPS** betreiben (z. B. Caddy oder nginx) und den Prozess mit einem Prozessmanager (z. B. `pm2`) laufen lassen.
4. Sessions liegen standardmäßig im Arbeitsspeicher (gehen bei Neustart verloren, nur für einen Prozess geeignet). Für den Produktivbetrieb einen persistenten Session-Store verwenden (z. B. `connect-sqlite3` oder Redis).
5. Den Ordner `data/` und `public/uploads/` regelmäßig sichern.
6. Rechtstexte (AGB, Widerruf, Datenschutz, Impressum) juristisch prüfen lassen – die Demo-Texte sind Platzhalter.

## Fehlersuche

| Problem | Lösung |
|---|---|
| `Cannot find module 'node:sqlite'` | Node.js zu alt → mindestens 22.13 installieren (`node -v`). |
| „Sitzung abgelaufen“ beim Absenden | CSRF-Token fehlt oder Session ist abgelaufen → Seite neu laden. Bei eigenen Formularen `<%- include('partials/csrf') %>` einfügen. |
| Port belegt (`EADDRINUSE`) | Anderen Port wählen: `PORT=3001 npm start`. |
| Neue Spalte wird nicht angelegt | Schema legt nur fehlende Tabellen an → `ALTER TABLE` oder `npm run reset`. |
| Button mit `onclick` reagiert nicht | Content-Security-Policy → Logik in `public/js/app.js` verschieben. |
| Tests | `npm test` – nutzt eine In-Memory-Datenbank und verändert `data/shop.db` nicht. |
