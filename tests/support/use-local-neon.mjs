// Loaded before the server in production.test.js: sends the Neon driver to a local stand-in.
import { neonConfig } from '@neondatabase/serverless';

neonConfig.fetchEndpoint = process.env.NEON_TEST_ENDPOINT;
