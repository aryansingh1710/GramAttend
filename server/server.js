require('dotenv').config();
const { validateJwtSecret } = require('./src/config/jwtConfig');

validateJwtSecret();

const app = require('./src/app');
const { connectDB } = require('./src/config/db');

const PORT = process.env.PORT || 5000;

async function startServer() {
  await connectDB();

  app.listen(PORT, () => {
    console.log(`GramAttend server listening on port ${PORT}`);
  });
}

startServer();
