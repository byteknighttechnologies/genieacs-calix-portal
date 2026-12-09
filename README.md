# GenieACS Calix ONT Operational Portal

A lightweight, containerized web portal and Node.js NBI wrapper for managing Calix 844G ONTs via GenieACS (TR-069 / CWMP). Built on top of MongoDB and GenieACS, this stack provides technicians and network operators with a clean interface to inspect ONT status, configure Wi-Fi SSIDs/passphrases, manage remote access firewall rules, and trigger device diagnostics without direct ACS database access.

---

## Architecture Overview

The stack runs three isolated Docker containers over a dedicated bridge network (`genieacs-docker_genieacs-net`):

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
    ├── README.md                # Setup, operations, and maintenance guide
    ├── ont-portal/
    │   └── server.js            # Node.js NBI proxy and embedded web frontend
    ├── genieacs-data/           # Persistent GenieACS runtime files (auto-created, gitignored)
    └── mongo-data/              # Persistent MongoDB database files (auto-created, gitignored)

---

## Day-2 Operations & Maintenance

### Updating from GitHub

    git pull origin main
    docker compose up -d --no-deps ont-portal

### Restarting Only the Web Portal

Because `./ont-portal/server.js` is bind-mounted read-only into the container, restart just `ont-portal` after code edits to avoid interrupting active TR-069 CWMP sessions:

    docker compose restart ont-portal

### Viewing Logs

    docker compose logs -f --tail=50 ont-portal
    docker compose logs -f --tail=50 genieacs

### Backing Up Persistent Data

    docker compose stop
    sudo tar -czf genieacs-backup-$(date +%F).tar.gz mongo-data genieacs-data .env
    docker compose start

---

## Security & Network Hardening

* **Isolate Management Ports:** Restrict access to ports `3131` (ONT Portal), `3030` (GenieACS UI), and `7557` (NBI) to your internal operations VPN or management VLAN. Do **not** expose port `7557` or `3131` directly to the public internet.
* **Keep `.env` Local:** Never commit `.env`, `mongo-data/`, or `genieacs-data/` to version control.
* **Reverse Proxy / TLS:** For HTTPS operator access, place Nginx or Caddy in front of `127.0.0.1:3131` with internal TLS certificates.
