const express = require('express');
const multer = require('multer');
const path = require('path');
const crypto = require('crypto');
const config = require('../config');
const { authMiddleware } = require('../middleware/auth');

const router = express.Router();

// Настройка multer
const storage = multer.diskStorage({
  destination: config.uploadsDir,
  filename: (req, file, cb) => {
    // Уникальное имя: uuid + расширение
    const ext = path.extname(file.originalname).toLowerCase();
    const name = crypto.randomUUID() + ext;
    cb(null, name);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: config.maxFileSize },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (config.allowedExtensions.includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error('Недопустимый тип файла. Разрешены: ' + config.allowedExtensions.join(', ')));
    }
  }
});

// POST /api/upload — загрузка файла
router.post('/', authMiddleware, (req, res) => {
  upload.single('file')(req, res, (err) => {
    if (err) {
      if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ error: 'Файл слишком большой (макс. 10 МБ)' });
      }
      return res.status(400).json({ error: err.message });
    }

    if (!req.file) {
      return res.status(400).json({ error: 'Файл не выбран' });
    }

    res.json({
      filePath: 'uploads/' + req.file.filename,
      fileName: req.file.originalname
    });
  });
});

module.exports = router;
