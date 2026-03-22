const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { parseRecipePhoto, loadRecipes } = require('./recipe-parser');

const SECRETS_PATH = path.join(__dirname, '..', 'config', 'secrets.json');
const UPLOAD_DIR = path.join(__dirname, '..', 'uploads');

// Ensure upload directory exists
if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

function loadSecrets() {
  if (!fs.existsSync(SECRETS_PATH)) {
    throw new Error(`Missing ${SECRETS_PATH}`);
  }
  return JSON.parse(fs.readFileSync(SECRETS_PATH, 'utf-8'));
}

// Multer config — store uploaded photos with original extension
const storage = multer.diskStorage({
  destination: UPLOAD_DIR,
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname) || '.jpg';
    cb(null, `recipe-${Date.now()}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 20 * 1024 * 1024 }, // 20MB max
  fileFilter: (req, file, cb) => {
    const allowed = ['.jpg', '.jpeg', '.png', '.gif', '.webp'];
    const ext = path.extname(file.originalname).toLowerCase();
    if (allowed.includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error(`Unsupported file type: ${ext}`));
    }
  },
});

const app = express();
app.use(express.json());

// API key auth middleware
function authMiddleware(req, res, next) {
  const secrets = loadSecrets();
  const apiKey = secrets.server_api_key;

  // Skip auth if no key is configured
  if (!apiKey) return next();

  const provided = req.headers['x-api-key'] || req.query.api_key;
  if (!provided || provided !== apiKey) {
    return res.status(401).json({ error: 'Invalid or missing API key' });
  }
  next();
}

app.use(authMiddleware);

// POST /recipe — upload a recipe photo and parse it
app.post('/recipe', upload.single('photo'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No photo uploaded. Send a file with field name "photo".' });
  }

  try {
    const result = await parseRecipePhoto(req.file.path);
    res.json({
      success: true,
      recipe: result.name,
      ingredientCount: result.ingredientCount,
      id: result.id,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /recipes — list all recipes
app.get('/recipes', (req, res) => {
  try {
    const recipes = loadRecipes();

    // Optional tag filter: GET /recipes?tag=weeknight
    const tagFilter = req.query.tag;
    if (tagFilter) {
      const filtered = recipes.filter((r) => r.tags.includes(tagFilter));
      return res.json({ count: filtered.length, recipes: filtered });
    }

    res.json({ count: recipes.length, recipes });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /recipes/:id — get a single recipe
app.get('/recipes/:id', (req, res) => {
  try {
    const recipes = loadRecipes();
    const recipe = recipes.find((r) => r.id === req.params.id);
    if (!recipe) {
      return res.status(404).json({ error: 'Recipe not found' });
    }
    res.json(recipe);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /recipes/:id — remove a recipe
app.delete('/recipes/:id', (req, res) => {
  try {
    const recipes = loadRecipes();
    const index = recipes.findIndex((r) => r.id === req.params.id);
    if (index === -1) {
      return res.status(404).json({ error: 'Recipe not found' });
    }
    const removed = recipes.splice(index, 1)[0];
    const recipesPath = path.join(__dirname, '..', 'recipes', 'recipes.json');
    fs.writeFileSync(recipesPath, JSON.stringify(recipes, null, 2) + '\n');
    res.json({ success: true, removed: removed.name });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', recipeCount: loadRecipes().length });
});

const PORT = process.env.PORT || 3456;
app.listen(PORT, '0.0.0.0', () => {
  console.log(`Grocery server running on http://0.0.0.0:${PORT}`);
  console.log(`Endpoints:`);
  console.log(`  POST /recipe       — upload a recipe photo`);
  console.log(`  GET  /recipes      — list all recipes (?tag=weeknight)`);
  console.log(`  GET  /recipes/:id  — get one recipe`);
  console.log(`  DELETE /recipes/:id — remove a recipe`);
  console.log(`  GET  /health       — health check`);
});

module.exports = app;
