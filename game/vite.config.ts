import { appendFileSync, existsSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import { MapShelf } from './server/maps.ts';
import { RoomServer } from './server/rooms.ts';
import { SocialServer } from './server/social.ts';

// The sounds that are really in public/audio/sfx, for the game to ask for only those (src/audio/audio.ts). A copy of
// the game from its open repository has only some of them (MISSING_ASSETS.md says why and how to put the rest
// back), and asking for the others would only fill the console with failed requests.
function soundList(): Plugin {
  const id = 'virtual:sfx-list';
  const dir = fileURLToPath(new URL('./public/audio/sfx', import.meta.url));
  return {
    name: 'sfx-list',
    resolveId: (s) => (s === id ? `\0${id}` : null),
    load(s) {
      if (s !== `\0${id}`) return null;
      let names: string[] = [];
      try {
        names = readdirSync(dir).filter((f) => f.endsWith('.opus')).map((f) => f.slice(0, -5)).sort();
      } catch {
        // no folder: no sounds
      }
      return `export default ${JSON.stringify(names)};`;
    },
  };
}

// While the smoothness readout is on (src/render/readout.ts), the page hands over a few lines of timings now and then, and
// they are added to "Smoothness log.txt" in the game's folder. Only while playing from this computer: a finished build has no such thing.
function smoothnessLog(): Plugin {
  const file = fileURLToPath(new URL('../Smoothness log.txt', import.meta.url));
  const MOST = 2_000_000; // bytes: past this the file starts again
  return {
    name: 'smoothness-log',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__smoothness', (req, res) => {
        // (another site open in the browser can't send this type of content here without being refused first)
        if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json') { res.statusCode = 405; res.end(); return; }
        let body = '';
        req.on('data', (d) => { body += d; if (body.length > 20_000) req.destroy(); });
        req.on('end', () => {
          try {
            const text = (JSON.parse(body) as object[]).map((l) => JSON.stringify(l) + '\n').join('');
            if (existsSync(file) && statSync(file).size > MOST) writeFileSync(file, text);
            else appendFileSync(file, text);
            res.statusCode = 204;
          } catch {
            res.statusCode = 400;
          }
          res.end();
        });
      });
    },
  };
}

// Community maps while playing from this computer: the same shelf the real server has (server/maps.ts).
function communityMaps(): Plugin {
  return {
    name: 'community-maps',
    apply: 'serve',
    configureServer(server) {
      const maps = new MapShelf();
      server.middlewares.use((req, res, next) => { if (!maps.handle(req, res)) next(); });
    },
  };
}

// Online rooms while playing from this computer (npm run dev): the same rooms the real server has (server/main.ts).
function onlineRooms(): Plugin {
  return {
    name: 'online-rooms',
    apply: 'serve',
    configureServer(server) {
      if (!server.httpServer) return;
      const rooms = new RoomServer();
      rooms.attach(server.httpServer);
      const social = new SocialServer(rooms);
      social.attach(server.httpServer);
      server.httpServer.on('close', () => { rooms.close(); social.close(); });
    },
  };
}

// Fantasy mode's panda isn't in the open repository (MISSING_ASSETS.md). Without his animations there is no Fantasy mode;
// without his body a stand-in takes his place, and without his sprint he runs faster instead (src/render/panda.ts).
const has = (f: string): boolean => existsSync(fileURLToPath(new URL(`./public/panda/${f}`, import.meta.url)));
const panda = has('panda.glb') && has('panda.json');

export default defineConfig({
  base: './',
  define: { PANDA_BODY: JSON.stringify(panda ? 'panda' : 'fighter'), PANDA_SPRINT: JSON.stringify(has('sprint.glb')), FANTASY: JSON.stringify(has('anims.glb')) },
  plugins: [soundList(), smoothnessLog(), onlineRooms(), communityMaps()],
  // the npm libraries' licence notices travel with every build (three.js, postprocessing)
  build: { target: 'es2022', chunkSizeWarningLimit: 4000, license: { fileName: 'THIRD-PARTY-NOTICES.md' } },
  server: { host: '127.0.0.1', hmr: { overlay: false } },
});
