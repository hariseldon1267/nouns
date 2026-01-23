# Production Migration Guide

## Overview
This guide covers migrating your Wordy game database from local to production, including:
1. Migrating user roles (adding the new `role` field)
2. Synchronizing words database

---

## Prerequisites

### Get Your Production MongoDB URI
From your MongoDB Atlas dashboard or Render environment variables:
```
mongodb+srv://username:password@cluster.mongodb.net/dbname
```

**⚠️ Important**: Test with a backup first or during low-traffic hours!

---

## 1. Migrate User Roles on Production

This adds the `role` field to all existing users.

### Option A: Direct Production Migration (Recommended)

```bash
cd backend

# Set your production MongoDB URI and run migration
MONGODB_URI="your_production_mongodb_uri" npx ts-node migrateUserRolesProduction.ts
```

**What it does:**
- Adds `role: "user"` to all users without a role field
- Shows summary of total/admin/regular users
- Non-destructive (only adds missing field)

### Option B: Via Render Dashboard

1. Add the migration script to your production deployment
2. SSH into your Render instance
3. Run: `npx ts-node migrateUserRolesProduction.ts`

---

## 2. Promote User to Admin

After migration, promote yourself to admin:

### Using MongoDB Compass:
1. Connect to production database
2. Find `users` collection
3. Find your user by email
4. Edit document, set `role: "admin"`
5. Save

### Using MongoDB Shell:
```bash
mongosh "your_production_mongodb_uri"

use mygame  # or your database name

db.users.updateOne(
  { email: "your@email.com" },
  { $set: { role: "admin" } }
)

db.users.findOne({ email: "your@email.com" })  # Verify
```

### Using the makeAdmin Script:
```bash
MONGODB_URI="your_production_mongodb_uri" npx ts-node makeAdmin.ts your@email.com
```

---

## 3. Synchronize Words Database

You have three options:

### Option A: Direct Sync (Fastest - Recommended)

Syncs local words directly to production:

```bash
cd backend

PRODUCTION_MONGODB_URI="your_production_mongodb_uri" npx ts-node syncWords.ts
```

**What it does:**
- Reads all words from local database
- Connects to production
- Inserts new words
- Updates changed descriptions
- Skips identical words

### Option B: Export then Import

Step 1 - Export from local:
```bash
cd backend
npx ts-node exportWords.ts
```

This creates: `backend/exports/words-export-YYYY-MM-DDTHH-MM-SS.json`

Step 2 - Import to production:
```bash
MONGODB_URI="your_production_mongodb_uri" npx ts-node importWords.ts exports/words-export-YYYY-MM-DDTHH-MM-SS.json
```

**Benefits:**
- Can review exported data before importing
- Can transfer file to another machine
- Can keep backups of word lists

### Option C: MongoDB Tools (Native)

```bash
# Export from local
mongodump --uri="mongodb://localhost:27017/mygame" --collection=words --out=./dump

# Import to production
mongorestore --uri="your_production_mongodb_uri" --collection=words ./dump/mygame/words.bson
```

---

## 4. Verify Production

After migration, verify everything works:

### Check Users:
```bash
mongosh "your_production_mongodb_uri"

db.users.findOne()  # Should have 'role' field

db.users.countDocuments({ role: "admin" })  # Should be >= 1
db.users.countDocuments({ role: "user" })   # Should match total users - admins
```

### Check Words:
```bash
db.words.countDocuments()  # Should be 41,492 (or your total)

db.words.findOne()  # Verify word structure
```

### Test Admin Panel:
1. Deploy updated backend code to production
2. Login as admin user
3. Navigate to `/admin`
4. Verify you can access Users and Words pages

---

## 5. Deploy Updated Backend Code

Don't forget to deploy the updated backend code with:
- New `role` field in User model
- Admin endpoints
- Updated CORS settings (includes DELETE method)

### Via Git (if using Render auto-deploy):
```bash
git add .
git commit -m "Add admin panel with role-based access"
git push origin main
```

Render will automatically redeploy.

### Manual Deploy:
Follow your hosting provider's deployment process.

---

## Troubleshooting

### "Connection timeout" or "Authentication failed"
- Check MongoDB URI is correct
- Verify IP whitelist in MongoDB Atlas (add your IP or 0.0.0.0/0)
- Check username/password are URL-encoded

### "No words imported"
- Verify local database has words: `npx ts-node exportWords.ts`
- Check export file size (should be ~5-10 MB)

### "Cannot find module"
- Run `npm install` in backend directory
- Ensure all TypeScript files are compiled

### Admin endpoints return 403
- Verify user has `role: "admin"` in database
- Check backend logs for errors
- Verify CORS settings include DELETE method

---

## Rollback Plan

If something goes wrong:

### Rollback Users:
```bash
# Remove role field from all users
mongosh "your_production_mongodb_uri"
db.users.updateMany({}, { $unset: { role: "" } })
```

### Restore Words:
If you have a backup:
```bash
mongorestore --uri="your_production_mongodb_uri" --drop ./backup/mygame/words.bson
```

---

## Summary Checklist

- [ ] Backup production database (optional but recommended)
- [ ] Run user role migration on production
- [ ] Promote at least one user to admin
- [ ] Sync words database (choose one method)
- [ ] Deploy updated backend code
- [ ] Verify admin panel access
- [ ] Test word management (add/delete)
- [ ] Test user management

---

## Quick Reference

```bash
# Migrate users
MONGODB_URI="prod_uri" npx ts-node migrateUserRolesProduction.ts

# Make admin
MONGODB_URI="prod_uri" npx ts-node makeAdmin.ts your@email.com

# Sync words (recommended)
PRODUCTION_MONGODB_URI="prod_uri" npx ts-node syncWords.ts

# Or export/import
npx ts-node exportWords.ts
MONGODB_URI="prod_uri" npx ts-node importWords.ts exports/words-export-XXX.json
```
