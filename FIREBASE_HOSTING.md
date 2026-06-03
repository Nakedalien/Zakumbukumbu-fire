# Firebase Hosting Guide

These steps deploy the app fully on Firebase: Hosting, Authentication, Firestore, and Storage.

## 1. Create the Firebase Project

1. Go to the Firebase Console.
2. Create a project.
3. Add a Web App.
4. Copy the web app config values.

## 2. Enable Firebase Products

In the Firebase Console:

1. Authentication: enable the Email/Password sign-in provider.
2. Firestore Database: create a database.
3. Storage: create a bucket.

Use production mode if the console asks. The checked-in rules files will replace the starter rules when you deploy.

## 3. Add Local Environment Variables

Create `.env.local` in the project root:

```env
VITE_FIREBASE_API_KEY=your_web_api_key
VITE_FIREBASE_AUTH_DOMAIN=your-project-id.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=your-project-id
VITE_FIREBASE_STORAGE_BUCKET=your-project-id.firebasestorage.app
VITE_FIREBASE_MESSAGING_SENDER_ID=your_sender_id
VITE_FIREBASE_APP_ID=your_web_app_id
```

If your Storage bucket shown in Firebase uses `your-project-id.appspot.com`, use that exact value instead.

## 4. Install and Login to the Firebase CLI

```bash
npm install -g firebase-tools
firebase login
```

Then connect this local folder to your Firebase project:

```bash
firebase use --add
```

Choose your Firebase project and set the alias to `default`.

## 5. Verify Locally

```bash
npm install
npm run lint
npm run build
```

Optional local preview:

```bash
npm run preview
```

## 6. Deploy

```bash
firebase deploy --only hosting,firestore,storage
```

Firebase will deploy:

- `dist/` to Firebase Hosting
- `firestore.rules` to Cloud Firestore
- `storage.rules` to Firebase Storage

## 7. After Deploy

1. Open the Hosting URL printed by the CLI.
2. Create a creator account through the app.
3. Create a memorial with a photo.
4. Open the memorial page in a private browser window and add a guest eulogy.
5. Log back in as the creator and test deleting a eulogy, photo, and memorial.

## Notes

- The app stores public memorial data in Firestore and public photo files in Storage.
- Guests can add eulogies and photos to existing memorials. This matches the original app behavior.
- Existing PostgreSQL data is not automatically imported. Export/import can be added as a separate migration if you already have live data.
