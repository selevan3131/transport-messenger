const express = require('express');
const db = require('../db/init');
const { authMiddleware } = require('../middleware/auth');

const router = express.Router();

// POST /api/signatures — создать подпись
router.post('/', authMiddleware, (req, res) => {
  const { signer_id, signer_name, signature_data, document_type, reference_id } = req.body;
  if (!signature_data || !document_type || !reference_id) {
    return res.status(400).json({ error: 'Укажите подпись, тип документа и ID документа' });
  }

  const result = db.prepare(`
    INSERT INTO document_signatures (signer_id, signer_name, signature_data, document_type, reference_id)
    VALUES (?, ?, ?, ?, ?)
  `).run(
    signer_id || req.user.id,
    signer_name || req.user.display_name,
    signature_data,
    document_type,
    reference_id
  );

  res.json({ id: result.lastInsertRowid });
});

// GET /api/signatures/:documentType/:referenceId — подписи для документа
router.get('/:documentType/:referenceId', authMiddleware, (req, res) => {
  const document_signatures = db.prepare(
    'SELECT * FROM document_signatures WHERE document_type = ? AND reference_id = ? ORDER BY created_at ASC'
  ).all(req.params.documentType, req.params.referenceId);

  res.json(document_signatures);
});

module.exports = router;
