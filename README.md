# ZaKumbukumbu

React/Vite memorial site hosted on Firebase.

The app now uses:

- Firebase Hosting for the built React app
- Firebase Authentication for creator accounts
- Cloud Firestore for memorials, eulogies, photo metadata, and creator profiles
- Firebase Storage for uploaded memorial photos

The old Express/PostgreSQL API is no longer required by the frontend.

## Local Setup

1. Install dependencies:

```bash
npm install
```

2. Create `.env.local` from `.env.example` and paste your Firebase web app values:

```env
VITE_FIREBASE_API_KEY=your_web_api_key
VITE_FIREBASE_AUTH_DOMAIN=your-project-id.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=your-project-id
VITE_FIREBASE_STORAGE_BUCKET=your-project-id.firebasestorage.app
VITE_FIREBASE_MESSAGING_SENDER_ID=your_sender_id
VITE_FIREBASE_APP_ID=your_web_app_id
```

3. Start the app:

```bash
npm run dev
```

## Firebase Setup

In the Firebase Console:

1. Create a Firebase project.
2. Add a Web App and copy the config values into `.env.local`.
3. Enable Authentication with the Email/Password provider.
4. Create a Cloud Firestore database.
5. Create a Firebase Storage bucket.
6. Deploy `firestore.rules`, `storage.rules`, and Hosting.

Full deployment steps are in `FIREBASE_HOSTING.md`.

## Scripts

```bash
npm run dev
npm run lint
npm run build
npm run preview
```

## Data Model

Firestore collections:

- `users`
- `memorials`
- `eulogy_entries`
- `memorial_photos`

Storage paths:

- `memorial-photos/{memorialId}/{fileName}`

Creator accounts can create and manage memorials. Guests can add eulogies and photos to existing memorials, matching the original app behavior.
