// Long-running server (local, Render, Railway…). Vercel uses api/index.js instead.
import app from './app.js';

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Pitchlink running on http://localhost:${PORT}`));
