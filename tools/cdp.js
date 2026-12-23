const fs = require('fs');

async function main() {
  const cmd = process.argv[2];
  const arg = process.argv[3];
  const out = process.argv[4];
  const base = process.env.APP_BASE || 'http://127.0.0.1:51888';
  const targets = await (await fetch('http://127.0.0.1:9222/json')).json();
  const target = targets.find(t => t.type === 'page' && t.url.startsWith(base)) ||
    targets.find(t => t.type === 'page' && /^http:\/\/127\.0\.0\.1:/.test(t.url));
  if (!target) throw new Error('No app page target found');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let nextId = 1;
  const pending = new Map();
  const events = [];
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(JSON.stringify(msg.error)));
      else resolve(msg.result);
    } else if (msg.method) {
      events.push(msg);
    }
  };
  function send(method, params) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
  }
  await send('Runtime.enable');
  await send('Page.enable');

  if (cmd === 'eval') {
    const r = await send('Runtime.evaluate', { expression: arg, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) {
      console.error('EXCEPTION', JSON.stringify(r.exceptionDetails));
      process.exitCode = 1;
    } else {
      console.log(JSON.stringify(r.result && r.result.value, null, 2));
    }
  } else if (cmd === 'shot') {
    const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    fs.writeFileSync(arg || 'D:\\gkbs\\data\\screenshot.png', Buffer.from(r.data, 'base64'));
    console.log('wrote', arg || 'D:\\gkbs\\data\\screenshot.png');
  } else if (cmd === 'mobile') {
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await send('Page.reload');
    await new Promise(r => setTimeout(r, 1400));
    console.log('mobile metrics set');
  } else if (cmd === 'desktop') {
    await send('Emulation.clearDeviceMetricsOverride');
    await send('Page.reload');
    await new Promise(r => setTimeout(r, 1400));
    console.log('desktop metrics restored');
  } else if (cmd === 'mobile-shot') {
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    const url = base + '/' + (arg || '#/dashboard');
    await send('Page.navigate', { url });
    await new Promise(r => setTimeout(r, 1800));
    const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    fs.writeFileSync(out || 'D:\\gkbs\\data\\mobile.png', Buffer.from(r.data, 'base64'));
    const m = await send('Runtime.evaluate', { expression: 'JSON.stringify({w:innerWidth,h:innerHeight,hash:location.hash})', returnByValue: true });
    console.log('wrote', out || 'D:\\gkbs\\data\\mobile.png', m.result && m.result.value);
  } else if (cmd === 'errors') {
    const r = await send('Runtime.evaluate', { expression: 'document.getElementById("app").innerText', returnByValue: true, awaitPromise: true });
    console.log((r.result && r.result.value || '').slice(0, 4000));
  } else if (cmd === 'events') {
    await new Promise(r => setTimeout(r, Number(arg) || 1000));
    console.log(JSON.stringify(events.slice(-30), null, 2));
  } else {
    console.error('usage: node cdp.js eval|shot|errors|events ...');
  }
  ws.close();
}

main().catch(err => { console.error(err); process.exit(1); });
