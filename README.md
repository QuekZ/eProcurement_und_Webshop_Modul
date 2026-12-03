# eShop – eProcurement & Webshop Modul

Ein vollständiger Webshop mit Admin-Panel auf Basis von **Node.js + Express + SQLite**.
Er wurde entlang der **„Architektur funktionaler Anforderungen für eShops“** gebaut (siehe Bild in [docs/anforderungen-architektur.jpg](docs/anforderungen-architektur.jpg)). Jede Anforderung aus dem Bild ist im Code als eigenes Modul umgesetzt und mit `ANFORDERUNG:` kommentiert.

![Architektur funktionaler Anforderungen](docs/anforderungen-architektur.jpg)

## Schnellstart

Voraussetzung: **Node.js ≥ 22.13** (getestet mit Node 24). Es wird **keine** externe Datenbank benötigt.

```bash
npm install        # Abhängigkeiten installieren
npm run seed       # Demo-Daten anlegen (einmalig)
npm start          # Server starten -> http://localhost:3000
```

| Bereich      | URL                           |
|--------------|-------------------------------|
| Shop         | http://localhost:3000         |
| Admin-Panel  | http://localhost:3000/admin   |

### Demo-Zugänge

| Rolle                          | E-Mail              | Passwort     |
|--------------------------------|---------------------|--------------|
| Admin (Vollzugriff)            | `admin@shop.local`  | `admin1234`  |
| Datenpflege (nur Katalog)      | `pflege@shop.local` | `pflege1234` |
| Kunde (freigeschaltet, Bonität gut) | `kunde@example.com` | `kunde1234`  |
| Kunde (wartet auf Freischaltung)    | `neu@example.com`   | `kunde1234`  |

Demo-Kreditkarte: `4242 4242 4242 4242` = erfolgreich, `4000 0000 0000 0002` = abgelehnt.

> ⚠️ Vor einem echten Einsatz Passwörter und den API-Schlüssel (Admin → Einstellungen → Schnittstellen) ändern.

## Befehle

| Befehl          | Wirkung                                                         |
|-----------------|-----------------------------------------------------------------|
| `npm start`     | Server starten                                                  |
| `npm run dev`   | Server starten und bei Code-Änderungen automatisch neu starten  |
| `npm run seed`  | Demo-Daten anlegen (nur wenn die Datenbank leer ist)            |
| `npm run reset` | Datenbank löschen und Demo-Daten neu anlegen                    |
| `npm test`      | Unit-Tests der Fachlogik ausführen                              |

## Funktionsumfang (Kurzfassung)

**Shop:** Katalog mit Volltextsuche und Filtern · Produktdetailseiten mit Spezifikationen, Verwendungszweck, Qualität, Staffelpreisen · Anbieterverzeichnis (Marktpartnersuche) · Produktberater (Präferenz-Matching) · Preisverhandlung · Warenkorb · Kasse mit AGB-/Widerrufslogik · Zahlung (Vorkasse, Rechnung mit Bonitätsprüfung, Demo-Kreditkarte) · Download und Lizenzschlüssel für digitale Güter · Stornierung einzelner physischer Produkte · Bestellstatus · Kundenkonto · Support-Tickets und FAQ.

**Admin-Panel:** Dashboard · Produkte anlegen/bearbeiten/löschen (inkl. Bild- und Datei-Upload) · Kategorien · Anbieter · FAQ · Bestellungen (Status, Zahlung, Stornierung einzelner Positionen, Sendungsverfolgung, XML-/EDIFACT-Export, Übergabe an die Logistik) · Preisverhandlungen · Kunden (Freischaltung, Bonität) · Support-Tickets · Einstellungen (Marktzugang, Steuern, Versand, Zahlung, Rechtstexte …) · Benutzer und Rollen · Schnittstellenübersicht.

**Schnittstellen:** JSON-/XML-Katalog-API, Bestell-API (JSON/XML/EDIFACT) und eine Logistik-Rückmelde-API.

## Dokumentation

| Dokument | Inhalt |
|----------|--------|
| [docs/ARCHITEKTUR.md](docs/ARCHITEKTUR.md) | Stack, verwendete Libraries, Schichtenmodell, Datenmodell, Ablauf eines Requests, Sicherheit |
| [docs/ANFORDERUNGEN.md](docs/ANFORDERUNGEN.md) | **Wo jede Anforderung aus dem Bild im Code und in der Oberfläche umgesetzt ist** |
| [docs/ANPASSEN.md](docs/ANPASSEN.md) | Anleitungen zum Selbst-Anpassen: Design, Felder, Einstellungen, Zahlungsarten, Produktarten, Deployment |

## Projektstruktur

```
├── docs/                 Dokumentation
├── public/               statische Dateien (CSS, JS, hochgeladene Produktbilder)
├── src/
│   ├── server.js         Einstiegspunkt
│   ├── app.js            Express-Setup und Middleware-Kette
│   ├── config.js         Konfiguration (Ports, Pfade, Umgebungsvariablen)
│   ├── db/               Datenbankschema, Zugriff und Demo-Daten
│   ├── domain/           Fachlogik – hier stecken die Anforderungen aus dem Bild
│   ├── middleware/       Login, CSRF, Marktzugang, Uploads, Template-Variablen
│   ├── routes/           URLs des Shops, des Kontos, der API und des Admin-Panels
│   ├── utils/            Formatierungs-Helfer
│   └── views/            EJS-Templates (Shop und admin/)
├── tests/                Unit-Tests
└── data/                 SQLite-Datenbank, Download-Dateien, EDI-Postausgang (nicht im Git)
```
