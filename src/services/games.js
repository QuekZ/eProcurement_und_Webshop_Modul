// Inhalte je Spiel (Schlüssel = SKU-Präfix, z. B. MHW für MHW-PS5-D):
// Beschreibung, Systemanforderungen, Bildergalerie und Kundenbewertungen.
const fs = require('fs');
const path = require('path');
const { db } = require('../db/db');

const GAME_IMG = path.join(__dirname, '..', '..', 'public', 'img', 'games');

const pc = (min, rec) => ({ min, rec });
const req = (os, cpu, ram, gpu, storage) => ({ Betriebssystem: os, Prozessor: cpu, Arbeitsspeicher: ram, Grafik: gpu, Speicherplatz: storage });

const INFO = {
  BG3: {
    about: 'Stell eine Gruppe aus Abenteurern zusammen und zieh in eine Fantasy-Welt voller Magie und Intrigen. Bulduck Gate 3 ist ein rundenbasiertes Rollenspiel, in dem jede Entscheidung zählt: Gespräche, Kämpfe und Bündnisse verändern die Geschichte. Allein oder im Koop mit bis zu vier Spielern.',
    features: ['Rundenbasierte Kämpfe mit viel Taktik', 'Über 170 Stunden Inhalt', 'Koop online und im geteilten Bildschirm'],
    pc: pc(req('Windows 10 64-Bit', '4 Kerne, 3,0 GHz', '8 GB', '4 GB VRAM (DirectX 11)', '150 GB SSD'), req('Windows 11 64-Bit', '8 Kerne, 3,6 GHz', '16 GB', '8 GB VRAM', '150 GB SSD')),
    storage: 150,
  },
  BF6: {
    about: 'Großangelegte Gefechte mit bis zu 64 Spielern: In Battlekasten 6 kämpfst du zu Fuß, im Panzer oder im Jet. Gebäude lassen sich zerstören, die Karte verändert sich mit jeder Runde. Dazu kommt eine Kampagne für Einzelspieler.',
    features: ['64-Spieler-Schlachten', 'Zerstörbare Umgebung', 'Fahrzeuge zu Land, zu Wasser und in der Luft'],
    pc: pc(req('Windows 10 64-Bit', '6 Kerne, 3,2 GHz', '16 GB', '6 GB VRAM', '80 GB SSD'), req('Windows 11 64-Bit', '8 Kerne, 3,8 GHz', '32 GB', '12 GB VRAM', '80 GB SSD')),
    storage: 80,
  },
  BO7: {
    about: 'Call of Beauty: White Ops 7 verbindet eine filmische Agenten-Kampagne mit schnellem Mehrspieler und dem beliebten Zombies-Modus. Rüste deine Ausrüstung aus, steig in Ranglisten auf und spiel mit Freunden plattformübergreifend.',
    features: ['Story-Kampagne', 'Mehrspieler mit Ranglisten', 'Koop-Zombies-Modus'],
    pc: pc(req('Windows 10 64-Bit', '4 Kerne, 3,0 GHz', '12 GB', '4 GB VRAM', '125 GB SSD'), req('Windows 11 64-Bit', '8 Kerne, 3,6 GHz', '16 GB', '10 GB VRAM', '125 GB SSD')),
    storage: 125,
  },
  CS2: {
    about: 'Der Team-Shooter-Klassiker: Zwei Teams, eine Bombe, keine zweite Chance pro Runde. Counter Baguette 2 belohnt Taktik, Absprache und Zielgenauigkeit. Der Prime-Status schaltet Ranglisten-Matchmaking mit anderen Prime-Spielern frei.',
    features: ['5 gegen 5 im Wettkampfmodus', 'Ranglisten-Matchmaking', 'Baguette-Bonus für echte Profis'],
    pc: pc(req('Windows 10 64-Bit', '4 Kerne, 2,5 GHz', '8 GB', '1 GB VRAM (DirectX 11)', '85 GB'), req('Windows 11 64-Bit', '6 Kerne, 3,5 GHz', '16 GB', '4 GB VRAM', '85 GB SSD')),
    storage: 85,
  },
  ELR: {
    about: 'Erkunde ein düsteres Zwischenreich voller Burgen, Ruinen und gewaltiger Gegner. Elden Squer ist ein forderndes Action-Rollenspiel in einer offenen Welt: Lern aus jedem Fehlschlag, bau deinen Charakter frei aus und stell dich den Herrschern des Landes.',
    features: ['Riesige offene Welt', 'Freie Charakterentwicklung', 'Anspruchsvolle Bosskämpfe'],
    pc: pc(req('Windows 10 64-Bit', '4 Kerne, 3,4 GHz', '12 GB', '3 GB VRAM', '60 GB'), req('Windows 11 64-Bit', '6 Kerne, 3,6 GHz', '16 GB', '8 GB VRAM', '60 GB SSD')),
    storage: 60,
  },
  GTA6: {
    about: 'Zurück in die Sonnenstadt: Grand Theft Pilot 6 schickt dich in eine riesige, lebendige Metropole mit Stränden, Sümpfen und Neonlichtern. Erlebe eine Geschichte über zwei Gauner und erkunde die Welt zu Fuß, im Auto, im Boot oder im Flugzeug.',
    features: ['Größte offene Welt der Reihe', 'Zwei spielbare Hauptfiguren', 'Online-Modus zum Start'],
    pc: null, // nur Konsole
    storage: 150,
  },
  MHW: {
    about: 'Jage gewaltige Monster in einer wilden, sich ständig verändernden Welt. In Monster Grappler Wilds stellst du dich allein oder mit bis zu drei Freunden riesigen Bestien, sammelst Materialien und schmiedest daraus immer stärkere Waffen und Rüstungen.',
    features: ['14 Waffenarten', 'Koop mit bis zu 4 Spielern', 'Dynamisches Wetter und Ökosystem'],
    pc: pc(req('Windows 10 64-Bit', '6 Kerne, 3,0 GHz', '16 GB', '6 GB VRAM', '140 GB SSD'), req('Windows 11 64-Bit', '8 Kerne, 3,6 GHz', '16 GB', '12 GB VRAM', '140 GB SSD')),
    storage: 140,
  },
  WOW: {
    about: 'Die neue Erweiterung für World of Peacecraft öffnet unterirdische Reiche, neue Dungeons und Schlachtzüge. Leg dir mit Kriegsmeuten eine gemeinsame Sammlung über alle Charaktere an und flieg mit deinem Reittier durch ganz neue Zonen. Inklusive 30 Tage Spielzeit.',
    features: ['Neue Zonen und Dungeons', 'Gemeinsamer Fortschritt über alle Charaktere', 'Inkl. 30 Tage Spielzeit'],
    pc: pc(req('Windows 10 64-Bit', '4 Kerne, 3,0 GHz', '4 GB', '2 GB VRAM', '128 GB SSD'), req('Windows 11 64-Bit', '6 Kerne, 3,6 GHz', '16 GB', '8 GB VRAM', '128 GB SSD')),
    storage: 128,
  },
};

const keyOf = (sku) => String(sku).split('-')[0];

// Bilder in public/img/games/<KEY>/*.jpg – weitere Bilder einfach in den Ordner legen.
function gallery(key) {
  const dir = path.join(GAME_IMG, key);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => /\.(jpe?g|png|webp)$/i.test(f)).sort().map((f) => `/img/games/${key}/${f}`);
}

function info(key) {
  return INFO[key] || null;
}

async function reviews(key) {
  const list = await db('reviews as r').join('users as u', 'u.id', 'r.user_id')
    .select('r.*', 'u.name as author').where('r.game_key', key).orderBy('r.updated_at', 'desc');
  const avg = list.length ? Math.round((list.reduce((s, r) => s + r.rating, 0) / list.length) * 10) / 10 : null;
  return { list, avg, count: list.length };
}

// Bewertung anlegen oder ändern (eine pro Nutzer und Spiel).
async function saveReview(key, userId, rating, body) {
  const r = Number(rating);
  if (!Number.isInteger(r) || r < 1 || r > 10) throw new Error('Bitte eine Bewertung von 1 bis 10 wählen.');
  const text = String(body || '').trim();
  if (text.length > 2000) throw new Error('Der Text darf höchstens 2000 Zeichen lang sein.');
  const existing = await db('reviews').where({ game_key: key, user_id: userId }).first();
  if (existing) await db('reviews').where({ id: existing.id }).update({ rating: r, body: text, updated_at: db.fn.now() });
  else await db('reviews').insert({ game_key: key, user_id: userId, rating: r, body: text });
}

module.exports = { keyOf, info, gallery, reviews, saveReview };
