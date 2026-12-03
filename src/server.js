// Einstiegspunkt: startet den HTTP-Server.
const config = require('./config');
const { one } = require('./db/database');
const app = require('./app');

if (!one('SELECT id FROM users LIMIT 1')) {
  console.warn('\n⚠  Noch keine Daten vorhanden. Bitte zuerst "npm run seed" ausführen.\n');
}

app.listen(config.PORT, () => {
  console.log(`eShop läuft auf        http://localhost:${config.PORT}`);
  console.log(`Admin-Panel:           http://localhost:${config.PORT}/admin`);
});
