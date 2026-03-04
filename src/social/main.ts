import { createSocialServer } from './server.js';

const server = createSocialServer({
  dbPath: process.env.ALAN_SOCIAL_DB ?? './social.db',
});

server.start();
