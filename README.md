# GenieACS Calix ONT Operational Portal

A lightweight, containerized web portal and Node.js NBI wrapper for managing Calix 844G ONTs via GenieACS (TR-069 / CWMP). Built on top of MongoDB and GenieACS, this stack gives technicians and network operators a single-pane interface to inspect ONT telemetry, configure dual-band Wi-Fi, grant time-boxed remote GUI access, trigger reboots, and test experimental WAN mode/VLAN changes without direct ACS database access.

---

## Architecture & Request Flow

The stack runs three isolated Docker containers over a dedicated bridge network (`genieacs-docker_genieacs-net`):

    [Operator Browser]
           |  HTTP :3131
           v
    [ont-portal (Node.js)]  ---> In-memory auto-revoke timers (activeRemoteSessions)
           |  REST NBI :7557 (?connection_request)
           v
    [genieacs (ACS Engine)] <---> [genieacs-mongo (MongoDB :27017)]
           |  TR-069 / CWMP :7547 (Connection Request + Inform)
           v
    [Calix 844G ONT]

| Service | Container Name | Image | Exposed Ports | Role |
| :--- | :--- | :--- | :--- | :--- |
| **MongoDB** | `genieacs-mongo` | `mongo:4.4` | Internal only (`27017`) | Stores device models, presets, tasks, and fault logs (`./mongo-data`) |
| **GenieACS** | `genieacs` | `drumsergio/genieacs:latest` | `7547` (CWMP), `7557` (NBI), `7567` (FS), `3030` (Admin UI) | TR-069 ACS engine and Northbound REST API |
| **ONT Portal** | `ont-portal` | `node:18-alpine` | `3131` -> `3001` | Custom Node.js operational web UI and NBI wrapper (`./ont-portal/server.js`) |

---

## Prerequisites

* **Docker Engine** (`v20.10+`) and **Docker Compose V2** (`docker compose`)
* **Git** (with SSH access to `byteknighttechnologies/genieacs-calix-portal`)
* Network reachability from your CPE/ONT management subnet to host ports `7547` (CWMP) and `7567` (File Server), and operator access to port `3131`.

---

## Quick Start (Fresh Deployment)

### 1. Clone the Repository

    git clone git@github.com:byteknighttechnologies/genieacs-calix-portal.git
    cd genieacs-calix-portal

### 2. Configure Environment Variables

Copy the example template into a local `.env` file and set strong credentials for MongoDB and GenieACS JWT signing:

    cp .env.example .env

Edit `.env` with your environment settings:

    # MongoDB Configuration
    MONGO_INITDB_ROOT_USERNAME=admin
    MONGO_INITDB_ROOT_PASSWORD=replace_with_strong_password
    MONGO_DB=genieacs

    # GenieACS Shared JWT Secret
    GENIEACS_JWT_SECRET=replace_with_random_hex_secret

    # Host Port Mappings
    GENIEACS_CWMP_PORT=7547
    GENIEACS_NBI_PORT=7557
    GENIEACS_FS_PORT=7567
    GENIEACS_UI_PORT=3030

### 3. Start the Stack

    docker compose up -d
    docker compose ps

### 4. Access the Interfaces

* **Calix ONT Operational Portal:** `http://<server-ip>:3131`
* **GenieACS Native Admin UI:** `http://<server-ip>:3030`
* **CWMP Inform Endpoint (for ONT ACS URL):** `http://<server-ip>:7547`

---

## Directory Structure

    genieacs-calix-portal/
    ├── docker-compose.yml       # Multi-container orchestration (MongoDB, GenieACS, ONT Portal)
    ├── .env.example             # Sanitized environment template
    ├── .env                     # Local secrets & port bindings (gitignored)
    ├── .gitignore               # Excludes .env, live database volumes, and logs
    ├── README.md                # Setup, architecture, API reference, and operations guide
    ├── ont-portal/
    │   └── server.js            # Node.js NBI proxy, timer manager, and embedded web frontend
    ├── genieacs-data/           # Persistent GenieACS runtime files (auto-created, gitignored)
    └── mongo-data/              # Persistent MongoDB database files (auto-created, gitignored)

---

## Calix 844G TR-098 & Vendor Data Model Notes

Calix 844G firmware requires both standard TR-098 parameters and Calix OUI (`X_000631_*`) vendor extensions to be updated together so changes apply cleanly across firmware revisions:

* **Remote Web GUI Firewall:** Opening remote access sets `InternetGatewayDevice.UserInterface.RemoteAccess.Enable` (port `8443`) alongside `InternetGatewayDevice.X_000631_Device.Firewall.RemoteAccess.HTTPEnable` and `HTTPSEnable`.
* **Dual-Band Radio Mapping:** 2.4 GHz maps to `WLANConfiguration.1` and 5 GHz maps to `WLANConfiguration.9`.
* **Wi-Fi Passphrase Compatibility:** Depending on firmware version and security mode (`BeaconType`), Calix ONTs read passphrases from different nodes. `/api/advanced-wifi` writes the passphrase to all three parameters atomically:
  * `WLANConfiguration.{1|9}.KeyPassphrase`
  * `WLANConfiguration.{1|9}.PreSharedKey.1.KeyPassphrase`
  * `WLANConfiguration.{1|9}.PreSharedKey.1.X_000631_KeyPassphrase`
* **Dynamic WAN Discovery (Experimental):** On device lookup, the frontend scans `InternetGatewayDevice.WANDevice.*.WANConnectionDevice.*` to detect the active `WANIPConnection` or `WANPPPConnection` path before applying bridge/routed or VLAN (`X_000631_VlanMuxID`) changes.

---

## Portal API Reference

`ont-portal/server.js` proxies operator actions to the GenieACS Northbound Interface (`http://genieacs:7557`), appending `?connection_request` to trigger immediate CWMP sessions on the ONT.

| Method | Endpoint | Status | GenieACS NBI Action | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/` | Stable | None | Serves the embedded single-page technician UI |
| `GET` | `/api/device-info` | Stable | `GET /devices/?query=...` | Fetches firmware, WAN path/mask, and 2.4/5 GHz WLAN state |
| `GET` | `/api/remote-access-status` | Stable | `GET /devices/?query=...` | Returns active remote access state and remaining countdown |
| `POST` | `/api/enable-temp-remote-access` | Stable | `setParameterValues` | Enables port `8443` GUI access and starts auto-revoke timer |
| `POST` | `/api/revoke-remote-access` | Stable | `setParameterValues` | Immediately closes port `8443` GUI access and clears timer |
| `POST` | `/api/advanced-wifi` | Stable | `setParameterValues` | Updates 2.4 GHz & 5 GHz SSIDs, security, bandwidth, channel, and passwords |
| `POST` | `/api/reboot` | Stable | `reboot` | Dispatches an immediate CWMP reboot task |
| `POST` | `/api/configure-wan-mode` | **Experimental** | `setParameterValues` | Sets `IP_Routed` / `IP_Bridged`, NAT, and `X_000631_VlanMuxID` (partial support) |

### POST Request Payloads

All `POST` endpoints expect `Content-Type: application/json` and return `{ "ok": true }` on success or HTTP `400`/`500` with `{ "error": "..." }` on failure.

#### 1. Enable Temporary Remote Access (`POST /api/enable-temp-remote-access`)

    {
      "deviceId": "000631-ONT-CXNK00000001",
      "durationSeconds": 3600
    }

* `durationSeconds` is optional and defaults to `3600` (1 hour).

#### 2. Revoke Remote Access (`POST /api/revoke-remote-access`)

    {
      "deviceId": "000631-ONT-CXNK00000001"
    }

#### 3. Configure Dual-Band Wi-Fi (`POST /api/advanced-wifi`)

    {
      "deviceId": "000631-ONT-CXNK00000001",
      "w1": {
        "ssid": "Customer_WiFi_2G",
        "bcast": true,
        "security": "11i",
        "bw": "20MHz",
        "channel": 0,
        "pw": "ChangeMePassphrase123"
      },
      "w9": {
        "ssid": "Customer_WiFi_5G",
        "bcast": true,
        "security": "11i",
        "bw": "80MHz",
        "channel": 0,
        "pw": "ChangeMePassphrase123"
      }
    }

* Setting `channel` to `0` enables `AutoChannelEnable = true`; specifying a channel number disables auto-channel and pins that channel.

#### 4. Reboot ONT (`POST /api/reboot`)

    {
      "deviceId": "000631-ONT-CXNK00000001"
    }

#### 5. Configure WAN Mode & VLAN (`POST /api/configure-wan-mode`) — **[EXPERIMENTAL]**

> **Warning:** WAN Service Mode & VLAN Configuration is experimental and not 100% functional across all Calix 844G provisioning states. Always verify connectivity and ONT WAN interface bindings after invoking this endpoint.

    {
      "deviceId": "000631-ONT-CXNK00000001",
      "wanPath": "InternetGatewayDevice.WANDevice.1.WANConnectionDevice.1.WANIPConnection.1",
      "connectionType": "IP_Routed",
      "vlanId": 100
    }

* `"IP_Bridged"` sets `NATEnabled = false`; any other mode enables NAT and sets `AddressingType = "DHCP"`.
* Setting `vlanId` to `0` (or omitting it) disables VLAN tagging (`X_000631_VlanMuxEnable = false`, `X_000631_VlanMuxID = -1`).

---

## Day-2 Operations & Troubleshooting

### Updating & Restarting Only the Portal
Because `./ont-portal/server.js` is bind-mounted read-only into the container, restart just `ont-portal` after updates so active TR-069 CWMP sessions and MongoDB remain uninterrupted:

    git pull origin main
    docker compose restart ont-portal

### Viewing Logs

    docker compose logs -f --tail=50 ont-portal
    docker compose logs -f --tail=50 genieacs

### Backing Up Persistent Data

    docker compose stop
    sudo tar -czf genieacs-backup-$(date +%F).tar.gz mongo-data genieacs-data .env
    docker compose start

### Operational Caveats & Troubleshooting

* **Use a Dedicated Management VLAN in Production:** For production deployments, isolate all TR-069 / CWMP (`7547`), File Server (`7567`), and temporary ONT remote GUI (`8443`) traffic onto a dedicated, out-of-band management VLAN rather than the subscriber data VLAN. Separating management traffic prevents subscriber router changes or `IP_Bridged` mode switches from severing ACS connectivity, avoids CGNAT issues on CWMP connection requests, and keeps management interfaces unreachable from customer LANs.
* **Experimental WAN Mode & VLAN Switching:** `POST /api/configure-wan-mode` is experimental and may fail or partially apply depending on pre-existing Layer-2/VLAN bridge bindings on the ONT. Additionally, switching a WAN connection to `IP_Bridged` on an interface that carries TR-069 management traffic can sever ACS connectivity until re-provisioned via OLT/OMCI or local GUI.
* **Container Restart Clears Active Remote-Access Timers:** `activeRemoteSessions` is stored in memory inside `ont-portal`. If you restart `ont-portal` while a 1-hour remote access window is open, the auto-revoke timer resets; click **Revoke Remote Access** in the UI (or `POST /api/revoke-remote-access`) to close port `8443` manually.
* **Changes Queued Instead of Immediate:** All NBI requests use `?connection_request`. If the ONT's WAN IP is unreachable from the ACS (e.g., CGNAT or upstream firewall blocking CWMP connection requests), GenieACS returns HTTP `202` and applies the task on the ONT's next periodic inform interval.

---

## Security & Network Hardening

* **Isolate Management Ports:** Restrict access to ports `3131` (ONT Portal), `3030` (GenieACS UI), and `7557` (NBI) to your internal operations VPN or dedicated management VLAN. Never expose port `7557` or `3131` to the public internet.
* **Keep `.env` Local:** Never commit `.env`, `mongo-data/`, or `genieacs-data/` to version control.
* **Reverse Proxy / TLS:** For HTTPS operator access, terminate TLS in front of `127.0.0.1:3131` using Nginx or Caddy.

---

## Authentication & Password Recovery

* **Calix ONT Portal (`:3131`):** Default `admin` / `changeme123` (or `PORTAL_ADMIN_PASS` in `.env`), stored in `ont-portal/data/users.json` (gitignored). Manage users and passwords via the **Users** button in the top bar. To reset all portal users: `sudo rm -f ont-portal/data/users.json && sudo docker compose up -d --no-deps --force-recreate ont-portal`.
* **GenieACS UI (`:3030`):** Default `admin` / `admin` on an empty database, stored in MongoDB (`genieacs.users`). To reset GenieACS UI login: run `db.users.deleteMany({});` in MongoDB, open `http://<server-ip>:3030` in a Private/Incognito window (or clear `:3030` cookies), sign in with `admin` / `admin`, and set a new password under **Admin -> Users**.
