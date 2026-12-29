// Bundled into vendor/blob-client.js by `npm run build:client`, so the page loads no
// third-party script at runtime. The build sets the helper's retries to 2 (it reads them from a
// setting no browser has, and its own default of 10 keeps a failing upload waiting for 25 minutes).
export { upload } from '@vercel/blob/client';
