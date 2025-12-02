// routes/aiRoutes.js
const express = require('express');
const router = express.Router();
const aiController = require('../controllers/aiController');
const { authenticate } = require('../middleware/auth');
const { uploadSingle } = require('../middleware/upload');

router.post('/analyze-image', authenticate, uploadSingle('image'), aiController.analyzeServiceImage);
router.post('/match-request', authenticate, aiController.matchRequestToProviders);
router.post('/generate-description', authenticate, aiController.generateServiceDescription);
router.post('/suggest-categories', authenticate, aiController.suggestServiceCategories);
router.post('/price-suggestion', authenticate, aiController.suggestServicePrice);

module.exports = router;