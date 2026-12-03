# Architektur

Dieses Dokument erklärt, **womit** der Shop gebaut ist, **warum**, und **wie alles zusammenhängt**.

## 1. Stack und Entscheidungen

| Baustein | Gewählt | Warum |
|---|---|---|
| Laufzeit | **Node.js ≥ 22.13** | JavaScript auf dem Server; bringt SQLite bereits mit |
| Web-Framework | **Express 5** | De-facto-Standard für Node.js, sehr verbreitet und gut dokumentiert, minimal und leicht verständlich |
| Datenbank | **SQLite** über `node:sqlite` (in Node eingebaut) | Kein Datenbankserver nötig – die ganze Datenbank ist eine Datei (`data/shop.db`). Für einen Lehr-/Demo-Shop ideal |
| Templates | **EJS** | HTML mit eingebettetem JavaScript – kein Build-Schritt, sofort lesbar |
| Sessions | **express-session** | Warenkorb und Login werden in der Session gehalten |
| Passwörter | **bcryptjs** | Sicheres Hashing von Passwörtern (reines JavaScript, keine Kompilierung) |
| Datei-Uploads | **multer** | Produktbilder und Download-Dateien im Admin hochladen |
| Sicherheits-Header | **helmet** | Content-Security-Policy, Clickjacking-Schutz usw. |
| XML | **xmlbuilder2** | Erzeugt XML-Katalog und XML-Bestellungen (Schnittstellen-Standard) |
| EDIFACT | eigener Generator in `src/domain/edi.js` | Für das Erzeugen von EDIFACT gibt es keine verbreitete Node-Library; das Format ist einfach genug für eine eigene, kommentierte Umsetzung |

**Warum kein Komplett-Framework wie Medusa.js oder Vendure?**
Medusa.js braucht PostgreSQL (und optional Redis), Vendure bringt NestJS, GraphQL und TypeScript mit. Beide sind mächtig, aber die Anforderungen aus dem Bild (Objekt-Klassifizierung, Marktzugang, Verhandlung, EDI …) hätten trotzdem als Plugins nachgebaut werden müssen – versteckt in einer großen Codebasis. Mit Express + Libraries liegt jede Anforderung in **einer** lesbaren Datei unter `src/domain/` und lässt sich direkt anpassen.

## 2. Schichtenmodell

```mermaid
flowchart TD
    B[Browser / Partner-System] -->|HTTP| R

    subgraph Express-App [src/app.js]
      M[Middleware<br/>helmet · Session · Flash · Login · Marktzugang · CSRF] --> R
      R[Routen<br/>src/routes/*] --> V[Views<br/>src/views/*.ejs]
    end

    R --> D[Fachlogik<br/>src/domain/*]
    D --> DB[(SQLite<br/>data/shop.db)]
    D --> FS[Dateien<br/>data/downloads · data/edi-outbox · public/uploads]
```

| Schicht | Ordner | Aufgabe | Regel |
|---|---|---|---|
| **Routen** | `src/routes/` | Nehmen Requests an, lesen Formulardaten, rufen Fachlogik auf, rendern eine View oder leiten weiter | Keine SQL-Abfragen, keine Geschäftsregeln |
| **Fachlogik** | `src/domain/` | Geschäftsregeln: Preise, Verhandlung, Bestellung, Zahlung, EDI … | Kennt weder `req` noch `res`; wirft `Error` mit verständlicher Meldung |
| **Datenzugriff** | `src/db/` | Verbindung, Schema, Hilfsfunktionen `one/all/run/insert/update/transaction` | Einziger Ort, der `node:sqlite` direkt nutzt |
| **Views** | `src/views/` | HTML-Ausgabe mit EJS | Nur Darstellung, keine Datenbankzugriffe |
| **Middleware** | `src/middleware/` | Querschnittsthemen, die für viele Routen gelten | – |

Diese Trennung sorgt dafür, dass z. B. die Preisberechnung (`domain/pricing.js`) ohne Server getestet werden kann (`tests/domain.test.js`).

## 3. Ablauf eines Requests

Am Beispiel „Kunde legt Produkt in den Warenkorb“ (`POST /warenkorb/add`):

```mermaid
sequenceDiagram
    participant B as Browser
    participant MW as Middleware (app.js)
    participant R as routes/cart.js
    participant D as domain/cart.js, products.js
    participant DB as SQLite

    B->>MW: POST /warenkorb/add (product_id, qty, _csrf)
    MW->>MW: helmet, Body parsen, Session laden
    MW->>DB: loadCustomer: Kunde aus Session laden
    MW->>MW: attachAccess: Marktzugang auswerten (open/restricted/closed)
    MW->>MW: csrf: Token prüfen
    MW->>R: weiter
    R->>R: requireBuy: darf der Besucher kaufen?
    R->>D: products.getById(), cart.add()
    D->>DB: SELECT …
    R-->>B: 302 Redirect + Flash-Meldung
```

Die Reihenfolge der Middleware steht in [src/app.js](../src/app.js) und ist dort nummeriert kommentiert.

## 4. Datenmodell

Das vollständige Schema mit Kommentaren steht in [src/db/schema.sql](../src/db/schema.sql). Es wird bei jedem Start ausgeführt (`CREATE TABLE IF NOT EXISTS`). Spalten, die später hinzugekommen sind, werden in bestehenden Datenbanken über die Liste `ADDED_COLUMNS` in [src/db/database.js](../src/db/database.js) automatisch nachgerüstet.

```mermaid
erDiagram
    categories ||--o{ products : enthält
    suppliers  ||--o{ products : liefert
    products   ||--o{ price_tiers : hat
    products   ||--o{ negotiations : "wird verhandelt"
    customers  ||--o{ negotiations : führt
    customers  ||--o{ orders : bestellt
    orders     ||--|{ order_items : enthält
    orders     ||--o{ order_events : protokolliert
    negotiations |o--o{ order_items : "Preisquelle"
    customers  ||--o{ tickets : eröffnet
    tickets    ||--|{ ticket_messages : enthält
```

Weitere Tabellen: `settings` (Key/Value), `users` (Backoffice), `faqs`.

**Wichtige Konventionen**

- **Geld** wird immer als **ganze Cent** (`*_cents`, Integer) gespeichert – nie als Kommazahl. Formatierung erst in der View (`money()`), Eingaben werden mit `parseMoney()` umgerechnet.
- Alle Preise sind **Bruttopreise** (inkl. MwSt.); die enthaltene Steuer wird berechnet (`pricing.includedTax`).
- **Zeitstempel** sind UTC im SQLite-Format `YYYY-MM-DD HH:MM:SS`.
- **Bestellungen kopieren** Name, SKU und Preis jeder Position (`order_items`) und speichern zusätzlich einen kompletten **Vertrags-Snapshot** als JSON (`orders.contract_snapshot`). Spätere Preis- oder Produktänderungen verändern so keine abgeschlossenen Verträge.

## 5. Module im Überblick

### Fachlogik (`src/domain/`)

| Datei | Zuständig für |
|---|---|
| `objectTypes.js` | Regeln für digitale / semi-digitale / physische Güter |
| `marketAccess.js` | Offener / beschränkter / geschlossener Marktzugang |
| `settings.js` | Shop-Einstellungen inkl. Schema für das Admin-Formular |
| `products.js` | Produktsuche, -pflege, Spezifikationen, Staffelpreise |
| `catalog.js` | Kategorien und Anbieter (Marktpartnersuche) |
| `matching.js` | Produktberater: Bewertung von Produkten nach Präferenzen |
| `pricing.js` | Stückpreis (Liste/Staffel/Verhandlung), Versand, Steuer |
| `cart.js` | Warenkorb in der Session, Neuberechnung bei jedem Aufruf |
| `negotiations.js` | Zustandsautomat der Preisverhandlung |
| `orders.js` | Vertragsabschluss, Bestellstatus, Stornierung einzelner Positionen, Ereignisprotokoll, Downloads |
| `payments.js` | Zahlungsarten als austauschbare „Provider“ |
| `edi.js` | XML-Katalog, XML-Bestellung, EDIFACT ORDERS, EDI-Postausgang |
| `customers.js` | Kunden: Registrierung, Login, Freischaltung, Bonität |
| `users.js` | Backoffice-Benutzer und Rollen |
| `support.js` | Support-Tickets und FAQ |

### Routen (`src/routes/`)

| Datei | URLs |
|---|---|
| `shop.js` | `/`, `/produkte`, `/produkt/:slug`, `/anbieter`, `/berater`, `/bestellung/:nr`, `/bestellstatus`, `/download/:token`, `/seite/:page` |
| `cart.js` | `/warenkorb…`, `/kasse` |
| `account.js` | `/konto…` (Login, Registrierung, Profil, Verhandlungen) |
| `support.js` | `/support…` |
| `api.js` | `/api/…` (Partner-Schnittstellen) |
| `admin/index.js` | `/admin` (Login, Dashboard) und Einbindung von `admin/*.js` |

## 6. Wie die Teile zusammenspielen – ein Bestellvorgang

1. **Suche** (`routes/shop.js` → `domain/products.search`) – der Marktzugang (`middleware/marketAccess.js`) entscheidet, ob Katalog und Preise sichtbar sind.
2. **Warenkorb** (`domain/cart.build`) – lädt Produkte frisch, ermittelt über `pricing.unitPrice` Listen-, Staffel- oder Verhandlungspreis, prüft den Lagerbestand (nur wenn `objectTypes` das verlangt) und berechnet Versand nur für versandpflichtige Güter.
3. **Kasse** (`routes/cart.js` → `domain/orders.place`) – prüft Pflichtfelder, AGB-Zustimmung, ggf. Widerrufsverzicht bei digitalen Inhalten und ob die Zahlungsart für den Kunden erlaubt ist (Bonität). Dann in **einer Transaktion**: Bestellung anlegen, Positionen kopieren, Lizenzschlüssel/Download-Token erzeugen, Lager abbuchen, Verhandlungen als „bestellt“ markieren, Ereignis protokollieren.
4. **Zahlung** (`domain/payments.js`) – der gewählte Provider autorisiert. Bei Ablehnung wird die Bestellung storniert und alles zurückgebucht.
5. **Abwicklung** (Admin → Bestellung → „An Logistik übergeben“) – `domain/edi.sendToLogistics` legt eine EDIFACT-ORDERS-Nachricht im Postausgang ab; der Logistikpartner meldet über `POST /api/logistics/status` Versand und Sendungsnummer zurück.
6. **Customer Care** – Kunde sieht Status, Verlauf, Sendungsnummer und Downloads auf der Bestellseite und kann ein Support-Ticket mit Bezug zur Bestellung eröffnen.

## 7. Sicherheit

| Maßnahme | Wo |
|---|---|
| Passwörter mit bcrypt gehasht | `domain/customers.js`, `domain/users.js` |
| CSRF-Token in jedem Formular | `middleware/security.js`, `views/partials/csrf.ejs` |
| Neue Session-ID nach Login (Session Fixation) | `routes/account.js`, `routes/admin/index.js` |
| Sicherheits-Header / CSP | `helmet` in `app.js` – deshalb kein Inline-JavaScript, sondern `public/js/app.js` |
| SQL-Injection-Schutz | Ausschließlich Prepared Statements mit Platzhaltern (`?`) |
| XSS-Schutz | EJS escaped alle Ausgaben mit `<%= %>` automatisch |
| Rollen im Admin | `requireRole('admin')` in `routes/admin/index.js` |
| Geschützte Downloads | Dateien liegen außerhalb von `public/` und sind nur über ein zufälliges Token **nach Zahlungseingang** abrufbar |
| API-Schlüssel | Vergleich in konstanter Zeit (`crypto.timingSafeEqual`) |
| Open-Redirect-Schutz | `safeNext()` in `routes/account.js` |

Für den Produktivbetrieb siehe [ANPASSEN.md → Deployment](ANPASSEN.md#deployment).
