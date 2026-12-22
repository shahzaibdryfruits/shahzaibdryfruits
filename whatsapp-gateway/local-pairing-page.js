import { writeFile } from "node:fs/promises";
import { join } from "node:path";

// Private local file only: no web server, account token or remote endpoint.
// Refresh the image without showing a cached QR from an earlier pairing event.
export async function writePairingPage(directory, projectId = "this shop") {
  const label = String(projectId).replace(/[^a-zA-Z0-9 -]/g, "");
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Link WhatsApp receipts</title>
<style>body{font:16px system-ui,sans-serif;background:#f5f7f6;color:#17352b;margin:0;padding:24px}main{max-width:440px;margin:24px auto;background:white;border:1px solid #dce7e1;border-radius:20px;padding:24px}h1{font-size:24px;margin-top:0}img{display:block;width:100%;max-width:360px;aspect-ratio:1;margin:16px auto}p{line-height:1.5}.hint{font-size:13px;color:#53665d}</style></head>
<body><main><h1>Link WhatsApp receipts</h1><p>Use the WhatsApp account belonging to <strong>${label}</strong>.</p><p>Open <strong>Settings → Linked devices → Link a device</strong> and scan the code.</p>
<img id="qr" alt="Waiting for a fresh pairing code"><p id="status" role="status">Loading the current code…</p>
<p class="hint">Keep this page open. The code refreshes automatically. Pairing alone sends no receipts. Check the terminal for confirmation after scanning.</p></main>
<script>
const qr=document.getElementById('qr');const status=document.getElementById('status');
qr.onload=()=>{status.textContent='Current code loaded. Scan it with your phone.'};
qr.onerror=()=>{status.textContent='No active code. Check the pairing terminal for the result, or run npm run whatsapp:pair again.'};
function refresh(){qr.src='./pairing-qr.png?v='+Date.now()};refresh();setInterval(refresh,3000);
</script></body></html>`;
  const path = join(directory, "pairing.html");
  await writeFile(path, html, { mode: 0o600 });
  return path;
}
