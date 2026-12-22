// Vercel routes both HTTP and native WebSocket upgrades to this server.
// The release build emits Node ESM from the same TS sources as Docker.
export { default } from "../runtime/server.js";
