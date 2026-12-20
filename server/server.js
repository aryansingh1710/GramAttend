require('dotenv').config();
const { validateJwtSecret } = require('./src/config/jwtConfig');

validateJwtSecret();

const app = require('./src/app');
const { connectDB } = require('./src/config/db');
const { startActivationOutboxWorker } = require('./src/services/activationOutbox');

const PORT = process.env.PORT || 5000;

async function startServer() {
  const connected = await connectDB();
  if (connected) startActivationOutboxWorker();

  app.listen(PORT, () => {
    console.log(`GramAttend server listening on port ${PORT}`);
  });
}

startServer();
