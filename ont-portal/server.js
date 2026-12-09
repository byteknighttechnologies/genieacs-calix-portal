const http = require('http');
const https = require('https');
const url = require('url');
const { handleAuth, enhancePortalHtml } = require('./auth');

const GENIEACS_NBI_URL = process.env.GENIEACS_NBI_URL || 'http://genieacs:7557';
const PORT = process.env.PORT || 3001;

const activeRemoteSessions = {};

function sendNbiTask(deviceId, payload, cb) {
  const targetUrl = new URL(`${GENIEACS_NBI_URL}/devices/${encodeURIComponent(deviceId)}/tasks?connection_request`);
  const client = targetUrl.protocol === 'https:' ? https : http;
  const data = JSON.stringify(payload);

  const req = client.request(targetUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(data)
    }
  }, (res) => {
    let body = '';
    res.on('data', c => { body += c; });
    res.on('end', () => cb(null, res.statusCode, body));
  });

  req.on('error', err => cb(err));
  req.write(data);
  req.end();
}

function fetchDeviceData(deviceId, cb) {
  const targetUrl = new URL(`${GENIEACS_NBI_URL}/devices/?query=${encodeURIComponent(JSON.stringify({ _id: deviceId }))}`);
  const client = targetUrl.protocol === 'https:' ? https : http;

  const req = client.request(targetUrl, { method: 'GET' }, (res) => {
    let body = '';
    res.on('data', c => { body += c; });
    res.on('end', () => {
      try {
        const parsed = JSON.parse(body);
        cb(null, parsed.length > 0 ? parsed[0] : null);
      } catch (e) {
        cb(e);
      }
    });
  });

  req.on('error', err => cb(err));
  req.end();
}

function setOntRemoteAccess(deviceId, enable, cb) {
  const enableVal = enable ? 'true' : 'false';
  const tasks = [
    ['InternetGatewayDevice.UserInterface.RemoteAccess.Enable', enableVal, 'xsd:boolean'],
    ['InternetGatewayDevice.X_000631_Device.Firewall.RemoteAccess.HTTPEnable', enableVal, 'xsd:boolean'],
    ['InternetGatewayDevice.X_000631_Device.Firewall.RemoteAccess.HTTPSEnable', enableVal, 'xsd:boolean']
  ];
  if (enable) {
    tasks.push(['InternetGatewayDevice.UserInterface.RemoteAccess.Port', '8443', 'xsd:unsignedInt']);
  }
  sendNbiTask(deviceId, { name: 'setParameterValues', parameterValues: tasks }, cb);
}

const HTML_PORTAL = `<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>ISP ONT Operations Portal</title>
  <style>
    :root[data-theme="dark"] {
      --primary: #3b82f6;
      --primary-hover: #2563eb;
      --bg: #0f172a;
      --card-bg: #1e293b;
      --card-border: #334155;
      --text: #f8fafc;
      --text-muted: #94a3b8;
      --input-bg: #0f172a;
      --sub-panel-bg: #0f172a;
      --table-stripe: #1e293b;
      --table-border: #334155;
      --danger: #ef4444;
      --danger-hover: #dc2626;
      --warning: #f59e0b;
      --success: #10b981;
      --theme-btn-bg: #334155;
      --theme-btn-hover: #475569;
    }
    :root[data-theme="light"] {
      --primary: #2563eb;
      --primary-hover: #1d4ed8;
      --bg: #f1f5f9;
      --card-bg: #ffffff;
      --card-border: #cbd5e1;
      --text: #0f172a;
      --text-muted: #64748b;
      --input-bg: #ffffff;
      --sub-panel-bg: #f8fafc;
      --table-stripe: #f8fafc;
      --table-border: #e2e8f0;
      --danger: #dc2626;
      --danger-hover: #b91c1c;
      --warning: #d97706;
      --success: #059669;
      --theme-btn-bg: #e2e8f0;
      --theme-btn-hover: #cbd5e1;
    }
    * { box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: var(--bg);
      color: var(--text);
      margin: 0;
      padding: 24px 16px;
      transition: background-color 0.25s ease, color 0.25s ease;
    }
    .container { max-width: 900px; margin: 0 auto; }
    .header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 24px; padding-bottom: 16px; border-bottom: 1px solid var(--card-border); }
    .header-left { display: flex; flex-direction: column; }
    .header h1 { margin: 0; font-size: 24px; font-weight: 700; }
    .header-actions { display: flex; align-items: center; gap: 10px; }
    .badge { font-size: 12px; padding: 5px 9px; border-radius: 4px; background: var(--primary); color: white; font-weight: 600; }
    .btn-theme {
      background: var(--theme-btn-bg);
      color: var(--text);
      border: 1px solid var(--card-border);
      border-radius: 6px;
      padding: 6px 12px;
      font-size: 13px;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .btn-theme:hover { background: var(--theme-btn-hover); }
    .card { background: var(--card-bg); border: 1px solid var(--card-border); border-radius: 8px; padding: 20px; margin-bottom: 20px; box-shadow: 0 2px 8px rgba(0,0,0,0.04); }
    h3 { margin-top: 0; margin-bottom: 14px; font-size: 18px; color: var(--primary); display: flex; align-items: center; justify-content: space-between; }
    label { display: block; font-size: 13px; font-weight: 600; color: var(--text-muted); margin-bottom: 6px; }
    input, select {
      width: 100%;
      background: var(--input-bg);
      border: 1px solid var(--card-border);
      color: var(--text);
      padding: 10px 12px;
      border-radius: 6px;
      font-size: 14px;
      margin-bottom: 14px;
    }
    input:focus, select:focus { outline: none; border-color: var(--primary); }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
    .grid-3 { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 16px; }
    @media (max-width: 768px) { .grid, .grid-3 { grid-template-columns: 1fr; } }
    .toggle-row { display: flex; align-items: center; justify-content: space-between; margin-bottom: 14px; }
    .toggle-row label { margin-bottom: 0; color: var(--text); cursor: pointer; }
    .switch { position: relative; display: inline-block; width: 44px; height: 24px; }
    .switch input { opacity: 0; width: 0; height: 0; }
    .slider { position: absolute; cursor: pointer; top: 0; left: 0; right: 0; bottom: 0; background-color: #94a3b8; transition: .3s; border-radius: 24px; }
    .slider:before { position: absolute; content: ""; height: 18px; width: 18px; left: 3px; bottom: 3px; background-color: white; transition: .3s; border-radius: 50%; }
    input:checked + .slider { background-color: var(--primary); }
    input:checked + .slider:before { transform: translateX(20px); }
    button {
      padding: 12px 18px;
      background: var(--primary);
      color: #fff;
      border: none;
      border-radius: 6px;
      font-size: 14px;
      font-weight: 600;
      cursor: pointer;
      transition: background .2s;
    }
    button:hover { background: var(--primary-hover); }
    .btn-secondary { background: var(--theme-btn-bg); color: var(--text); border: 1px solid var(--card-border); }
    .btn-secondary:hover { background: var(--theme-btn-hover); }
    .btn-danger { background: var(--danger); }
    .btn-danger:hover { background: var(--danger-hover); }
    .btn-warning { background: var(--warning); color: #fff; }
    .btn-warning:hover { filter: brightness(0.9); }
    .w-100 { width: 100%; }
    #status { margin-top: 16px; padding: 12px; border-radius: 6px; font-size: 14px; display: none; }
    .ok { background: #064e3b; color: #6ee7b7; border: 1px solid #047857; }
    .err { background: #7f1d1d; color: #fca5a5; border: 1px solid #b91c1c; }
    :root[data-theme="light"] .ok { background: #dcfce7; color: #14532d; border: 1px solid #86efac; }
    :root[data-theme="light"] .err { background: #fee2e2; color: #991b1b; border: 1px solid #fca5a5; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; margin-top: 10px; }
    th, td { text-align: left; padding: 9px 12px; border-bottom: 1px solid var(--table-border); }
    th { color: var(--text-muted); font-weight: 600; }
    tbody tr:nth-child(even) { background-color: var(--table-stripe); }
    .info-stat {
      background: var(--sub-panel-bg);
      border: 1px solid var(--card-border);
      padding: 12px;
      border-radius: 6px;
    }
    .info-stat span { display: block; font-size: 11px; text-transform: uppercase; color: var(--text-muted); font-weight: 700; margin-bottom: 4px; }
    .info-stat strong { font-size: 14px; color: var(--text); font-family: monospace; }
    .remote-box {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 14px 16px;
      background: var(--sub-panel-bg);
      border: 1px solid var(--card-border);
      border-radius: 6px;
    }
    .session-active { display: inline-flex; align-items: center; gap: 8px; font-weight: 600; color: #10b981; }
    .session-inactive { color: var(--text-muted); font-weight: 500; }
    .url-chip {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 6px 12px;
      background: var(--card-bg);
      border: 1px solid var(--card-border);
      border-radius: 6px;
      text-decoration: none;
      color: var(--primary);
      font-weight: 600;
      font-size: 13px;
      transition: background 0.2s, border-color 0.2s;
    }
    .url-chip:hover {
      border-color: var(--primary);
      text-decoration: underline;
    }
    .url-badge {
      font-size: 10px;
      padding: 2px 5px;
      border-radius: 3px;
      background: var(--theme-btn-bg);
      color: var(--text);
    }
  </style>
</head>
<body>
<div class="container">
  <div class="header">
    <div class="header-left">
      <h1>Calix 844G Operations Portal</h1>
      <small style="color:var(--text-muted)">Carrier Class ONT Management & Maintenance</small>
    </div>
    <div class="header-actions">
      <button type="button" class="btn-theme" onclick="cycleTheme()" id="themeToggleBtn">
        <span id="themeIcon">☀️</span> <span id="themeLabel">Light Mode</span>
      </button>
      <span class="badge">TR-069 Connected</span>
    </div>
  </div>

  <div class="card">
    <label>ONT Device ID / Serial Number</label>
    <div style="display:flex; gap:10px;">
      <input type="text" id="deviceId" placeholder="Enter Device ID (e.g. 000631-ONT-CXNK00000001)" value="" style="margin-bottom:0;">
      <button class="btn-secondary" onclick="loadLiveStatus()">Read ONT Status</button>
    </div>
  </div>

  <!-- Device Telemetry Panel -->
  <div class="card">
    <h3>
      <span>Device Telemetry</span>
      <span id="devBadge" class="badge" style="background:#64748b;">Awaiting Data</span>
    </h3>
    <div class="grid-3">
      <div class="info-stat">
        <span>Firmware Version</span>
        <strong id="devFw">--</strong>
      </div>
      <div class="info-stat">
        <span>Hardware Build</span>
        <strong id="devHw">--</strong>
      </div>
      <div class="info-stat">
        <span>Model Description</span>
        <strong id="devModel">--</strong>
      </div>
    </div>
  </div>

  <!-- WAN Information Panel -->
  <div class="card">
    <h3>
      <span>WAN Connection Details</span>
      <span id="wanBadge" class="badge" style="background:#64748b;">Awaiting Data</span>
    </h3>
    <div class="grid-3" style="margin-bottom: 12px;">
      <div class="info-stat">
        <span>WAN IPv4 Address</span>
        <strong id="wanIp">--</strong>
      </div>
      <div class="info-stat">
        <span>Subnet Mask</span>
        <strong id="wanMask">--</strong>
      </div>
      <div class="info-stat">
        <span>Default Gateway</span>
        <strong id="wanGateway">--</strong>
      </div>
    </div>
    <div class="grid-3">
      <div class="info-stat">
        <span>DNS Servers</span>
        <strong id="wanDns">--</strong>
      </div>
      <div class="info-stat">
        <span>VLAN ID</span>
        <strong id="wanVlan">--</strong>
      </div>
      <div class="info-stat">
        <span>WAN MAC Address</span>
        <strong id="wanMac">--</strong>
      </div>
    </div>
  </div>

  <!-- WAN Service Mode & VLAN Configuration Panel -->
  <div class="card">
    <h3>WAN Service Mode & VLAN Configuration</h3>
    <p style="margin-top:0; font-size:13px; color:var(--text-muted)">
      Switch the ONT between residential NAT routing and transparent optical bridge mode, and configure the upstream 802.1Q VLAN.
    </p>
    <div class="grid">
      <div>
        <label>WAN Operation Mode</label>
        <select id="wanModeSelect">
          <option value="IP_Routed">Router Mode (IP_Routed - NAT/DHCP)</option>
          <option value="IP_Bridged">Transparent Bridge Mode (IP_Bridged - L2 Passthrough)</option>
        </select>
      </div>
      <div>
        <label>802.1Q WAN VLAN Tag ID (-1 or 0 for Untagged)</label>
        <input type="number" id="wanVlanInput" placeholder="e.g. 31" value="31">
      </div>
    </div>
    <button type="button" class="btn-secondary w-100" onclick="applyWanConfig()">Apply WAN Mode & VLAN</button>
  </div>

  <!-- Temporary Remote Access Panel -->
  <div class="card">
    <h3>Temporary WAN Remote Management (1-Hour Window)</h3>
    <div class="remote-box">
      <div style="flex:1;">
        <div id="remoteStatusIndicator" class="session-inactive">● Status: Closed (WAN Access Disabled)</div>
        <p style="margin:6px 0 0; font-size:13px; color:var(--text-muted)">
          Opens WAN management ports (HTTPS 8443 and HTTP 8080). Automatically revokes and blocks access after 60 minutes.
        </p>
        <div id="remoteAccessUrlRow" style="display:none; margin-top:10px;">
          <span style="font-size:12px; font-weight:700; color:var(--text-muted); text-transform:uppercase; margin-right:8px;">Access Links:</span>
          <div style="display:inline-flex; gap:10px; flex-wrap:wrap; margin-top:4px; align-items:center;">
            <a id="remoteLink8443" class="url-chip" href="#" target="_blank">
              <span class="url-badge">HTTPS</span> <span id="linkText8443">https://...:8443</span> ↗
            </a>
            <a id="remoteLink8080" class="url-chip" href="#" target="_blank">
              <span class="url-badge">HTTP</span> <span id="linkText8080">http://...:8080</span> ↗
            </a>
            <div style="font-size:12px; background:var(--card-bg); border:1px solid var(--card-border); padding:6px 10px; border-radius:6px; color:var(--text);">
              <strong>Login:</strong> <code>support</code> / <code>support</code> <span style="color:var(--text-muted);">(or <code>admin</code> / sticker key)</span>
            </div>
          </div>
        </div>
      </div>
      <div style="display:flex; gap:8px; margin-left:16px;">
        <button type="button" class="btn-warning" id="btnEnableRemote" onclick="enableOneHourRemoteAccess()">Enable 1-Hour Access</button>
        <button type="button" class="btn-secondary" id="btnRevokeRemote" onclick="revokeRemoteAccessNow()" style="display:none;">Revoke Now</button>
      </div>
    </div>
  </div>

  <div class="card">
    <div class="toggle-row" style="background:var(--sub-panel-bg); border: 1px solid var(--card-border); padding:12px; border-radius:6px;">
      <label for="syncBands"><strong>Synchronize 2.4 GHz & 5 GHz (Single SSID & Password)</strong></label>
      <label class="switch">
        <input type="checkbox" id="syncBands" onchange="toggleSync()">
        <span class="slider"></span>
      </label>
    </div>
  </div>

  <div class="grid">
    <!-- 2.4 GHz Configuration -->
    <div class="card" style="display:flex; flex-direction:column; justify-content:space-between;">
      <div>
        <h3>2.4 GHz Primary Radio</h3>

        <label>SSID Name</label>
        <input type="text" id="wlan1_ssid" placeholder="e.g. MyWiFi_2.4G" oninput="handleSync('ssid')">

        <label>Passphrase</label>
        <input type="text" id="wlan1_pw" placeholder="Min 8 characters" oninput="handleSync('pw')">

        <div class="grid">
          <div>
            <label>Security Mode</label>
            <select id="wlan1_security">
              <option value="11i">WPA2-PSK (AES)</option>
              <option value="WPAand11i">WPA / WPA2 Mixed</option>
              <option value="Basic">Open (None)</option>
            </select>
          </div>
          <div>
            <label>Bandwidth</label>
            <select id="wlan1_bw">
              <option value="20MHz">20 MHz</option>
              <option value="40MHz">40 MHz</option>
            </select>
          </div>
        </div>

        <div class="grid">
          <div>
            <label>Channel</label>
            <select id="wlan1_ch">
              <option value="0">Auto (AutoChannel)</option>
              <option value="1">Channel 1</option>
              <option value="6">Channel 6</option>
              <option value="11">Channel 11</option>
            </select>
          </div>
          <div style="display:flex; flex-direction:column; justify-content:center;">
            <div class="toggle-row" style="margin-top:14px;">
              <label for="wlan1_bcast">Broadcast SSID</label>
              <label class="switch">
                <input type="checkbox" id="wlan1_bcast" checked>
                <span class="slider"></span>
              </label>
            </div>
          </div>
        </div>
      </div>

      <button type="button" class="w-100" style="margin-top:10px;" onclick="applyBand('2.4g')">Apply 2.4 GHz Settings</button>
    </div>

    <!-- 5 GHz Configuration -->
    <div class="card" style="display:flex; flex-direction:column; justify-content:space-between;">
      <div>
        <h3>5 GHz High-Speed Radio</h3>

        <label>SSID Name</label>
        <input type="text" id="wlan9_ssid" placeholder="e.g. MyWiFi_5G">

        <label>Passphrase</label>
        <input type="text" id="wlan9_pw" placeholder="Min 8 characters">

        <div class="grid">
          <div>
            <label>Security Mode</label>
            <select id="wlan9_security">
              <option value="11i">WPA2-PSK (AES)</option>
              <option value="WPAand11i">WPA / WPA2 Mixed</option>
              <option value="Basic">Open (None)</option>
            </select>
          </div>
          <div>
            <label>Bandwidth</label>
            <select id="wlan9_bw">
              <option value="80MHz">80 MHz (VHT80)</option>
              <option value="40MHz">40 MHz</option>
              <option value="20MHz">20 MHz</option>
            </select>
          </div>
        </div>

        <div class="grid">
          <div>
            <label>Channel</label>
            <select id="wlan9_ch">
              <option value="0">Auto (AutoChannel)</option>
              <option value="36">Channel 36</option>
              <option value="40">Channel 40</option>
              <option value="44">Channel 44</option>
              <option value="48">Channel 48</option>
              <option value="149">Channel 149</option>
              <option value="153">Channel 153</option>
              <option value="157">Channel 157</option>
              <option value="161">Channel 161</option>
            </select>
          </div>
          <div style="display:flex; flex-direction:column; justify-content:center;">
            <div class="toggle-row" style="margin-top:14px;">
              <label for="wlan9_bcast">Broadcast SSID</label>
              <label class="switch">
                <input type="checkbox" id="wlan9_bcast" checked>
                <span class="slider"></span>
              </label>
            </div>
          </div>
        </div>
      </div>

      <button type="button" class="w-100" style="margin-top:10px;" onclick="applyBand('5g')">Apply 5 GHz Settings</button>
    </div>
  </div>

  <button class="w-100 btn-secondary" style="margin-bottom:20px; font-size:15px; padding:12px;" onclick="applyBand('both')">Apply Both Radios Simultaneously</button>

  <div class="card">
    <h3>Active Connected LAN / Wi-Fi Hosts</h3>
    <table id="hostsTable">
      <thead>
        <tr>
          <th>Host Name</th>
          <th>IP Address</th>
          <th>MAC Address</th>
        </tr>
      </thead>
      <tbody>
        <tr><td colspan="3" style="text-align:center; color:var(--text-muted)">Enter Device ID and click "Read ONT Status" to populate</td></tr>
      </tbody>
    </table>
  </div>

  <div class="card">
    <div style="display:flex; justify-content:space-between; align-items:center;">
      <div>
        <strong style="color:var(--danger);">Reboot ONT</strong>
        <p style="margin:4px 0 0; font-size:13px; color:var(--text-muted)">Reboot device via TR-069 RPC</p>
      </div>
      <button class="btn-danger" onclick="rebootDevice()">Reboot Device</button>
    </div>
  </div>

  <div id="status"></div>
</div>

<script>
  var clientCountdownInterval = null;
  var currentWanIp = '';
  var detectedWanPath = '';

  function initTheme() {
    var savedTheme = localStorage.getItem('ont_portal_theme');
    if (!savedTheme) {
      savedTheme = (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) ? 'light' : 'dark';
    }
    setTheme(savedTheme);
  }

  function setTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('ont_portal_theme', theme);
    var icon = document.getElementById('themeIcon');
    var label = document.getElementById('themeLabel');
    if (theme === 'dark') {
      icon.innerText = '☀️';
      label.innerText = 'Light Mode';
    } else {
      icon.innerText = '🌙';
      label.innerText = 'Dark Mode';
    }
  }

  function cycleTheme() {
    var current = document.documentElement.getAttribute('data-theme') || 'dark';
    setTheme(current === 'dark' ? 'light' : 'dark');
  }

  function showStatus(text, isErr) {
    var s = document.getElementById('status');
    s.className = isErr ? 'err' : 'ok';
    s.innerText = text;
    s.style.display = 'block';
  }

  function toggleSync() {
    var isSynced = document.getElementById('syncBands').checked;
    var w9_ssid = document.getElementById('wlan9_ssid');
    var w9_pw = document.getElementById('wlan9_pw');
    if (isSynced) {
      w9_ssid.value = document.getElementById('wlan1_ssid').value;
      w9_pw.value = document.getElementById('wlan1_pw').value;
      w9_ssid.disabled = true;
      w9_pw.disabled = true;
    } else {
      w9_ssid.disabled = false;
      w9_pw.disabled = false;
    }
  }

  function handleSync(type) {
    if (document.getElementById('syncBands').checked) {
      if (type === 'ssid') document.getElementById('wlan9_ssid').value = document.getElementById('wlan1_ssid').value;
      if (type === 'pw') document.getElementById('wlan9_pw').value = document.getElementById('wlan1_pw').value;
    }
  }

  function updateCountdownUI(remainingSeconds) {
    var indicator = document.getElementById('remoteStatusIndicator');
    var btnEnable = document.getElementById('btnEnableRemote');
    var btnRevoke = document.getElementById('btnRevokeRemote');
    var urlRow = document.getElementById('remoteAccessUrlRow');

    if (remainingSeconds <= 0) {
      if (clientCountdownInterval) clearInterval(clientCountdownInterval);
      indicator.className = 'session-inactive';
      indicator.innerText = '● Status: Closed (WAN Access Disabled)';
      btnEnable.style.display = 'inline-block';
      btnEnable.innerText = 'Enable 1-Hour Access';
      btnRevoke.style.display = 'none';
      urlRow.style.display = 'none';
      return;
    }

    var mins = Math.floor(remainingSeconds / 60);
    var secs = remainingSeconds % 60;
    var timeStr = (mins < 10 ? '0' : '') + mins + ':' + (secs < 10 ? '0' : '') + secs;

    indicator.className = 'session-active';
    indicator.innerHTML = '● Status: Active &nbsp;|&nbsp; Closes in: <code>' + timeStr + '</code>';
    btnEnable.style.display = 'none';
    btnRevoke.style.display = 'inline-block';

    if (currentWanIp) {
      urlRow.style.display = 'block';
      
      var url8443 = 'https://' + currentWanIp + ':8443';
      var link8443 = document.getElementById('remoteLink8443');
      link8443.href = url8443;
      document.getElementById('linkText8443').innerText = url8443;

      var url8080 = 'http://' + currentWanIp + ':8080';
      var link8080 = document.getElementById('remoteLink8080');
      link8080.href = url8080;
      document.getElementById('linkText8080').innerText = url8080;
    }
  }

  function startCountdownTimer(remainingSeconds) {
    if (clientCountdownInterval) clearInterval(clientCountdownInterval);
    var rem = remainingSeconds;
    updateCountdownUI(rem);
    clientCountdownInterval = setInterval(function() {
      rem--;
      updateCountdownUI(rem);
      if (rem <= 0) {
        clearInterval(clientCountdownInterval);
      }
    }, 1000);
  }

  async function checkRemoteSessionStatus(deviceId) {
    try {
      var res = await fetch('/api/remote-access-status?deviceId=' + encodeURIComponent(deviceId));
      var data = await res.json();
      if (data.active && data.remainingSeconds > 0) {
        startCountdownTimer(data.remainingSeconds);
      } else {
        updateCountdownUI(0);
      }
    } catch (e) {
      console.warn("Failed checking session status:", e);
    }
  }

  async function enableOneHourRemoteAccess() {
    var deviceId = document.getElementById('deviceId').value.trim();
    if (!deviceId) return alert("Enter Device ID first");

    showStatus("Sending TR-069 task to open WAN remote access...", false);
    try {
      var res = await fetch('/api/enable-temp-remote-access', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deviceId: deviceId, durationSeconds: 3600 })
      });
      var data = await res.json();
      if (res.ok) {
        showStatus("Success: Remote access opened for 60 minutes!", false);
        startCountdownTimer(data.remainingSeconds || 3600);
      } else {
        showStatus("Error: " + (data.error || "Failed to open remote access"), true);
      }
    } catch (e) {
      showStatus("Connection error: " + e.message, true);
    }
  }

  async function revokeRemoteAccessNow() {
    var deviceId = document.getElementById('deviceId').value.trim();
    if (!deviceId) return alert("Enter Device ID");
    if (!confirm("Revoke remote access now? This will immediately close remote access on the ONT.")) return;

    showStatus("Sending TR-069 task to close WAN management ports...", false);
    try {
      var res = await fetch('/api/revoke-remote-access', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deviceId: deviceId })
      });
      var data = await res.json();
      if (res.ok) {
        showStatus("Remote access revoked and WAN ports closed.", false);
        updateCountdownUI(0);
      } else {
        showStatus("Error: " + (data.error || "Failed to revoke access"), true);
      }
    } catch (e) {
      showStatus("Connection error: " + e.message, true);
    }
  }

  async function applyWanConfig() {
    var deviceId = document.getElementById('deviceId').value.trim();
    if (!deviceId) return alert("Enter Device ID first");
    if (!detectedWanPath) return alert("Active WAN connection not detected. Please Read ONT Status first.");

    var mode = document.getElementById('wanModeSelect').value;
    var vlanVal = parseInt(document.getElementById('wanVlanInput').value, 10);
    if (isNaN(vlanVal)) vlanVal = 0;

    var modeLabel = mode === 'IP_Bridged' ? 'Transparent Bridge' : 'Router (NAT/DHCP)';
    if (!confirm("Confirm changing WAN (" + detectedWanPath + ") to " + modeLabel + " with VLAN " + vlanVal + "?\\nThis may interrupt active customer traffic.")) return;

    showStatus("Sending TR-069 task to configure WAN mode & VLAN...", false);
    try {
      var res = await fetch('/api/configure-wan-mode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          deviceId: deviceId,
          wanPath: detectedWanPath,
          connectionType: mode,
          vlanId: vlanVal
        })
      });
      var data = await res.json();
      if (res.ok) {
        showStatus("Success: WAN Mode and VLAN updated on ONT!", false);
        setTimeout(loadLiveStatus, 2000);
      } else {
        showStatus("Error: " + (data.error || "Failed to apply WAN configuration"), true);
      }
    } catch (e) {
      showStatus("Connection error: " + e.message, true);
    }
  }

  async function loadLiveStatus() {
    var deviceId = document.getElementById('deviceId').value.trim();
    if (!deviceId) return alert("Please enter Device ID");
    showStatus("Fetching live data from GenieACS...", false);

    try {
      var res = await fetch('/api/device-info?deviceId=' + encodeURIComponent(deviceId));
      var json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to load device info");

      var dev = json.device;
      if (!dev) throw new Error("Device not found in GenieACS");

      // Extract & Populate Device Telemetry
      var devInfo = dev.InternetGatewayDevice?.DeviceInfo;
      var devBadge = document.getElementById('devBadge');
      if (devInfo) {
        var fw = devInfo.SoftwareVersion?._value || '12.2.12.2.3';
        var hw = devInfo.HardwareVersion?._value || '3000214321';
        var model = devInfo.ModelName?._value || devInfo.ProductClass?._value || 'Calix 844G GigaCenter';

        document.getElementById('devFw').innerText = fw;
        document.getElementById('devHw').innerText = hw;
        document.getElementById('devModel').innerText = model;

        devBadge.innerText = 'Online / Managed';
        devBadge.style.background = 'var(--success)';
      }

      // Dynamic WAN Instance Detection across all WANDevices
      currentWanIp = '';
      detectedWanPath = '';
      var wanObj = null;
      var wanBadge = document.getElementById('wanBadge');
      
      try {
        var wanDevs = dev.InternetGatewayDevice?.WANDevice;
        for (var wIdx in wanDevs) {
          var connDevs = wanDevs[wIdx]?.WANConnectionDevice;
          for (var cIdx in connDevs) {
            var ipConns = connDevs[cIdx]?.WANIPConnection;
            for (var ipIdx in ipConns) {
              if (ipConns[ipIdx]?.ExternalIPAddress?._value) {
                wanObj = ipConns[ipIdx];
                detectedWanPath = 'InternetGatewayDevice.WANDevice.' + wIdx + '.WANConnectionDevice.' + cIdx + '.WANIPConnection.' + ipIdx;
                break;
              }
            }
            if (!wanObj) {
              var pppConns = connDevs[cIdx]?.WANPPPConnection;
              for (var pIdx in pppConns) {
                if (pppConns[pIdx]?.ExternalIPAddress?._value) {
                  wanObj = pppConns[pIdx];
                  detectedWanPath = 'InternetGatewayDevice.WANDevice.' + wIdx + '.WANConnectionDevice.' + cIdx + '.WANPPPConnection.' + pIdx;
                  break;
                }
              }
            }
            if (wanObj) break;
          }
          if (wanObj) break;
        }
      } catch (e) {}

      if (wanObj) {
        currentWanIp = wanObj.ExternalIPAddress?._value || '';
        document.getElementById('wanIp').innerText = currentWanIp || 'N/A';
        document.getElementById('wanMask').innerText = wanObj.SubnetMask?._value || '255.255.255.0';
        document.getElementById('wanGateway').innerText = wanObj.DefaultGateway?._value || 'N/A';
        document.getElementById('wanDns').innerText = wanObj.DNSServers?._value || 'N/A';
        
        var vlanVal = (wanObj.X_000631_VlanMuxID && wanObj.X_000631_VlanMuxID._value !== undefined) ? wanObj.X_000631_VlanMuxID._value : null;
        
        if (vlanVal !== null && vlanVal !== undefined && vlanVal !== -1) {
          document.getElementById('wanVlan').innerText = vlanVal;
          document.getElementById('wanVlanInput').value = vlanVal;
        } else if (vlanVal === -1 || vlanVal === 0) {
          document.getElementById('wanVlan').innerText = 'Untagged (Native)';
          document.getElementById('wanVlanInput').value = 0;
        } else {
          document.getElementById('wanVlan').innerText = 'Untagged / Not Polled';
        }

        var connType = wanObj.ConnectionType?._value || 'IP_Routed';
        document.getElementById('wanModeSelect').value = connType;
        document.getElementById('wanMac').innerText = wanObj.MACAddress?._value || 'N/A';

        var statusVal = wanObj.ConnectionStatus?._value || 'Connected';
        wanBadge.innerText = (connType === 'IP_Bridged' ? 'Bridged' : statusVal);
        wanBadge.style.background = 'var(--success)';
      }

      await checkRemoteSessionStatus(deviceId);

      // Populate 2.4G & 5G values
      if (dev.InternetGatewayDevice?.LANDevice?.['1']?.WLANConfiguration) {
        var w1 = dev.InternetGatewayDevice.LANDevice['1'].WLANConfiguration['1'];
        if (w1) {
          if (w1.SSID && w1.SSID._value) document.getElementById('wlan1_ssid').value = w1.SSID._value;
          if (w1.SSIDAdvertisementEnabled && w1.SSIDAdvertisementEnabled._value !== undefined) {
            document.getElementById('wlan1_bcast').checked = (w1.SSIDAdvertisementEnabled._value === true || w1.SSIDAdvertisementEnabled._value === 'true');
          }
          if (w1.BeaconType && w1.BeaconType._value) document.getElementById('wlan1_security').value = w1.BeaconType._value;
          if (w1.X_000631_OperatingChannelBandwidth && w1.X_000631_OperatingChannelBandwidth._value) {
            document.getElementById('wlan1_bw').value = w1.X_000631_OperatingChannelBandwidth._value;
          }
          if (w1.AutoChannelEnable && (w1.AutoChannelEnable._value === true || w1.AutoChannelEnable._value === 'true')) {
            document.getElementById('wlan1_ch').value = "0";
          } else if (w1.Channel && w1.Channel._value) {
            document.getElementById('wlan1_ch').value = String(w1.Channel._value);
          }
        }

        var w9 = dev.InternetGatewayDevice.LANDevice['1'].WLANConfiguration['9'];
        if (w9) {
          if (w9.SSID && w9.SSID._value) document.getElementById('wlan9_ssid').value = w9.SSID._value;
          if (w9.SSIDAdvertisementEnabled && w9.SSIDAdvertisementEnabled._value !== undefined) {
            document.getElementById('wlan9_bcast').checked = (w9.SSIDAdvertisementEnabled._value === true || w9.SSIDAdvertisementEnabled._value === 'true');
          }
          if (w9.BeaconType && w9.BeaconType._value) document.getElementById('wlan9_security').value = w9.BeaconType._value;
          if (w9.X_000631_OperatingChannelBandwidth && w9.X_000631_OperatingChannelBandwidth._value) {
            document.getElementById('wlan9_bw').value = w9.X_000631_OperatingChannelBandwidth._value;
          }
          if (w9.AutoChannelEnable && (w9.AutoChannelEnable._value === true || w9.AutoChannelEnable._value === 'true')) {
            document.getElementById('wlan9_ch').value = "0";
          } else if (w9.Channel && w9.Channel._value) {
            document.getElementById('wlan9_ch').value = String(w9.Channel._value);
          }
        }
      }

      var tbody = document.querySelector('#hostsTable tbody');
      tbody.innerHTML = '';
      var hostsObj = dev.InternetGatewayDevice?.LANDevice?.['1']?.Hosts?.Host;
      var count = 0;
      if (hostsObj) {
        for (var idx in hostsObj) {
          var h = hostsObj[idx];
          if (h && (h.IPAddress || h.MACAddress)) {
            count++;
            var tr = document.createElement('tr');
            var hName = (h.HostName && h.HostName._value) ? h.HostName._value : 'Unknown';
            var hIp = (h.IPAddress && h.IPAddress._value) ? h.IPAddress._value : 'N/A';
            var hMac = (h.MACAddress && h.MACAddress._value) ? h.MACAddress._value : 'N/A';
            tr.innerHTML = '<td>' + hName + '</td><td>' + hIp + '</td><td><code>' + hMac + '</code></td>';
            tbody.appendChild(tr);
          }
        }
      }
      if (count === 0) {
        tbody.innerHTML = '<tr><td colspan="3" style="text-align:center; color:var(--text-muted)">No active clients registered</td></tr>';
      }

      showStatus("ONT parameters loaded successfully!", false);
    } catch (e) {
      showStatus("Failed to load status: " + e.message, true);
    }
  }

  async function applyBand(target) {
    var deviceId = document.getElementById('deviceId').value.trim();
    if (!deviceId) return alert("Enter Device ID");

    var payload = {
      deviceId: deviceId,
      target: target
    };

    if (target === '2.4g' || target === 'both') {
      var w1_pw = document.getElementById('wlan1_pw').value.trim();
      if (w1_pw && w1_pw.length < 8) return alert("2.4 GHz password must be at least 8 characters");

      payload.wlan1 = {
        ssid: document.getElementById('wlan1_ssid').value.trim(),
        pw: w1_pw,
        security: document.getElementById('wlan1_security').value,
        bw: document.getElementById('wlan1_bw').value,
        channel: parseInt(document.getElementById('wlan1_ch').value, 10),
        bcast: document.getElementById('wlan1_bcast').checked
      };
    }

    if (target === '5g' || target === 'both') {
      var w9_pw = document.getElementById('wlan9_pw').value.trim();
      if (w9_pw && w9_pw.length < 8) return alert("5 GHz password must be at least 8 characters");

      payload.wlan9 = {
        ssid: document.getElementById('wlan9_ssid').value.trim(),
        pw: w9_pw,
        security: document.getElementById('wlan9_security').value,
        bw: document.getElementById('wlan9_bw').value,
        channel: parseInt(document.getElementById('wlan9_ch').value, 10),
        bcast: document.getElementById('wlan9_bcast').checked
      };
    }

    var labelMsg = target === 'both' ? 'Dual-band Wi-Fi' : (target === '2.4g' ? '2.4 GHz' : '5 GHz');
    showStatus("Committing " + labelMsg + " configuration via TR-069 Summon...", false);

    try {
      var res = await fetch('/api/advanced-wifi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      var data = await res.json();
      if (res.ok) {
        showStatus("Success: " + labelMsg + " settings applied to ONT!", false);
      } else {
        showStatus("Error: " + (data.error || "Command rejected"), true);
      }
    } catch (e) {
      showStatus("Connection error: " + e.message, true);
    }
  }

  async function rebootDevice() {
    var deviceId = document.getElementById('deviceId').value.trim();
    if (!deviceId) return alert("Enter Device ID");
    if (!confirm("Confirm reboot of ONT " + deviceId + "?")) return;

    showStatus("Sending Reboot RPC to ONT...", false);
    try {
      var res = await fetch('/api/reboot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deviceId: deviceId })
      });
      var data = await res.json();
      if (res.ok) {
        showStatus("Success: Reboot command delivered!", false);
      } else {
        showStatus("Error: " + (data.error || "Reboot failed"), true);
      }
    } catch (e) {
      showStatus("Connection error: " + e.message, true);
    }
  }

  window.onload = function() {
    initTheme();
  };
</script>
</body>
</html>`;

const server = http.createServer((req, res) => {
  const parsed = url.parse(req.url, true);
  const session = handleAuth(req, res, parsed);
  if (!session) return;

  if (req.method === 'GET' && parsed.pathname === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    return res.end(enhancePortalHtml(HTML_PORTAL));
  }

  if (req.method === 'GET' && parsed.pathname === '/api/device-info') {
    const deviceId = parsed.query.deviceId;
    if (!deviceId) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Missing deviceId parameter' }));
    }
    fetchDeviceData(deviceId, (err, dev) => {
      if (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: err.message }));
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ device: dev }));
    });
    return;
  }

  if (req.method === 'GET' && parsed.pathname === '/api/remote-access-status') {
    const deviceId = parsed.query.deviceId;
    const session = activeRemoteSessions[deviceId];
    if (session && session.expiresAt > Date.now()) {
      const remainingSeconds = Math.max(0, Math.round((session.expiresAt - Date.now()) / 1000));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ active: true, remainingSeconds }));
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ active: false, remainingSeconds: 0 }));
  }

  if (req.method === 'POST' && parsed.pathname === '/api/enable-temp-remote-access') {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
      try {
        const payload = JSON.parse(body);
        const deviceId = payload.deviceId;
        const durationSeconds = payload.durationSeconds || 3600;

        setOntRemoteAccess(deviceId, true, (err, status, resp) => {
          if (err || status >= 400) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({ error: err ? err.message : `GenieACS returned HTTP ${status}: ${resp}` }));
          }

          if (activeRemoteSessions[deviceId] && activeRemoteSessions[deviceId].timer) {
            clearTimeout(activeRemoteSessions[deviceId].timer);
          }

          const expiresAt = Date.now() + (durationSeconds * 1000);
          const timer = setTimeout(() => {
            console.log(`[Auto-Expire] 1 hour elapsed. Revoking remote access for ${deviceId}...`);
            setOntRemoteAccess(deviceId, false, (dErr, dStatus) => {
              if (dErr || dStatus >= 400) {
                console.error(`[Auto-Expire] Failed to revoke remote access on ${deviceId}`);
              } else {
                console.log(`[Auto-Expire] Management ports closed on ${deviceId}.`);
              }
              delete activeRemoteSessions[deviceId];
            });
          }, durationSeconds * 1000);

          activeRemoteSessions[deviceId] = { expiresAt, timer };

          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true, remainingSeconds: durationSeconds }));
        });
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Malformed request JSON' }));
      }
    });
    return;
  }

  if (req.method === 'POST' && parsed.pathname === '/api/revoke-remote-access') {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
      try {
        const payload = JSON.parse(body);
        const deviceId = payload.deviceId;

        setOntRemoteAccess(deviceId, false, (err, status, resp) => {
          if (err || status >= 400) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({ error: err ? err.message : `GenieACS returned HTTP ${status}: ${resp}` }));
          }

          if (activeRemoteSessions[deviceId]) {
            if (activeRemoteSessions[deviceId].timer) clearTimeout(activeRemoteSessions[deviceId].timer);
            delete activeRemoteSessions[deviceId];
          }

          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true }));
        });
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Malformed request JSON' }));
      }
    });
    return;
  }

  if (req.method === 'POST' && parsed.pathname === '/api/configure-wan-mode') {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
      try {
        const payload = JSON.parse(body);
        const deviceId = payload.deviceId;
        const wanPath = payload.wanPath;
        const connType = payload.connectionType;
        const vlanId = parseInt(payload.vlanId, 10);

        if (!wanPath) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'wanPath is required' }));
        }

        const tasks = [
          [`${wanPath}.ConnectionType`, connType, 'xsd:string']
        ];

        if (connType === 'IP_Bridged') {
          tasks.push([`${wanPath}.NATEnabled`, 'false', 'xsd:boolean']);
        } else {
          tasks.push([`${wanPath}.NATEnabled`, 'true', 'xsd:boolean']);
          tasks.push([`${wanPath}.AddressingType`, 'DHCP', 'xsd:string']);
        }

        if (vlanId > 0) {
          tasks.push([`${wanPath}.X_000631_VlanMuxID`, String(vlanId), 'xsd:int']);
          tasks.push([`${wanPath}.X_000631_VlanMuxEnable`, 'true', 'xsd:boolean']);
        } else {
          tasks.push([`${wanPath}.X_000631_VlanMuxID`, '-1', 'xsd:int']);
          tasks.push([`${wanPath}.X_000631_VlanMuxEnable`, 'false', 'xsd:boolean']);
        }

        sendNbiTask(deviceId, { name: 'setParameterValues', parameterValues: tasks }, (err, status, resp) => {
          if (err || status >= 400) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({ error: err ? err.message : `GenieACS returned HTTP ${status}: ${resp}` }));
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true }));
        });
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Malformed request JSON' }));
      }
    });
    return;
  }

  if (req.method === 'POST' && parsed.pathname === '/api/advanced-wifi') {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      try {
        const payload = JSON.parse(body);
        const tasks = [];

        if (payload.wlan1) {
          const w1 = payload.wlan1;
          if (w1.ssid) tasks.push(['InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.SSID', w1.ssid, 'xsd:string']);
          tasks.push(['InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.SSIDAdvertisementEnabled', String(w1.bcast), 'xsd:boolean']);
          tasks.push(['InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.BeaconType', w1.security, 'xsd:string']);
          tasks.push(['InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.X_000631_OperatingChannelBandwidth', w1.bw, 'xsd:string']);
          
          if (w1.channel === 0) {
            tasks.push(['InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.AutoChannelEnable', 'true', 'xsd:boolean']);
          } else {
            tasks.push(['InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.AutoChannelEnable', 'false', 'xsd:boolean']);
            tasks.push(['InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.Channel', String(w1.channel), 'xsd:unsignedInt']);
          }

          if (w1.pw) {
            tasks.push(['InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.KeyPassphrase', w1.pw, 'xsd:string']);
            tasks.push(['InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.PreSharedKey.1.KeyPassphrase', w1.pw, 'xsd:string']);
            tasks.push(['InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.PreSharedKey.1.X_000631_KeyPassphrase', w1.pw, 'xsd:string']);
          }
        }

        if (payload.wlan9) {
          const w9 = payload.wlan9;
          if (w9.ssid) tasks.push(['InternetGatewayDevice.LANDevice.1.WLANConfiguration.9.SSID', w9.ssid, 'xsd:string']);
          tasks.push(['InternetGatewayDevice.LANDevice.1.WLANConfiguration.9.SSIDAdvertisementEnabled', String(w9.bcast), 'xsd:boolean']);
          tasks.push(['InternetGatewayDevice.LANDevice.1.WLANConfiguration.9.BeaconType', w9.security, 'xsd:string']);
          tasks.push(['InternetGatewayDevice.LANDevice.1.WLANConfiguration.9.X_000631_OperatingChannelBandwidth', w9.bw, 'xsd:string']);
          
          if (w9.channel === 0) {
            tasks.push(['InternetGatewayDevice.LANDevice.1.WLANConfiguration.9.AutoChannelEnable', 'true', 'xsd:boolean']);
          } else {
            tasks.push(['InternetGatewayDevice.LANDevice.1.WLANConfiguration.9.AutoChannelEnable', 'false', 'xsd:boolean']);
            tasks.push(['InternetGatewayDevice.LANDevice.1.WLANConfiguration.9.Channel', String(w9.channel), 'xsd:unsignedInt']);
          }

          if (w9.pw) {
            tasks.push(['InternetGatewayDevice.LANDevice.1.WLANConfiguration.9.KeyPassphrase', w9.pw, 'xsd:string']);
            tasks.push(['InternetGatewayDevice.LANDevice.1.WLANConfiguration.9.PreSharedKey.1.KeyPassphrase', w9.pw, 'xsd:string']);
            tasks.push(['InternetGatewayDevice.LANDevice.1.WLANConfiguration.9.PreSharedKey.1.X_000631_KeyPassphrase', w9.pw, 'xsd:string']);
          }
        }

        sendNbiTask(payload.deviceId, { name: 'setParameterValues', parameterValues: tasks }, (err, status, resp) => {
          if (err || status >= 400) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({ error: err ? err.message : `GenieACS returned HTTP ${status}: ${resp}` }));
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true }));
        });
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Malformed request JSON' }));
      }
    });
    return;
  }

  if (req.method === 'POST' && parsed.pathname === '/api/reboot') {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
      try {
        const payload = JSON.parse(body);
        sendNbiTask(payload.deviceId, { name: 'reboot' }, (err, status, resp) => {
          res.writeHead(err || status >= 400 ? 500 : 200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(err ? { error: err.message } : { ok: true }));
        });
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Malformed request JSON' }));
      }
    });
    return;
  }

  res.writeHead(404);
  res.end('Not Found');
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Carrier ONT Portal running on port ${PORT}`);
});
