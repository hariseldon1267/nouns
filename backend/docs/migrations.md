# Temporarily set the production MongoDB URI

export MONGODB_URI="mongodb+srv://your-actual-uri-here"

# Run the migration

npx ts-node backend/migrateRatings.ts
