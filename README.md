# Kelly pool

Secret balls and a shared rack for kelly pool. Live at https://kellypool.vercel.app

- `index.html`: the page and its styles
- `play.js`: everything on screen, for shared games and pass-the-phone
- `game.js`: the referee. The server runs it for shared games, the browser for pass-the-phone
- `rules.js`: the ways to play and their rules text
- `api/room.js`: the only endpoint, with Redis in `api/_store.js`
- `qr.js`: [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator), MIT

Rooms live in Redis (`REDIS_URL`) and expire 24 hours after the last change. Preview and production use separate keys.

Pushing to `main` deploys to production. Other branches get a preview URL.

## Run it locally

    npm install
    REDIS_URL=redis://localhost:6379 npm run dev
    REDIS_URL=redis://localhost:6379 npm test
