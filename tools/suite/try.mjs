// Stand-ins to try the viewer against on a developer's machine, with the distance of a real service:
//
//   node tools/suite/try.mjs --src <the three repositories> --modules <node_modules> --dir <a folder that becomes Briefcase>
//        [--port 4890]      Briefcase, Write, Calc and Present listen on this port and the next three
//        [--delay 120]      milliseconds before each answer    [--rate 3000000]  bytes a second for file bytes
//
// Calc is the one its own web app is developed against (silicon-calc/web/mock). Write and Present are here
// (standins/): enough of each service for its own front end to open, edit live, comment, share and show versions.
// Point a dev Beetle at them with <data>/dev-services.json, which this prints. Nothing here is part of Beetle.
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { start } from "../../test/standins/services.js";

const args = Object.fromEntries(process.argv.slice(2).join(" ").split("--").filter(Boolean).map(a => { const [k, ...v] = a.trim().split(" "); return [k, v.join(" ") || true]; }));
const port = Number(args.port) || 4890;
const delay = Number(args.delay ?? 120);
const rate = Number(args.rate) || 3_000_000;
const need = createRequire(path.join(path.resolve(String(args.modules)), "x.js"));
const src = path.resolve(String(args.src));

const claims = { sub: "00000000-0000-4000-8000-000000000000", id: "c:dev", kind: "carbon", name: "Dev Carbon" };
const token = ["e30", Buffer.from(JSON.stringify(claims)).toString("base64url"), "sig"].join(".");
const basic = await start({ dir: path.resolve(String(args.dir)) });

// One service, with its distance: every answer waits `delay`, and its bytes come at `rate`.
// GET /_asked answers what was asked of it and how many bytes went out, and starts the list again.
function away(name, at, to) {
  let asked = [];
  const server = http.createServer((req, res) => {
    if (req.url === "/_asked") { res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify(asked)); asked = []; return; }
    if (name === "calc" && javascript(req, res)) return;
    const line = { method: req.method, url: req.url, range: req.headers.range, status: 0, bytes: 0 };
    asked.push(line);
    setTimeout(() => {
      const u = new URL(to);
      const up = http.request({ host: u.hostname, port: u.port, method: req.method, path: req.url, headers: req.headers }, from => {
        line.status = from.statusCode;
        res.writeHead(from.statusCode, from.headers);
        if (/event-stream/.test(from.headers["content-type"] || "")) { res.flushHeaders(); from.pipe(res); return; }
        from.on("data", chunk => { from.pause(); line.bytes += chunk.length; res.write(chunk); setTimeout(() => from.resume(), (chunk.length / rate) * 1000); });
        from.on("end", () => res.end());
      });
      up.on("error", () => { if (!res.headersSent) res.writeHead(502); res.end(); });
      res.on("close", () => up.destroy());
      req.pipe(up);
    }, delay);
  });
  server.on("upgrade", (req, socket, first) => {
    const u = new URL(to);
    const up = net.connect(Number(u.port), u.hostname, () => {
      up.write(`${req.method} ${req.url} HTTP/1.1\r\n${Object.entries(req.headers).map(([k, v]) => `${k}: ${v}`).join("\r\n")}\r\n\r\n`);
      up.write(first);
      socket.pipe(up).pipe(socket);
    });
    up.on("error", () => socket.destroy());
    socket.on("error", () => up.destroy());
  });
  return new Promise((ok, no) => { server.once("error", no); server.listen(at, "127.0.0.1", () => { console.log(`${name}: http://127.0.0.1:${at}`); ok(server); }); });
}

// Calc's JavaScript functions are newer than its mock: one function, asked for once, and the result it is given.
const js = { functions: [{ name: "DOUBLE", parameters: ["value"], code: "return value * 2;", account: null }], calls: [{ id: "call1", name: "DOUBLE", tab: 1, row: 7, col: 1, args: [21], result: null }], results: [] };
function javascript(req, res) {
  const path = req.url.split("?")[0];
  const answer = body => { res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify(body)); return true; };
  if (path === "/v1/me/functions") return answer({ functions: [] });
  if (!/\/(functions|javascript\/results)(\/|$)/.test(path)) return false;
  if (req.method === "GET") return answer({ version: 0, epoch: 1, functions: js.functions, names: ["DOUBLE"], calls: js.calls });
  let body = "";
  req.on("data", c => { body += c; }).on("end", () => { console.log("calc functions", req.method, req.url, body); js.calls = []; answer({ version: 0, epoch: 1, functions: js.functions, names: ["DOUBLE"], calls: js.calls }); });
  return true;
}

const calcPort = port + 20;
const calc = spawn(process.execPath, [path.join(src, "silicon-calc/web/mock/calc-mock.mjs")], { env: { ...process.env, MOCK_PORT: String(calcPort) }, stdio: "inherit" });
process.on("exit", () => calc.kill());
const own = async (name, usual) => {
  const file = new URL(`./standins/${name}.mjs`, import.meta.url);
  return fs.existsSync(file) ? (await import(file.href)).start({ need, src, publicPort: port + ["briefcase", "write", "calc", "present"].indexOf(name), basic }) : usual;
};
await away("briefcase", port, basic.urls.briefcase);
await away("write", port + 1, await own("write", basic.urls.write));
await away("calc", port + 2, `http://127.0.0.1:${calcPort}`);
await away("present", port + 3, await own("present", basic.urls.present));
console.log(JSON.stringify({ env: { BRIEFCASE_API_URL: `http://127.0.0.1:${port}`, WRITE_API_URL: `http://127.0.0.1:${port + 1}`, CALC_API_URL: `http://127.0.0.1:${port + 2}`, PRESENT_API_URL: `http://127.0.0.1:${port + 3}` }, tokens: { briefcase: "dev-briefcase", write: "dev-write", calc: token, present: "dev-present" } }));
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => process.exit(0));
