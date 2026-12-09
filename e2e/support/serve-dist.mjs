import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const root = process.env.E2E_DIST ?? path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../dist/HudhudNest/browser');
const types = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.json':'application/json', '.svg':'image/svg+xml', '.png':'image/png', '.ico':'image/x-icon', '.woff2':'font/woff2', '.webmanifest':'application/manifest+json' };
http.createServer((req,res)=>{
  let p = decodeURIComponent(new URL(req.url,'http://x').pathname);
  let f = path.join(root, p);
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(root,'index.html');
  res.writeHead(200,{'content-type': types[path.extname(f)] ?? 'application/octet-stream'}); fs.createReadStream(f).pipe(res);
}).listen(4310, ()=>console.log('serving'));
