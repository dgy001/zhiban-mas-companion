import fs from 'node:fs';
import { loadEnvFile } from 'node:process';
import { fileURLToPath } from 'node:url';

// Environment variables supplied by the server take precedence over .env.
const file = fileURLToPath(new URL('../.env', import.meta.url));
if (fs.existsSync(file)) loadEnvFile(file);
