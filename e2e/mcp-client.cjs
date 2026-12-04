// Tiny MCP stdio client for trying the server's tools by hand:
//   node e2e/mcp-client.cjs '<json array of [tool, args]>'   ("__list" prints the schemas of the named tools, "__sleep" waits ms)
// DAYLIGHT_SERVER=/path/to/index.js runs an installed copy; SHOT=<file> is where a screenshot is saved (default /tmp/x.png);
// MAX=<n> prints up to n characters of each answer (default 1500).
const { spawn } = require('child_process');
const path = require('path');
const env = { ...process.env };
delete env.SAFARI_PROFILE; // the server refuses to start with it
const p = spawn(process.execPath, [process.env.DAYLIGHT_SERVER || path.join(__dirname, '..', 'index.js')], { stdio: ['pipe','pipe','ignore'], env });
const steps = JSON.parse(process.argv[2]); let id = 1, buf = '', pending = {};
const send = o => p.stdin.write(JSON.stringify(o) + '\n');
const call = (method, params) => new Promise(r => { const i = ++id; pending[i] = r; send({ jsonrpc: '2.0', id: i, method, params }); });
p.stdout.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); try { const m = JSON.parse(l); if (pending[m.id]) { pending[m.id](m); delete pending[m.id]; } } catch { /* not a reply line */ } } });
p.on('exit', (code) => { console.log('server exited, code ' + code); process.exit(1); });
(async () => {
  const ti=Date.now(); await call('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'cli', version: '1' } });
  send({ jsonrpc: '2.0', method: 'notifications/initialized' }); console.log('### init '+(Date.now()-ti)+'ms');
  for (const [tool, args] of steps) {
    if (tool === '__list') { const r = await call('tools/list', {}); for (const t of r.result.tools) if (args.includes(t.name)) console.log(t.name, JSON.stringify(t.inputSchema.properties)); continue; }
    if (tool === '__sleep') { await new Promise(r => setTimeout(r, args)); continue; }
    const t0=Date.now(); const r = await call('tools/call', { name: tool, arguments: args }); const dt=Date.now()-t0;
    const out = (r.result?.content || []).map(c => c.type === 'text' ? c.text : (c.type === 'image' ? (require('fs').writeFileSync(process.env.SHOT || '/tmp/x.png', Buffer.from(c.data, 'base64')), '[image saved]') : c.type)).join('\n');
    console.log('### ' + tool + ' ' + dt + 'ms\n' + (r.error ? 'ERROR ' + JSON.stringify(r.error) : out).slice(0, +process.env.MAX || 1500));
  }
  p.kill(); process.exit(0);
})();
setTimeout(() => { console.log('TIMEOUT'); process.exit(1); }, 400000);
