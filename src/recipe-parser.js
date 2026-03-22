const fs = require('fs');
const path = require('path');
const Anthropic = require('@anthropic-ai/sdk');
const crypto = require('crypto');

const RECIPES_PATH = path.join(__dirname, '..', 'recipes', 'recipes.json');
const PENDING_PATH = path.join(__dirname, '..', 'recipes', 'pending');
const SECRETS_PATH = path.join(__dirname, '..', 'config', 'secrets.json');

const VALID_CATEGORIES = ['produce', 'meat', 'seafood', 'dairy', 'bakery', 'frozen', 'pantry', 'other'];

const SYSTEM_PROMPT = `You are a recipe extraction assistant. Given a photo of a recipe (from a cookbook, magazine, handwritten card, or screen), extract it into structured JSON.

Return ONLY valid JSON with this exact structure:
{
  "name": "Recipe Name",
  "servings": 4,
  "tags": ["weeknight", "easy"],
  "ingredients": [
    {
      "name": "ingredient name (lowercase)",
      "qty": 1.5,
      "unit": "lbs|oz|cups|tbsp|tsp|whole|bunch|can|cloves|inch",
      "category": "produce|meat|seafood|dairy|bakery|frozen|pantry|other",
      "search_term": "optional Whole Foods search override"
    }
  ],
  "instructions": ["Step 1...", "Step 2..."]
}

Rules:
- Use lowercase for ingredient names
- qty must be a number (convert "one" to 1, "half" to 0.5, etc.)
- Choose the most specific category for each ingredient
- Only include search_term if the ingredient name alone would be ambiguous at Whole Foods
- Tags should include relevant labels: easy, weeknight, weekend, kid-friendly, healthy, comfort, vegetarian, vegan, gluten-free, pescatarian, 15-min, 30-min
- If servings aren't stated, estimate based on the recipe
- Return ONLY the JSON object, no markdown fences or explanation`;

function loadSecrets() {
  if (!fs.existsSync(SECRETS_PATH)) {
    throw new Error(`Missing ${SECRETS_PATH} — copy config/secrets.example.json and fill in your keys`);
  }
  return JSON.parse(fs.readFileSync(SECRETS_PATH, 'utf-8'));
}

function loadRecipes() {
  if (!fs.existsSync(RECIPES_PATH)) {
    return [];
  }
  return JSON.parse(fs.readFileSync(RECIPES_PATH, 'utf-8'));
}

function saveRecipes(recipes) {
  fs.writeFileSync(RECIPES_PATH, JSON.stringify(recipes, null, 2) + '\n');
}

function validateRecipe(recipe) {
  const errors = [];

  if (!recipe.name || typeof recipe.name !== 'string') {
    errors.push('Missing or invalid recipe name');
  }
  if (!Number.isFinite(recipe.servings) || recipe.servings < 1) {
    errors.push('Missing or invalid servings (must be a positive number)');
  }
  if (!Array.isArray(recipe.tags)) {
    errors.push('tags must be an array');
  }
  if (!Array.isArray(recipe.ingredients) || recipe.ingredients.length === 0) {
    errors.push('ingredients must be a non-empty array');
  } else {
    recipe.ingredients.forEach((ing, i) => {
      if (!ing.name) errors.push(`Ingredient ${i}: missing name`);
      if (!Number.isFinite(ing.qty) || ing.qty <= 0) errors.push(`Ingredient ${i} (${ing.name}): invalid qty`);
      if (!ing.unit) errors.push(`Ingredient ${i} (${ing.name}): missing unit`);
      if (!VALID_CATEGORIES.includes(ing.category)) {
        errors.push(`Ingredient ${i} (${ing.name}): invalid category "${ing.category}"`);
      }
    });
  }
  if (!Array.isArray(recipe.instructions)) {
    errors.push('instructions must be an array');
  }

  return errors;
}

function imageToBase64(imagePath) {
  const absPath = path.resolve(imagePath);
  if (!fs.existsSync(absPath)) {
    throw new Error(`Image not found: ${absPath}`);
  }

  const buffer = fs.readFileSync(absPath);
  const ext = path.extname(absPath).toLowerCase();
  const mimeTypes = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
  };

  const mediaType = mimeTypes[ext];
  if (!mediaType) {
    throw new Error(`Unsupported image format: ${ext}`);
  }

  return { data: buffer.toString('base64'), mediaType };
}

async function parseRecipePhoto(imagePath) {
  const secrets = loadSecrets();
  const client = new Anthropic({ apiKey: secrets.claude_api_key });
  const image = imageToBase64(imagePath);

  const response = await client.messages.create({
    model: 'claude-sonnet-4-20250514',
    max_tokens: 4096,
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'image',
            source: {
              type: 'base64',
              media_type: image.mediaType,
              data: image.data,
            },
          },
          {
            type: 'text',
            text: 'Extract this recipe into structured JSON.',
          },
        ],
      },
    ],
    system: SYSTEM_PROMPT,
  });

  const text = response.content[0].text.trim();

  // Strip markdown fences if the model included them
  const jsonStr = text.replace(/^```(?:json)?\s*/, '').replace(/\s*```$/, '');

  let parsed;
  try {
    parsed = JSON.parse(jsonStr);
  } catch (e) {
    throw new Error(`Claude returned invalid JSON: ${text.substring(0, 200)}...`);
  }

  const errors = validateRecipe(parsed);
  if (errors.length > 0) {
    throw new Error(`Recipe validation failed:\n  - ${errors.join('\n  - ')}`);
  }

  // Add metadata
  parsed.id = crypto.randomUUID();
  parsed.source = 'photo';
  parsed.addedDate = new Date().toISOString().split('T')[0];
  parsed.lastOrdered = null;
  parsed.photo = path.basename(imagePath);

  // Save to pending for review
  const pendingFile = path.join(PENDING_PATH, `${parsed.id}.json`);
  fs.writeFileSync(pendingFile, JSON.stringify(parsed, null, 2) + '\n');

  // Append to main recipes list
  const recipes = loadRecipes();
  recipes.push(parsed);
  saveRecipes(recipes);

  return {
    name: parsed.name,
    ingredientCount: parsed.ingredients.length,
    id: parsed.id,
  };
}

// CLI usage: node recipe-parser.js <image-path>
if (require.main === module) {
  const imagePath = process.argv[2];
  if (!imagePath) {
    console.error('Usage: node recipe-parser.js <image-path>');
    process.exit(1);
  }

  parseRecipePhoto(imagePath)
    .then((result) => {
      console.log(`Parsed "${result.name}" — ${result.ingredientCount} ingredients (id: ${result.id})`);
    })
    .catch((err) => {
      console.error('Error:', err.message);
      process.exit(1);
    });
}

module.exports = { parseRecipePhoto, loadRecipes, validateRecipe };
