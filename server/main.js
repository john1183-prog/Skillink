// Starts the Skillink server: the app files and the API from one small process.
// Development: node server/main.js   (sign-in codes are printed to this terminal)
// Settings come from environment variables; see server/lib/config.js.
import http from 'node:http';
import { loadConfig } from './lib/config.js';
import { createApp, configureServer } from './app.js';

const config = loadConfig();
const app = createApp(config);
const server = configureServer(http.createServer(app.handler));

server.listen(config.port, config.host, () => {
  console.log(`Skillink is running at http://${config.host}:${config.port} (mail: ${config.mail.driver})`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close();
    app.close();
    process.exit(0);
  });
}
