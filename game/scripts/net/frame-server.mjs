// Serves a page that frames KICKOFF's test address on Patch's game host, on http://localhost:3000 (the one local
// address the game host lets frame a game). The game then gets Patch's script and joins Patch's rooms as a guest.
//   node scripts/net/frame-server.mjs   then open http://localhost:3000/?src=<test address>
import { createServer } from 'node:http';
const page = `<!doctype html><html><head><title>frame</title></head><body style="margin:0;background:#000"><iframe id="g" style="border:0;width:100vw;height:100vh" allow="autoplay; fullscreen; gamepad; clipboard-write"></iframe>
<script>const q = new URLSearchParams(location.search); document.getElementById('g').src = q.get('src');</script></body></html>`;
createServer((req, res) => {
  if (req.url.startsWith('/favicon')) { res.writeHead(204); res.end(); return; }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(page);
}).listen(3000, '127.0.0.1', () => console.log('frame server on http://localhost:3000'));
