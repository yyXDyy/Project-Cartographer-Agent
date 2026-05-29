import express from 'express'; const app = express(); app.post('/account/pay', (req, res) => res.json({ ok: true })); app.listen(3000);
