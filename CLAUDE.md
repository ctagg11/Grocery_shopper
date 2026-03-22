# Grocery Automation System

## What This Project Is

A phone-first weekly grocery ordering system for a family. Every Sunday: pick recipes on phone, review the ingredient list, and the system places a Whole Foods delivery order via browser automation. During the week, recipe photos from cookbooks get added to the collection.

## Architecture

- **Phone (Safari)**: Mobile web app served over local Wi-Fi. Home screen bookmark called "Groceries." The only day-to-day interface.
- **Mac (Express.js server)**: Runs on port 3456. Serves the web app, handles recipe photo parsing, pulls Cozi list, triggers browser ordering.
- **Chrome + Claude in Chrome**: Handles Whole Foods ordering. Navigates Amazon/Whole Foods, searches items, adds to cart, reads delivery slots. Uses logged-in Amazon session.
- **Cozi MCP Server / py-cozi**: Pulls the family's running shopping list from the Cozi app.
- **Claude API (vision)**: Parses recipe photos into structured JSON. The only AI piece that runs at order-time is Claude in Chrome.

## Key Files

| File | Purpose |
|------|---------|
| `recipes/recipes.json` | Master recipe collection (structured JSON) |
| `recipes/pending/` | Newly parsed recipes awaiting review |
| `config/secrets.json` | Cozi credentials, API keys (**NEVER commit**) |
| `config/ingredient-map.json` | Maps recipe ingredient names → Whole Foods search terms |
| `config/pantry-staples.json` | Items always on hand (auto-unchecked) |
| `orders/` | Order history by date |
| `src/recipe-parser.js` | Photo → structured recipe JSON via Claude API |
| `src/recipe-server.js` | Express.js server (web app + photo upload endpoint) |
| `src/cozi-pull.js` | Fetches Cozi shopping list |
| `src/order-placer.js` | Claude in Chrome ordering automation |

## Sunday Flow

1. Open "Groceries" on phone
2. Pick 4-5 recipes (tap to select)
3. Review merged ingredient list + Cozi items (uncheck what I have)
4. Tap "Place Order" — browser automation runs on Mac
5. Phone shows real-time progress
6. Review substitutions, pick delivery slot
7. Confirm → order placed → Cozi items marked done

## Recipe JSON Structure

```json
{
  "id": "uuid",
  "title": "Recipe Name",
  "source": "cookbook name or URL",
  "servings": 4,
  "prepTime": "15 min",
  "cookTime": "30 min",
  "ingredients": [
    {
      "item": "chicken thighs",
      "quantity": 2,
      "unit": "lbs",
      "wholeFoodsSearch": "boneless skinless chicken thighs",
      "isPantryStaple": false
    }
  ],
  "instructions": ["Step 1...", "Step 2..."],
  "tags": ["weeknight", "protein"],
  "photo": "path/to/original/photo.jpg",
  "addedDate": "2026-03-22",
  "lastOrdered": "2026-03-15"
}
```

## Development Guidelines

- **Server**: Node.js with Express. No build step — plain JS served directly.
- **Frontend**: Vanilla HTML/CSS/JS. Mobile-first. No frameworks. Keep it fast on phone Safari.
- **Secrets**: All credentials live in `config/secrets.json`. This file is gitignored. Never hardcode keys.
- **Recipe parsing**: Uses Claude API with vision. Prompt lives in `src/recipe-parser.js`. Output must match the recipe JSON structure above.
- **Ingredient mapping**: When a recipe ingredient doesn't have a good Whole Foods search term, add an entry to `config/ingredient-map.json`.
- **Pantry staples**: Items in `config/pantry-staples.json` are unchecked by default in the review step. User can re-check if they're out.
- **Order history**: Each order saves to `orders/YYYY-MM-DD.json` with the full ingredient list, substitutions, and delivery slot.
- **Browser automation**: `src/order-placer.js` drives Chrome. Assumes an active Amazon login session. Does not store Amazon credentials.

## Important Constraints

- No cloud deployment — runs entirely on local Mac over home Wi-Fi
- Phone UI must work offline-first where possible (recipe browsing)
- Keep dependencies minimal — this is a personal tool, not a product
- Never commit `config/secrets.json` or any API keys
- Recipe photos may be large; resize before storing
- Whole Foods availability changes constantly — the ordering flow must handle item-not-found gracefully
