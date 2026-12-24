// Loaded before an owner script in a child process: fills the stand-in store from SEED (base64 JSON of
// path -> { b64 } | { unreadable: true }).
import { fakeStore } from './fake-store.js';
const store = await fakeStore();
for (const [p, f] of Object.entries(JSON.parse(Buffer.from(process.env.SEED, 'base64').toString()))) {
  store.files.set(p, Buffer.from(f.b64 || '', 'base64'));
  if (f.unreadable) store.state.unreadable.add(p);
}
store.unref(); // the script ends when its own work does
