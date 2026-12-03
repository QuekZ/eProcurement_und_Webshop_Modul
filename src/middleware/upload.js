// Datei-Uploads im Admin (multer):
// - Produktbilder -> public/uploads (öffentlich)
// - Download-Dateien digitaler Güter -> data/downloads (geschützt, nur über Download-Token erreichbar)
const path = require('node:path');
const multer = require('multer');
const config = require('../config');
const { randomToken } = require('../utils/format');

const IMAGE_TYPES = ['.jpg', '.jpeg', '.png', '.webp', '.gif'];

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, file.fieldname === 'download_file' ? config.DOWNLOAD_DIR : config.UPLOAD_DIR),
  filename: (req, file, cb) => cb(null, `${Date.now()}-${randomToken(4)}${path.extname(file.originalname).toLowerCase()}`),
});

const productUpload = multer({
  storage,
  limits: { fileSize: 50 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (file.fieldname === 'image' && !IMAGE_TYPES.includes(path.extname(file.originalname).toLowerCase())) {
      return cb(new Error('Nur Bilder (jpg, png, webp, gif) sind als Produktbild erlaubt.'));
    }
    cb(null, true);
  },
}).fields([{ name: 'image', maxCount: 1 }, { name: 'download_file', maxCount: 1 }]);

module.exports = { productUpload };
