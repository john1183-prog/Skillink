# Monitoring

- `node tools/monitor.mjs https://host` checks the database (through `/api/health`), the signing keys and the badge status list. Exit 1 means something is wrong.
- **TODO** (needs hosting): run it every 5 minutes from a machine or uptime service that is not the server, and send its failures to the owner. A check run on the server cannot report that the server is down.
- Server errors are logged without personal data (`server/lib/log.js`). **TODO** (needs hosting): keep the logs and look at them daily during the pilot.
- `/status/` is a public page on the front end's host. It asks the service whether it is up and shows notices written by hand. It only helps if the front end and the server are on different hosts.
