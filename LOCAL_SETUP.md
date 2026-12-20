# Wordy Game - Local Development Setup Guide

This guide will help you set up the Wordy Game project on a new local machine.

## Prerequisites

- Node.js (v18 or higher recommended)
- Docker (for MongoDB)
- Git

## Step 1: Clone and Install Dependencies

```bash
# Clone the repository
git clone <repository-url>
cd nouns

# Install backend dependencies
cd backend
npm install

# IMPORTANT: Rebuild bcrypt for your platform
npm rebuild bcrypt

# Install app dependencies (Expo; npm)
cd ../mobile
npm install
```

## Step 2: Set Up MongoDB with Docker

```bash
# Install Docker (if not already installed)
sudo apt-get install -y docker.io
sudo systemctl start docker
sudo systemctl enable docker

# Add your user to docker group (to run without sudo)
sudo usermod -aG docker $USER
newgrp docker

# Run MongoDB container
docker run -d -p 27017:27017 --name mongodb-wordy mongo:latest

# Verify MongoDB is running
docker ps | grep mongodb-wordy
```

### Managing MongoDB Container

```bash
# Stop MongoDB
docker stop mongodb-wordy

# Start MongoDB
docker start mongodb-wordy

# View logs
docker logs mongodb-wordy

# Remove container (if needed)
docker rm -f mongodb-wordy
```

## Step 3: Configure Environment Variables

Create a `.env` file in the `backend` folder:

```bash
cd backend
```

Create `backend/.env` with the following content:

```env
MONGODB_URI=mongodb://localhost:27017/mygame
SESSION_SECRET=local-dev-secret-change-this
FRONTEND_URL=http://localhost:8081
NODE_ENV=development
PORT=4000
```

**IMPORTANT:** The database name must be `mygame` (not `wordy-game`) to match the codebase.

## Step 4: Seed the Database

```bash
cd backend

# Seed the word dictionary (41,492 words)
npx tsx dbscript.ts

# Create test users
npx tsx createUsers.ts
```

This will create three test users:
- Email: `alice@test.com`, Password: `password123`
- Email: `bob@test.com`, Password: `password123`
- Email: `charlie@test.com`, Password: `password123`

## Step 5: Run the Application

Open two terminal windows:

**Terminal 1 - Backend:**
```bash
cd nouns
npm run dev:backend
```

**Terminal 2 - App (web):**
```bash
cd nouns
npm run dev:mobile-web
```

The application will be available at:
- App (web): http://localhost:8081
- Backend: http://localhost:4000

## Common Issues & Troubleshooting

### Issue: bcrypt "invalid ELF header" error

**Cause:** Native bcrypt bindings compiled for different platform/architecture

**Solution:**
```bash
cd backend
npm rebuild bcrypt
# OR completely reinstall:
npm uninstall bcrypt && npm install bcrypt
```

Then restart the backend server.

### Issue: 401 Unauthorized on login

**Possible causes:**

1. **Wrong database name** - Make sure `.env` has `MONGODB_URI=mongodb://localhost:27017/mygame` (not `wordy-game`)

2. **Users created before bcrypt was fixed** - Recreate users after fixing bcrypt:
   ```bash
   cd backend
   npx tsx createUsers.ts
   ```

3. **Backend not restarted after .env changes** - Always restart the backend after modifying `.env`

### Issue: MongoDB connection errors

**Solution:**
```bash
# Check if MongoDB container is running
docker ps | grep mongodb-wordy

# If not running, start it
docker start mongodb-wordy

# Check logs for errors
docker logs mongodb-wordy
```

### Issue: Frontend can't connect to backend

**Check:**
1. Backend is running on port 4000: `curl http://localhost:4000/api/isAuthenticated`
2. CORS is configured correctly (check `FRONTEND_URL` in `.env`)
3. The app is making requests to the correct URL (check `mobile/src/config.ts`)

## Database Access

### Using MongoDB for VS Code Extension

1. Install "MongoDB for VS Code" extension
2. Add connection: `mongodb://localhost:27017`
3. Browse to `mygame` database
4. Collections: `users`, `words`, `games`

### Using MongoDB Compass (GUI)

Download from: https://www.mongodb.com/products/compass

Connection string: `mongodb://localhost:27017`

## Project Structure

```
nouns/
├── backend/
│   ├── src/
│   │   ├── server.ts           # Main Express server
│   │   ├── WebSocketManager.ts # Socket.io logic
│   │   ├── passportConfig.js   # Authentication
│   │   └── utils.ts
│   ├── models/
│   │   ├── User.ts
│   │   ├── Word.ts
│   │   └── Game.ts
│   ├── dbscript.ts             # Database seeding
│   ├── createUsers.ts          # User creation script
│   └── .env                    # Environment variables
├── mobile/                     # Expo app (iOS, Android, web)
│   └── src/app/                # Screens (Expo Router)
└── package.json                # Root scripts
```

## Development Workflow

1. Make code changes
2. Backend restarts on save with `npm run dev:watch` (plain `npm run dev` doesn't)
3. App auto-reloads (Expo)
4. Test in browser at http://localhost:8081

## Production vs Development

This project works in production on Render and locally on macOS. Key differences:

- **Production:** Uses MongoDB Atlas, session store in MongoDB, secure cookies
- **Development:** Uses local MongoDB, in-memory session store, non-secure cookies

The `.env` `NODE_ENV=development` setting controls this behavior.

## Notes for New Developers

- The game uses Socket.io for real-time multiplayer
- Passwords are hashed with bcrypt (10 rounds)
- Session management via Passport.js with express-session
- Game state stored in MongoDB
- 90-second turn timer per player
- Words must be in the 41,492-word dictionary

## Quick Reference Commands

```bash
# Start everything (from root)
npm run dev:backend    # Terminal 1
npm run dev:mobile-web # Terminal 2

# Database operations
npx tsx dbscript.ts      # Seed words
npx tsx createUsers.ts   # Create test users

# Docker MongoDB
docker start mongodb-wordy   # Start
docker stop mongodb-wordy    # Stop
docker logs mongodb-wordy    # Logs

# Troubleshooting
npm rebuild bcrypt           # Fix bcrypt issues
docker restart mongodb-wordy # Restart database
```

## Testing Login

1. Navigate to http://localhost:8081/login
2. Use credentials: `alice@test.com` / `password123`
3. Should redirect to game lobby on success

## Getting Help

- Check `CLAUDE.md` for project architecture details
- Review backend logs for authentication errors
- Use MongoDB extension to inspect database state
- Verify environment variables in `.env`
