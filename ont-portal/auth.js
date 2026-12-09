const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const USERS_FILE = process.env.USERS_FILE || '/app/data/users.json';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const activeSessions = {};

function hashPassword(password, saltHex) {
  const salt = saltHex ? Buffer.from(saltHex, 'hex') : crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return { salt: salt.toString('hex'), hash: hash.toString('hex') };
}

function verifyPassword(password, userRecord) {
  const derived = crypto.scryptSync(password, Buffer.from(userRecord.salt, 'hex'), 64);
  const stored = Buffer.from(userRecord.hash, 'hex');
  return derived.length === stored.length && crypto.timingSafeEqual(derived, stored);
}

function loadUsers() {
  try {
    if (!fs.existsSync(USERS_FILE)) return [];
    const data = JSON.parse(fs.readFileSync(USERS_FILE, 'utf8'));
    return Array.isArray(data.users) ? data.users : [];
  } catch (e) {
    console.error('[Auth] Failed to read users.json:', e.message);
    return [];
  }
}

function saveUsers(users) {
  const dir = path.dirname(USERS_FILE);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const tmpFile = `${USERS_FILE}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify({ users }, null, 2), { mode: 0o600 });
  fs.renameSync(tmpFile, USERS_FILE);
}

function ensureInitialAdmin() {
  if (loadUsers().length > 0) return;
  const initPass = process.env.PORTAL_ADMIN_PASS || 'changeme123';
  const { salt, hash } = hashPassword(initPass);
  saveUsers([{ username: 'admin', role: 'admin', salt, hash, createdAt: new Date().toISOString() }]);
  console.log('[Auth] Bootstrapped default account: admin');
}

ensureInitialAdmin();

function parseCookies(req) {
  const list = {};
  const header = req.headers.cookie;
  if (!header) return list;
  header.split(';').forEach(cookie => {
    const parts = cookie.split('=');
    const key = parts.shift().trim();
    if (key) list[key] = decodeURIComponent(parts.join('='));
  });
  return list;
}

function getSession(req) {
  const sid = parseCookies(req).ont_portal_sid;
  if (!sid || !activeSessions[sid]) return null;
  const sess = activeSessions[sid];
  if (Date.now() > sess.expiresAt) {
    delete activeSessions[sid];
    return null;
  }
  return { sid, ...sess };
}

const HTML_LOGIN = `<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Sign In - Calix 844G Operations Portal</title>
  <style>
    :root[data-theme="dark"] { --primary:#3b82f6; --primary-hover:#2563eb; --bg:#0f172a; --card-bg:#1e293b; --card-border:#334155; --text:#f8fafc; --text-muted:#94a3b8; --input-bg:#0f172a; }
    :root[data-theme="light"] { --primary:#2563eb; --primary-hover:#1d4ed8; --bg:#f1f5f9; --card-bg:#ffffff; --card-border:#cbd5e1; --text:#0f172a; --text-muted:#64748b; --input-bg:#ffffff; }
    * { box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: var(--bg); color: var(--text); margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 16px; }
    .login-card { width: 100%; max-width: 380px; background: var(--card-bg); border: 1px solid var(--card-border); border-radius: 10px; padding: 28px; box-shadow: 0 10px 25px rgba(0,0,0,0.2); }
    h1 { margin: 0 0 6px; font-size: 20px; }
    p { margin: 0 0 20px; font-size: 13px; color: var(--text-muted); }
    label { display: block; font-size: 12px; font-weight: 600; color: var(--text-muted); margin-bottom: 6px; }
    input { width: 100%; background: var(--input-bg); border: 1px solid var(--card-border); color: var(--text); padding: 10px 12px; border-radius: 6px; font-size: 14px; margin-bottom: 14px; }
    input:focus { outline: none; border-color: var(--primary); }
    button { width: 100%; padding: 11px; background: var(--primary); color: #fff; border: none; border-radius: 6px; font-size: 14px; font-weight: 600; cursor: pointer; }
    button:hover { background: var(--primary-hover); }
    .err { display: none; margin-top: 12px; padding: 10px; border-radius: 6px; font-size: 13px; background: #7f1d1d; color: #fca5a5; border: 1px solid #b91c1c; }
  </style>
</head>
<body>
  <div class="login-card">
    <h1>Calix 844G Portal</h1>
    <p>Sign in with your operator credentials</p>
    <form onsubmit="handleLogin(event)">
      <label>Username</label>
      <input type="text" id="username" autocomplete="username" required autofocus>
      <label>Password</label>
      <input type="password" id="password" autocomplete="current-password" required>
      <button type="submit">Sign In</button>
    </form>
    <div id="errBox" class="err"></div>
  </div>
  <script>
    var t = localStorage.getItem('ont_portal_theme');
    if (t) document.documentElement.setAttribute('data-theme', t);
    async function handleLogin(e) {
      e.preventDefault();
      var errBox = document.getElementById('errBox');
      errBox.style.display = 'none';
      var res = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: document.getElementById('username').value.trim(),
          password: document.getElementById('password').value
        })
      });
      var data = await res.json();
      if (!res.ok) {
        errBox.innerText = data.error || 'Login failed';
        errBox.style.display = 'block';
        return;
      }
      window.location.href = '/';
    }
  </script>
</body>
</html>`;

const PORTAL_INJECT_SNIPPET = `
  <div id="usersModal" style="display:none; position:fixed; inset:0; background:rgba(0,0,0,0.65); z-index:999; align-items:center; justify-content:center; padding:16px;">
    <div class="card" style="width:100%; max-width:560px; margin:0; max-height:90vh; overflow-y:auto;">
      <h3>
        <span>Portal Users</span>
        <button type="button" class="btn-theme" onclick="closeUsersModal()">Close</button>
      </h3>
      <form onsubmit="createPortalUser(event)" class="grid-3" style="align-items:end; margin-bottom:12px;">
        <div>
          <label>Username</label>
          <input type="text" id="newUsername" placeholder="tech1" required style="margin-bottom:0;">
        </div>
        <div>
          <label>Password</label>
          <input type="password" id="newPassword" placeholder="Min 8 chars" minlength="8" required style="margin-bottom:0;">
        </div>
        <div style="display:flex; gap:8px;">
          <select id="newRole" style="margin-bottom:0;">
            <option value="tech">Tech</option>
            <option value="admin">Admin</option>
          </select>
          <button type="submit" style="padding:10px 14px;">Add</button>
        </div>
      </form>
      <div id="userModalMsg" style="font-size:13px; margin-bottom:10px; display:none;"></div>
      <table>
        <thead>
          <tr><th>Username</th><th>Role</th><th>Created</th><th style="text-align:right;">Action</th></tr>
        </thead>
        <tbody id="usersTableBody"></tbody>
      </table>
    </div>
  </div>
  <script>
    (function() {
      var origFetch = window.fetch;
      window.fetch = async function() {
        var res = await origFetch.apply(this, arguments);
        if (res.status === 401 && !String(arguments[0]).includes('/api/login')) {
          window.location.href = '/login';
        }
        return res;
      };
      var actions = document.querySelector('.header-actions');
      if (actions) {
        var badge = document.createElement('span');
        badge.id = 'currentUserBadge';
        badge.style.cssText = 'font-size:12px; color:var(--text-muted); font-weight:600;';
        var usersBtn = document.createElement('button');
        usersBtn.type = 'button';
        usersBtn.className = 'btn-theme';
        usersBtn.id = 'manageUsersBtn';
        usersBtn.style.display = 'none';
        usersBtn.innerText = 'Users';
        usersBtn.onclick = openUsersModal;
        var logoutBtn = document.createElement('button');
        logoutBtn.type = 'button';
        logoutBtn.className = 'btn-theme';
        logoutBtn.innerText = 'Logout';
        logoutBtn.onclick = logoutPortal;
        actions.prepend(usersBtn);
        actions.prepend(badge);
        actions.appendChild(logoutBtn);
      }
    })();

    async function loadCurrentUser() {
      try {
        var res = await fetch('/api/me');
        if (!res.ok) return;
        var me = await res.json();
        document.getElementById('currentUserBadge').innerText = me.username + ' (' + me.role + ')';
        if (me.role === 'admin') {
          document.getElementById('manageUsersBtn').style.display = 'inline-flex';
        }
      } catch (e) {}
    }

    async function logoutPortal() {
      await fetch('/api/logout', { method: 'POST' });
      window.location.href = '/login';
    }

    function openUsersModal() {
      document.getElementById('usersModal').style.display = 'flex';
      refreshUsersList();
    }

    function closeUsersModal() {
      document.getElementById('usersModal').style.display = 'none';
    }

    async function refreshUsersList() {
      var res = await fetch('/api/users');
      if (!res.ok) return;
      var data = await res.json();
      var tbody = document.getElementById('usersTableBody');
      tbody.innerHTML = '';
      (data.users || []).forEach(function(u) {
        var tr = document.createElement('tr');
        var created = u.createdAt ? u.createdAt.split('T')[0] : '-';
        var pwBtn = '<button type="button" class="btn-secondary" style="padding:5px 10px; font-size:12px; margin-right:6px;" onclick="changeUserPassword(\\'' + u.username + '\\')">Password</button>';
        var delBtn = u.isSelf
          ? '<span style="color:var(--text-muted); font-size:12px;">Current</span>'
          : '<button type="button" class="btn-danger" style="padding:5px 10px; font-size:12px;" onclick="deletePortalUser(\\'' + u.username + '\\')">Delete</button>';
        tr.innerHTML = '<td><strong>' + u.username + '</strong></td><td>' + u.role + '</td><td>' + created + '</td><td style="text-align:right;">' + pwBtn + delBtn + '</td>';
        tbody.appendChild(tr);
      });
    }

    async function createPortalUser(e) {
      e.preventDefault();
      var msg = document.getElementById('userModalMsg');
      msg.style.display = 'none';
      var res = await fetch('/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: document.getElementById('newUsername').value.trim(),
          password: document.getElementById('newPassword').value,
          role: document.getElementById('newRole').value
        })
      });
      var data = await res.json();
      if (!res.ok) {
        msg.style.color = 'var(--danger)';
        msg.innerText = data.error || 'Failed to create user';
        msg.style.display = 'block';
        return;
      }
      document.getElementById('newUsername').value = '';
      document.getElementById('newPassword').value = '';
      msg.style.color = 'var(--success)';
      msg.innerText = 'User added.';
      msg.style.display = 'block';
      refreshUsersList();
    }

    async function changeUserPassword(username) {
      var newPassword = prompt('Enter new password for "' + username + '" (min 8 characters):');
      if (newPassword === null) return;
      if (newPassword.length < 8) {
        alert('Password must be at least 8 characters.');
        return;
      }
      var msg = document.getElementById('userModalMsg');
      msg.style.display = 'none';
      var res = await fetch('/api/users', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: username, password: newPassword })
      });
      var data = await res.json();
      if (!res.ok) {
        msg.style.color = 'var(--danger)';
        msg.innerText = data.error || 'Failed to update password';
        msg.style.display = 'block';
        return;
      }
      msg.style.color = 'var(--success)';
      msg.innerText = 'Password updated for ' + username + '.';
      msg.style.display = 'block';
    }

    async function deletePortalUser(username) {
      if (!confirm('Delete user "' + username + '"?')) return;
      var res = await fetch('/api/users?username=' + encodeURIComponent(username), { method: 'DELETE' });
      var data = await res.json();
      if (!res.ok) {
        alert(data.error || 'Failed to delete user');
        return;
      }
      refreshUsersList();
    }

    window.addEventListener('load', loadCurrentUser);
  </script>
</body>`;

function enhancePortalHtml(html) {
  return html.replace('</body>', PORTAL_INJECT_SNIPPET);
}

function handleAuth(req, res, parsed) {
  if (req.method === 'GET' && parsed.pathname === '/login') {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(HTML_LOGIN);
    return null;
  }

  if (req.method === 'POST' && parsed.pathname === '/api/login') {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
      try {
        const { username, password } = JSON.parse(body);
        const user = loadUsers().find(u => u.username === username);
        if (!user || !password || !verifyPassword(password, user)) {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Invalid username or password' }));
        }
        const sid = crypto.randomBytes(24).toString('hex');
        activeSessions[sid] = { username: user.username, role: user.role, expiresAt: Date.now() + SESSION_TTL_MS };
        res.writeHead(200, {
          'Content-Type': 'application/json',
          'Set-Cookie': `ont_portal_sid=${sid}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_TTL_MS / 1000}`
        });
        res.end(JSON.stringify({ ok: true, username: user.username, role: user.role }));
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Malformed JSON' }));
      }
    });
    return null;
  }

  if (req.method === 'POST' && parsed.pathname === '/api/logout') {
    const sess = getSession(req);
    if (sess) delete activeSessions[sess.sid];
    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Set-Cookie': 'ont_portal_sid=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0'
    });
    res.end(JSON.stringify({ ok: true }));
    return null;
  }

  const session = getSession(req);
  if (!session) {
    if (parsed.pathname.startsWith('/api/')) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Unauthorized' }));
      return null;
    }
    res.writeHead(302, { Location: '/login' });
    res.end();
    return null;
  }

  if (req.method === 'GET' && parsed.pathname === '/api/me') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ username: session.username, role: session.role }));
    return null;
  }

  if (parsed.pathname === '/api/users') {
    if (session.role !== 'admin') {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Admin role required' }));
      return null;
    }
    if (req.method === 'GET') {
      const safeUsers = loadUsers().map(u => ({
        username: u.username,
        role: u.role,
        createdAt: u.createdAt,
        isSelf: u.username === session.username
      }));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ users: safeUsers }));
      return null;
    }
    if (req.method === 'POST') {
      let body = '';
      req.on('data', c => { body += c; });
      req.on('end', () => {
        try {
          const { username, password, role } = JSON.parse(body);
          if (!username || !/^[a-zA-Z0-9._-]{3,32}$/.test(username)) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({ error: 'Username must be 3-32 alphanumeric/._- characters' }));
          }
          if (!password || password.length < 8) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({ error: 'Password must be at least 8 characters' }));
          }
          const cleanRole = role === 'admin' ? 'admin' : 'tech';
          const users = loadUsers();
          if (users.some(u => u.username === username)) {
            res.writeHead(409, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({ error: 'Username already exists' }));
          }
          const { salt, hash } = hashPassword(password);
          users.push({ username, role: cleanRole, salt, hash, createdAt: new Date().toISOString() });
          saveUsers(users);
          console.log(`[Auth] ${session.username} created user ${username} (${cleanRole})`);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true }));
        } catch (e) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Malformed JSON' }));
        }
      });
      return null;
    }
    if (req.method === 'PUT') {
      let body = '';
      req.on('data', c => { body += c; });
      req.on('end', () => {
        try {
          const { username, password } = JSON.parse(body);
          if (!username || !password || password.length < 8) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({ error: 'Username and password (min 8 chars) required' }));
          }
          const users = loadUsers();
          const idx = users.findIndex(u => u.username === username);
          if (idx === -1) {
            res.writeHead(404, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({ error: 'User not found' }));
          }
          const { salt, hash } = hashPassword(password);
          users[idx].salt = salt;
          users[idx].hash = hash;
          users[idx].updatedAt = new Date().toISOString();
          saveUsers(users);
          Object.keys(activeSessions).forEach(sid => {
            if (activeSessions[sid].username === username && sid !== session.sid) {
              delete activeSessions[sid];
            }
          });
          console.log(`[Auth] ${session.username} updated password for ${username}`);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true }));
        } catch (e) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Malformed JSON' }));
        }
      });
      return null;
    }
    if (req.method === 'DELETE') {
      const targetUser = parsed.query.username;
      if (!targetUser || targetUser === session.username) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Cannot delete your own active account' }));
        return null;
      }
      const users = loadUsers();
      const filtered = users.filter(u => u.username !== targetUser);
      if (filtered.length === users.length) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'User not found' }));
        return null;
      }
      saveUsers(filtered);
      Object.keys(activeSessions).forEach(sid => {
        if (activeSessions[sid].username === targetUser) delete activeSessions[sid];
      });
      console.log(`[Auth] ${session.username} deleted user ${targetUser}`);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return null;
    }
  }

  return session;
}

module.exports = { handleAuth, enhancePortalHtml };
