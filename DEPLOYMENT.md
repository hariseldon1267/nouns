# Deployment Instructions for DigitalOcean App Platform

## Prerequisites

1. **GitHub Repository**: Ensure your code is pushed to a GitHub repository
2. **DigitalOcean Account**: Sign up at [DigitalOcean](https://www.digitalocean.com/)
3. **MongoDB Database**: You can use DigitalOcean's managed MongoDB or MongoDB Atlas

## Deployment Steps

### 1. Prepare Your Repository

Ensure all code changes are committed and pushed to your main branch:

```bash
git add .
git commit -m "Prepare for production deployment"
git push origin main
```

### 2. Create App on DigitalOcean

1. Go to [DigitalOcean Apps](https://cloud.digitalocean.com/apps)
2. Click "Create App"
3. Choose "GitHub" as your source
4. Connect your GitHub account and select your repository
5. Choose the `main` branch
6. DigitalOcean will auto-detect the app.yaml configuration

### 3. Configure Environment Variables

Set these environment variables in the DigitalOcean App Platform:

**Backend Service:**
- `NODE_ENV`: `production`
- `MONGODB_URI`: Your MongoDB connection string
- `SESSION_SECRET`: A secure random string (generate with `openssl rand -base64 32`)
- `FRONTEND_URL`: Will be auto-populated after frontend deployment

**Frontend Service:**
- `NEXT_PUBLIC_BACKEND_URL`: Will be auto-populated after backend deployment

### 4. Database Setup

#### Option A: DigitalOcean Managed MongoDB
1. In your app settings, add a MongoDB database component
2. Use the provided connection string for `MONGODB_URI`

#### Option B: MongoDB Atlas
1. Create a cluster on [MongoDB Atlas](https://www.mongodb.com/atlas)
2. Get the connection string and add it as `MONGODB_URI`
3. Make sure to whitelist DigitalOcean's IP ranges

### 5. Deploy

1. Review your configuration
2. Click "Create Resources"
3. Wait for deployment to complete (usually 5-10 minutes)

### 6. Post-Deployment

1. Update environment variables with the actual app URLs
2. Test the application functionality
3. Set up custom domains if needed

## Important Notes

- **WebSockets**: DigitalOcean App Platform supports WebSockets, so Socket.io will work correctly
- **CORS**: The app is configured to use environment variables for CORS origins
- **Sessions**: Cookie settings are configured for production with secure flags
- **Build Process**: Both frontend and backend have optimized build processes

## Troubleshooting

- Check the "Runtime Logs" in DigitalOcean App Platform for any errors
- Ensure all environment variables are set correctly
- Verify MongoDB connection string and network access
- Make sure GitHub repository is accessible and contains latest code

## Estimated Costs

- **Basic Plan**: ~$12-15/month for both frontend and backend services
- **MongoDB**: Additional cost depending on usage (DigitalOcean managed or Atlas free tier)