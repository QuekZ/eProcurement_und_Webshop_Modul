# Zuordnung: Anforderungen → Umsetzung

Grundlage ist die Grafik **„Architektur funktionaler Anforderungen für eShops“** (digitale Wirtschaftskreisläufe + Kapitel 2–8 der Vorlesung, SoSe 2026):

![Architektur funktionaler Anforderungen](anforderungen-architektur.jpg)

Die Grafik hat zwei Ebenen. Dieses Dokument geht jeden Baustein durch und zeigt:
**was** umgesetzt ist, **wo im Code** es liegt und **wo man es in der Oberfläche sieht**.

> Tipp: Im Code sind alle Stellen mit `ANFORDERUNG:` markiert. Suche im Editor nach diesem Begriff, um alle Fundstellen zu sehen.

## Überblick

| Ebene | Baustein aus dem Bild | Hauptdatei(en) | Oberfläche |
|---|---|---|---|
| Strukturell | Objekt-Klassifizierung | `src/domain/objectTypes.js` | Produktart bei jedem Produkt, Filter, Kasse |
| Strukturell | Technische & organisatorische Kapazität | `src/domain/edi.js`, `src/routes/api.js`, `src/domain/users.js` | Admin → Schnittstellen, Admin → Benutzer |
| Strukturell | Markt-Zutrittsregelung | `src/domain/marketAccess.js`, `src/middleware/marketAccess.js` | Admin → Einstellungen → Marktzugang |
| Funktional | Informations- & Suchfunktionen | `src/domain/products.js`, `src/domain/catalog.js` | Produkte, Anbieter |
| Funktional | Verhandlungs- & Abschlusslogik | `src/domain/matching.js`, `src/domain/negotiations.js`, `src/domain/orders.js` | Produktberater, Preisverhandlung, Kasse |
| Funktional | Abwicklungs- & Supportsysteme | `src/domain/edi.js`, `src/domain/payments.js`, `src/domain/support.js` | Bestellung, Zahlung, Hilfe & Kontakt |

```mermaid
flowchart BT
  subgraph S[Strategische & technische Basis – strukturelle Ebene]
    O[Objekt-Klassifizierung<br/>objectTypes.js]
    K[Technische & org. Kapazität<br/>edi.js · api.js · users.js]
    Z[Markt-Zutrittsregelung<br/>marketAccess.js]
  end
  subgraph F[Dynamische Transaktionsphasen – funktionale Ebene]
    I[1 Information & Suche<br/>products.js · catalog.js]
    V[2 Verhandlung & Abschluss<br/>matching.js · negotiations.js · orders.js]
    A[3 Abwicklung & Support<br/>edi.js · payments.js · support.js]
    I --> V --> A
  end
  S --> F
```

---

## Strukturelle Ebene (strategische & technische Basis)

### 1. Objekt-Klassifizierung
> *„Differenzierte Handhabung von digitalen, semi-digitalen und physischen Gütern im System.“*

**Umsetzung:** Jedes Produkt hat ein Feld `object_type` (`digital`, `semi_digital`, `physical`). Zu jeder Art sind in [src/domain/objectTypes.js](../src/domain/objectTypes.js) **Regeln** hinterlegt, die überall im System abgefragt werden – es gibt also keine verstreuten `if (digital)`-Abfragen, sondern eine zentrale Tabelle:

| Regel | Digital 💾 | Semi-digital 📀 | Physisch 📦 | Wirkt in |
|---|---|---|---|---|
| `requiresShipping` – Versand nötig | nein | ja | ja | Versandkosten (`pricing.totals`), Pflicht-Lieferadresse (`orders.place`), EDI an Logistik (`edi.orderToEdifact`) |
| `tracksStock` – Lagerbestand führen | nein | ja | ja | Lagerprüfung im Warenkorb (`cart.build`), Abbuchung/Rückbuchung (`orders.place`, `orders.updateStatus`) |
| `deliversDownload` – Download | ja | ja (wenn Datei hinterlegt) | nein | Download-Token (`orders.place`), Route `/download/:token` |
| `generatesLicenseKey` – Lizenz-/Aktivierungscode | ja | ja | nein | `orders.place` |
| `withdrawalWaiverRequired` – Zustimmung zum Erlöschen des Widerrufsrechts (§ 356 Abs. 5 BGB) | ja | nein | nein | Checkbox in der Kasse, Prüfung in `orders.place` |
| `cancellable` – einzelne Positionen stornierbar | nein | nein | ja | `orders.cancelItem`, Storno-Formular auf der Bestellseite und im Admin |

**In der Oberfläche:**
- Shop: farbiges Badge auf jeder Produktkarte, Filter „Produktart“ im Katalog, Einstieg über die Startseite, Hinweise „Sofort-Download“ vs. „Lieferzeit“.
- Kasse: Adresse nur Pflicht, wenn versandpflichtige Artikel im Warenkorb sind; Zusatz-Checkbox bei digitalen Inhalten.
- Bestellseite: Lizenzschlüssel und Download-Button (nach Zahlungseingang).
- Admin → Produkt: Auswahl der Produktart, Upload einer Download-Datei.

**Datenbank:** `products.object_type`, `order_items.object_type`, `order_items.license_key`, `order_items.download_token`.

---

### 2. Technische & organisatorische Kapazität
> *„Sicherstellung von Netzzugang, Schnittstellen-Standards (z. B. XML/EDIFACT) und qualifiziertem Datenpflege-Personal.“*

**a) Schnittstellen-Standards (XML / EDIFACT / JSON)** – [src/domain/edi.js](../src/domain/edi.js), [src/routes/api.js](../src/routes/api.js)

| Funktion | Format | Erreichbar über |
|---|---|---|
| Produktkatalog | XML, an **BMEcat** angelehnt (`<CATALOG><ARTICLE>…`) | `GET /api/products.xml` |
| Produktkatalog | JSON | `GET /api/products` |
| Anbieterverzeichnis | JSON | `GET /api/suppliers` |
| Bestellung | XML | Admin → Bestellung → „XML exportieren“, `GET /api/orders/{nr}.xml` |
| Bestellung an Logistik | **UN/EDIFACT ORDERS D.96A** | Admin → Bestellung → „EDIFACT exportieren“ / „An Logistik übergeben“, `GET /api/orders/{nr}.edi` |
| Lieferstatus vom Logistikpartner | JSON | `POST /api/logistics/status` |

Partner authentifizieren sich mit dem Header `X-API-Key` (Admin → Einstellungen → Schnittstellen). Eine Übersicht mit `curl`-Beispiel zeigt **Admin → Schnittstellen**.

**b) Qualifiziertes Datenpflege-Personal** – [src/domain/users.js](../src/domain/users.js), `requireRole` in [src/middleware/auth.js](../src/middleware/auth.js)

- Rolle **`editor` (Datenpflege)**: darf Produkte, Kategorien, Anbieter und FAQ pflegen – sonst nichts.
- Rolle **`admin`**: zusätzlich Bestellungen, Kunden, Verhandlungen, Tickets, Einstellungen, Benutzer.
- Admin → Benutzer: Personal anlegen, Passwort setzen, löschen.

**c) Informationsklassen** (Tabelle in der Mitte des Bildes)

| Informationsklasse | Datenpunkte aus dem Bild | Umsetzung |
|---|---|---|
| **Produktinformationen** | Spezifikationen, Verwendungszweck, Qualität, Preise | `products.specifications` (JSON, im Admin als „Merkmal: Wert“-Zeilen), `products.intended_use`, `products.quality`, `products.price_cents` + `price_tiers` (Staffelpreise). Anzeige als drei Info-Blöcke auf der Produktseite. |
| **Marktteilnehmer** | Adressdaten, Bonitätsauskunft, Referenzen | `customers` (Adresse, `credit_rating`, `reference_info`); Anbieter in `suppliers` (Standort, Zertifizierungen, Bewertung). Pflege unter Admin → Kunden / Anbieter. |
| **Transaktionsstatus** | Verhandlungsstatus, Kontraktüberwachung, Lieferstatus | `negotiations.status` (Zustandsautomat), `order_events` (lückenloses Ereignisprotokoll = Kontraktüberwachung), `orders.status` + `carrier` + `tracking_number` (Lieferstatus), `orders.payment_status`. |

**d) Netzzugang:** Der Shop ist eine Web-Anwendung (HTTP) und läuft hinter jedem Reverse-Proxy (`trust proxy` ist gesetzt); siehe [ANPASSEN.md → Deployment](ANPASSEN.md#deployment).

---

### 3. Markt-Zutrittsregelung
> *„Implementierung von Schnittstellen für offene, beschränkte oder geschlossene Marktzugänge.“*

**Umsetzung:** [src/domain/marketAccess.js](../src/domain/marketAccess.js) definiert die drei Modi und eine Funktion `evaluate(modus, kunde)`, die zurückgibt, was ein Besucher darf. Die Middleware [src/middleware/marketAccess.js](../src/middleware/marketAccess.js) setzt das in den Routen durch (`requireBrowse`, `requireBuy`, `requireNegotiate`).

| | **Offen** | **Beschränkt** | **Geschlossen** |
|---|---|---|---|
| Katalog ansehen | alle | alle | nur freigeschaltete Kunden |
| Preise sehen | alle | nur freigeschaltete Kunden | nur freigeschaltete Kunden |
| Bestellen | alle, auch Gäste | nur freigeschaltete Kunden | nur freigeschaltete Kunden |
| Preis verhandeln | angemeldete Kunden | nur freigeschaltete Kunden | nur freigeschaltete Kunden |
| Neue Registrierung | sofort freigeschaltet | muss vom Admin freigeschaltet werden | muss vom Admin freigeschaltet werden („Zugang beantragen“) |
| Katalog-API | öffentlich mit Preisen | öffentlich ohne Preise | nur mit API-Key |

**In der Oberfläche:**
- Admin → Einstellungen → **Marktzugang** umschalten.
- Admin → Kunden: Status *Wartet auf Freischaltung / Freigeschaltet / Gesperrt* setzen.
- Shop: farbiges Hinweisband oben im beschränkten/geschlossenen Modus, Seite „Freischaltung ausstehend“, Registrierungsformular mit Feld „Referenzen / Begründung“.

---

## Funktionale Ebene (dynamische Transaktionsphasen)

Die drei Phasen entsprechen dem Ablauf einer Markttransaktion: **Information → Vereinbarung → Abwicklung**.

### 4. Informations- & Suchfunktionen
> *„Bereitstellung von Markt- und Produktdaten sowie Funktionen zur gezielten Marktpartnersuche.“*

| Funktion | Code | Oberfläche |
|---|---|---|
| Volltextsuche über Name, Beschreibung, SKU, Spezifikationen, Verwendungszweck (jedes Wort muss passen) | `products.search()` | Suchfeld im Header, `/produkte?q=…` |
| Filter: Produktart, Kategorie, Anbieter, Preisspanne, lieferbar, verhandelbar; Sortierung | `products.search()` | Seitenleiste in `/produkte` |
| Produktdetail mit allen Produktinformationen, Staffelpreisen, Lagerstatus, Lieferzeit, ähnlichen Produkten | `routes/shop.js` → `views/product.ejs` | `/produkt/:slug` |
| **Gezielte Marktpartnersuche**: Anbieter nach Name, Ort, Land, Zertifizierung | `catalog.searchSuppliers()` | `/anbieter`, `/anbieter/:slug` |
| Maschinenlesbare Markt- und Produktdaten | `routes/api.js` | `/api/products`, `/api/products.xml`, `/api/suppliers` |

### 5. Verhandlungs- & Abschlusslogik
> *„Unterstützung des Matchings von Präferenzen und der rechtssicheren Vertragsaushandlung (Hard-Facts).“*

**a) Matching von Präferenzen** – [src/domain/matching.js](../src/domain/matching.js)
Der **Produktberater** (`/berater`) fragt Suchbegriffe, Kategorie, Produktart, Budget, maximale Lieferzeit und Qualität ab. Jedes Produkt erhält einen Punktwert 0–100 % (gewichtete Summe, Gewichte in `WEIGHTS`) und eine Begründung („im Budget“, „leicht über Budget – Preis verhandelbar“ …).

**b) Vertragsaushandlung (Preisverhandlung)** – [src/domain/negotiations.js](../src/domain/negotiations.js)

```mermaid
stateDiagram-v2
    [*] --> open: Kunde sendet Preisvorschlag
    open --> accepted: Anbieter nimmt an
    open --> countered: Anbieter macht Gegenangebot
    open --> rejected: Anbieter lehnt ab / Kunde zieht zurück
    countered --> accepted: Kunde nimmt an
    countered --> rejected: Kunde oder Anbieter lehnt ab
    accepted --> ordered: Kunde bestellt
    accepted --> expired: Frist abgelaufen
```

- Kunde: Produktseite → „Preis verhandeln“ (nur bei Produkten mit „Preis verhandelbar“), Status unter Konto → Preisverhandlungen.
- Anbieter: Admin → Preisverhandlungen (Annehmen / Gegenangebot / Ablehnen).
- Ein angenommener Preis ist für `negotiation_valid_days` Tage gültig (Einstellung) und kann mit **fixer Menge und fixem Preis** in den Warenkorb gelegt werden.

**c) Rechtssicherer Abschluss mit Hard-Facts** – [src/domain/orders.js](../src/domain/orders.js) (`place`)

| Hard-Fact / Rechtsaspekt | Umsetzung |
|---|---|
| Preis, Menge, Preisquelle (Liste/Staffel/Verhandlung) | pro Position in `order_items`, Preisberechnung in `pricing.js` |
| Gesamtpreis inkl. MwSt., Versandkosten | in der Kasse vor dem Absenden angezeigt; in `orders` gespeichert |
| Lieferbedingungen (Lieferzeit bzw. Download) | in der Kasse je Position angezeigt; im Snapshot gespeichert |
| AGB-Zustimmung **mit Version und Zeitstempel** | Pflicht-Checkbox; `orders.terms_version`, `orders.terms_accepted_at` |
| Widerrufsbelehrung, Verzicht bei digitalen Inhalten (§ 356 Abs. 5 BGB) | Pflicht-Checkbox nur bei digitalen Gütern; `orders.withdrawal_waived` |
| „Button-Lösung“ (§ 312j BGB) | Button-Text **„Zahlungspflichtig bestellen“** |
| Unveränderlicher Vertragsinhalt | `orders.contract_snapshot` (JSON mit Verkäufer, Käufer, Positionen, Summen, Zahlungsart, AGB-Version) – sichtbar in Admin → Bestellung → „Vertrags-Snapshot“ und für den Kunden als „Vertragsdaten“ |
| Atomarer Abschluss | Bestellung, Positionen, Lagerabbuchung und Verhandlungsstatus in **einer Datenbank-Transaktion** |

### 6. Abwicklungs- & Supportsysteme
> *„Digitale Logistik-Anbindung (EDI), Zahlungsabwicklung und Electronic Customer Care zur Kundenbindung.“*

**a) Digitale Logistik-Anbindung (EDI)** – [src/domain/edi.js](../src/domain/edi.js)

```mermaid
sequenceDiagram
    participant A as Admin
    participant S as Shop
    participant L as Logistikpartner
    A->>S: "An Logistik übergeben"
    S->>S: EDIFACT ORDERS erzeugen (nur versandpflichtige Positionen)
    S->>L: Datei im Postausgang data/edi-outbox (Produktion: AS2/SFTP)
    Note over S: Status → "In Bearbeitung", Ereignis protokolliert
    L->>S: POST /api/logistics/status {status: shipped, tracking_number}
    S->>S: Status → "Versendet", Sendungsnummer gespeichert
    Note over S: Kunde sieht Sendungsnummer auf der Bestellseite
```

Die EDIFACT-Nachricht enthält die Segmente `UNA, UNB, UNH, BGM, DTM, NAD (Käufer/Lieferanschrift), CUX, LIN, IMD, QTY, PRI, UNS, MOA, CNT, UNT, UNZ`. Absender- und Empfänger-GLN werden unter Admin → Einstellungen → Schnittstellen gepflegt.

**b) Zahlungsabwicklung** – [src/domain/payments.js](../src/domain/payments.js)

| Zahlungsart | Verhalten |
|---|---|
| Vorkasse | Status *offen*, Bankverbindung + Verwendungszweck auf der Bestellseite; Admin setzt nach Zahlungseingang auf *bezahlt* |
| Kauf auf Rechnung | nur für Kundenkonten, deren **Bonitätsauskunft** in der erlaubten Stufe liegt (Einstellung) – Verknüpfung zur Informationsklasse „Marktteilnehmer“ |
| Kreditkarte (Demo-PSP) | Luhn-Prüfung, simulierte Autorisierung; bei Ablehnung wird die Bestellung storniert und Lager/Verhandlung zurückgesetzt |

Digitale Güter (Download, Lizenzschlüssel) werden **erst nach Zahlungseingang** freigegeben. Zahlungsarten lassen sich im Admin aktivieren/deaktivieren; neue Anbieter (Stripe, PayPal …) können als weiterer Provider ergänzt werden ([ANPASSEN.md](ANPASSEN.md#neue-zahlungsart)).

**c) Stornierung einzelner Produkte** – `cancelItem()` in [src/domain/orders.js](../src/domain/orders.js)

Nur **physische** Produkte sind stornierbar (Regel `cancellable` in `objectTypes.js`). Digitale Güter sind mit der Bereitstellung bereits ausgeliefert, semi-digitale enthalten einen schon erzeugten Aktivierungscode.

| | Kunde (Bestellseite) | Admin (Bestellung → Spalte „Storno“) |
|---|---|---|
| Erlaubt bei Status | Eingegangen, Bestätigt | zusätzlich „In Bearbeitung“ (mit Hinweis, den Logistikpartner zu informieren) |
| Menge | ganze Position oder Teilmenge, optional mit Grund | ebenso |

Bei jeder Stornierung passiert in **einer Transaktion**: stornierte Menge an der Position vermerken (`order_items.cancelled_qty`), Lagerbestand zurückbuchen, Zwischensumme, MwSt. und Gesamtsumme neu berechnen, Versandkosten entfallen, sobald nichts Versandpflichtiges mehr übrig ist (sie werden aber nie nachträglich erhöht). Bei bereits bezahlten Bestellungen wird der Differenzbetrag als Erstattung vermerkt (`orders.refunded_cents`). Jede Stornierung landet im Verlauf (Kontraktüberwachung); der ursprüngliche **Vertrags-Snapshot bleibt unverändert**. Sind alle Positionen storniert, wird die Bestellung automatisch auf „Storniert“ (und bei Zahlung auf „Erstattet“) gesetzt. EDIFACT- und XML-Export enthalten nur noch die verbleibenden Mengen.

**d) Electronic Customer Care** – [src/domain/support.js](../src/domain/support.js)

| Funktion | Oberfläche |
|---|---|
| FAQ (Self-Service), im Admin pflegbar | `/support`, Admin → FAQ |
| Support-Tickets mit Nachrichtenverlauf, auch für Gäste (geheimer Link) und mit Bezug zur Bestellung | `/support`, `/support/ticket/:id`, Admin → Support-Tickets |
| Bestellstatus-Abfrage ohne Konto (Bestellnummer + E-Mail) | `/bestellstatus` |
| Bestellverlauf, Sendungsnummer, Downloads | `/bestellung/:nr`, Konto |
| Kundenkonto mit Bestellungen, Tickets, Verhandlungen | `/konto` |

---

## Demo-Drehbuch (zum Vorführen)

1. `npm run reset && npm start`
2. **Information:** Shop öffnen, nach „monitor“ suchen, nach Produktart „Digital“ filtern, Anbieter nach „ISO“ durchsuchen.
3. **Matching:** Produktberater: Suchbegriff „monitor“, Budget 250 → Punktwerte und Begründungen ansehen.
4. **Verhandlung:** als `kunde@example.com` anmelden → „Ergonomischer Bürostuhl“ → Preisvorschlag 299 € für 10 Stück. Im Admin (`admin@shop.local`) → Preisverhandlungen → Gegenangebot 319 €. Als Kunde annehmen → in den Warenkorb.
5. **Abschluss:** zusätzlich ein E-Book in den Warenkorb (digital) → Kasse: Versand nur wegen Bürostuhl, Widerrufs-Checkbox wegen E-Book, Rechnungskauf verfügbar (Bonität gut). Mit Karte `4242 4242 4242 4242` bezahlen.
6. **Abwicklung:** Bestellseite zeigt Lizenzschlüssel und Download. Admin → Bestellung → „An Logistik übergeben“ → EDIFACT-Datei unter Admin → Schnittstellen ansehen. Dann den `curl`-Befehl von der Schnittstellen-Seite ausführen → Kunde sieht „Versendet“ mit Sendungsnummer.
7. **Marktzugang:** Admin → Einstellungen → Marktzugang „Beschränkt“ → im privaten Fenster sind Preise unsichtbar; „Geschlossen“ → Katalog nur nach Login. `neu@example.com` unter Admin → Kunden freischalten.
8. **Customer Care:** Unter „Hilfe & Kontakt“ eine Anfrage stellen, im Admin beantworten.
