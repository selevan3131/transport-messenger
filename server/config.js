require('dotenv').config();

module.exports = {
  port: process.env.PORT || 3000,
  jwtSecret: process.env.JWT_SECRET || 'default-secret-change-me',
  maxFileSize: 10 * 1024 * 1024,
  allowedExtensions: ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.pdf', '.doc', '.docx', '.webm', '.ogg', '.mp3', '.wav', '.mp4', '.avi'],
  uploadsDir: require('path').join(__dirname, '..', 'uploads'),
  backupsDir: require('path').join(__dirname, '..', 'backups'),
  vapidPublicKey: 'BG4y-1JoDszX9h8-cDMr2jogrzx2MmXiwIPhV3jHUuwU9IzRQFARhuRcmOZg69VkKsYjnI9F9CKYvKZBLFadxg0',
  vapidPrivateKey: 'wLxkKulGcTNIREB1KFdmJhZnJ4PEzIGyzxt3l8GToaA',
};
