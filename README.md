# learn-sdn-hub

learn-sdn-hub offers an environment to experiment with Software-defined Networking (SDN) technologies like [P4](https://p4.org/). Though the use-case for learn-sdn-hub is not limited to teaching and learning SDN, allowing an easy entry to programmable data plane solutions was one of the main goals the tool was designed for. It is used for masters' and bachelors' courses in the area of network programmability at [Darmstadt University of Applied Sciences](https://fbi.h-da.de/en/study-with-us/laboratories/networks-telecommunications) and [Fulda University of Applied Sciences](https://www.hs-fulda.de/en/studies/departments/applied-computer-science/about-us/laboratories/netlab). learn-sdn-hub can also be used for different lab environments, esp. as long as terminal-based access to a lab environment, web-based configuration, programming tools and a provided lab exercise should be made available. Therefore, it could also be used for other teaching and exploratory learning approaches in the Dev, Ops as well as DevOps area.

Initial development was partially funded by the research programme [digLL](https://www.digll-hessen.de/), to improve digitally supported teaching and learning in Hesse, Germany.

## Features

* Web-based lab environment based on React and TypeScript
* Multiple assignments can be provided for users and deployed to hosts running the exercises' tasks
* Web-based access to terminals for each assigment based on [xterm.js](https://xtermjs.org/) (using SSH), Apache Guacamole (remote desktop using VNC, RDP etc.) and web frames (iframe)
* Editing of, e.g., SDN-related files, as well as other configuration or source code files used by the assignments, using web-based [monaco editor](https://microsoft.github.io/monaco-editor/)
* Augmentation of monaco editor to support SDN and P4 languages, facilitating development tasks by supporting features like auto completion, syntax highlighting, error feedback etc. using [monaco-languageclient](https://github.com/TypeFox/monaco-languageclient)
* Collaboration support for terminals (tmux), Guacamole (inherently supported by shared remote desktops) as well as collaborative editing in the monaco editor (based on yjs [y-monaco](https://github.com/yjs/y-monaco))
* Modular authentication backend (included are a simple single user, simple multi user and a MongoDB based authentication backend)
* Modular assignment host backend (included is an SSH backend for single user, multi user (using hosts, VMs, containers to run the assignments) and an OpenStack (VM), Docker (container) and Firecracker (microVM) provider starting and configuring instances to run the assignments)
* Support for tests and submissions in assignments, e.g., for practical examination or bonus points in labs and courses
* Support for assignments in a Kubernetes environment
* Support for OpenID Connect (OIDC) to connect multiple external identity providers, e.g., for federation or common identity sources like GitHub, Google etc.
* Early support for topology visualization for containerlab-based labs using contained [graph](/examples/SAL-Proxmox-Files/containerlab_scripts/generate_graph.sh) feature

learn-sdn-hub and the surrounding ProNA ecosystem with p4-container and p4-boilerplate etc. was also published and presented in our paper at NOMS 2024 IEEE Network Operations and Management Symposium [https://ieeexplore.ieee.org/document/10575540](https://ieeexplore.ieee.org/document/10575540).

The following screenshots show the environment used to teach the basic functions of P4-based network elements:

![learn-sdn hub assignment roster](/examples/screenshots/prona-learn-sdn-hub-assignments-screenshot.png "overview and deployment of assignments")

![learn-sdn hub used for exploratory learning of the basic functions of a P4-based L2 switch](/examples/screenshots/prona-learn-sdn-hub-completion-screenshot.png "web-based environment with markdown lab sheet incl. mermaid figures/diagrams and monaco editor incl. code completion")

![gns3 proxy setup figure including external clients, backend servers and the proxy in the middle as well as its functions](/examples/screenshots/prona-learn-sdn-hub-terminal-split-completion-screenshot.png "terminal access to mininet and collaborative editing of Python code of the controller app in the monaco editor")

The assignment shown in the screenshots was based on the [p4-boilerplate](https://github.com/prona-p4-learning-platform/p4-boilerplate). You can find the code and lab exercises in [Example3-LearningSwitch](https://github.com/prona-p4-learning-platform/p4-boilerplate/tree/main/Example3-LearningSwitch). [p4-container](https://github.com/prona-p4-learning-platform/p4-container) can be used as container image for the instances using the docker providerto run the tasks of the assignment. It already contains all requirements for a learn-sdn-hub instance (primarily, SSH server and LSP proxy).

## Quick start installation and configuration using provided Docker image

For test deployments you can use our provided docker image. It is not intended for production use cases. However, to get a self-contained environment that can be used to test learn-sdn-hub right away,
we provide a docker-compose file. Clone or download this repository and simply run

```sh
docker-compose up
```

This should get you a fully functional learn-sdn-hub deployment together with a [p4-container](https://github.com/prona-p4-learning-platform/p4-container) (based on [p4lang/p4app](https://github.com/p4lang/p4app) image) that can be used to test the assignments. You can use the typical docker-compose setup, e.g., ```docker-compose up -d``` and ```docker-compose down``` to start and stop the entire environment in the background. Configuration of required environment variables can be done using provided [.env](/.env) file. The contained parameters can also be overridden by setting env vars with the same name. You can use ```source examples/sample-config-env.sh``` as a starting point to set the environment variables.
Again, this is not intended to be used in production environments. Proper setup for production environments is described below.

If you change the IP address used for VBOX_IP_ADDRESSES in .env file for docker-compose, you can login using a user defined in BACKEND_USERS, e.g., user: user1 and password: password1, login to learn-sdn-hub and deploy assignments to the started p4-container or other hosts capable of compiling and running P4, you specified in the .env file.

To run learn-sdn-hub alone (without p4-container) using the docker image with contained default configuration and assignments, run for example:

```sh
export BACKEND_TYPE="localvm"
export VBOX_IP_ADDRESSES="127.0.0.1"
export VBOX_SSH_PORTS="22"
export SSH_USERNAME="p4"
export SSH_PASSWORD="p4"
docker run -it --rm -p 3001:3001 prona/learn-sdn-hub -t $BACKEND_TYPE -a $VBOX_IP_ADDRESSES -s $VBOX_SSH_PORTS -u $SSH_USERNAME -w $SSH_PASSWORD
```

The container image runs the backend using the provider specified by "-t". Possible providers are localvm, localmultiuservm and openstack. You can get further help regarding the options by running ```docker run -it --rm prona/learn-sdn-hub -h```. In the case of localvm or localmultiuservm backend type, VBOX_IP_ADDRESSES is expected to lead to a host or a list of hosts that can be reached using SSH (on the port specified by VBOX_SSH_PORTS, and login using SSH_USERNAME, SSH_PASSWORD). For P4 assignments, the host needs to contain all necessary P4 tools, p4c, bmv2, mininet etc. See next [section](#prepare-a-p4-host) for details, if you do not already have a host containing P4 toolchain (like P4 tutorials VM, p4-learning VM etc.)

Configuration of assignments, editable files, lab sheets, SSH consoles etc. is done in per-assignment files under backend/src/assignments/environments (one `.ts` file per assignment, loaded automatically at startup). Assignment lab sheets need to be stored in backend/src/assignments. You can mount a local assignments directory in the container using:

```sh
docker run -it --mount type=bind,source="$(pwd)"/assignments,target=/home/p4/learn-sdn-hub/backend/src/assignments --rm -p 3001:3001 prona/learn-sdn-hub -t $BACKEND_TYPE -a $VBOX_IP_ADDRESSES
```

Examples for the per-assignment definition files are provided in [examples/assignments/environments](/examples/assignments/environments).

More sophisticated examples to run learn-sdn-hub in production environments are provided in [docker-container-scripts](/examples/docker-container-scripts).

The startup script [start-learn-sdn-hub.sh](/examples/start-learn-sdn-hub.sh) for the container image entrypoint can be used as a reference.

## Manual Installation

### Prerequisites

Both the host running the backend and frontend as well as the VM or host executing the p4 environment need node.js. To install it, you can use, e.g., [nvm](https://github.com/nvm-sh/nvm). Make sure to close and reopen the shell after installation to have nvm automatically available in your environment.

Right now please use
```sh
nvm use 22
```
### Installation

```sh
git clone https://github.com/prona-p4-learning-platform/learn-sdn-hub.git
cd learn-sdn-hub
npm install
cd frontend
npm run build
```

You can copy the production build of the frontend to the static directory of the backend. This way, the frontend is included and served in the backend. See [Dockerfile](/Dockerfile)

## Configuration

### Run the backend using Docker instances for assignments
(using [DockerProvider.ts](/backend/src/providers/DockerProvider.ts))

Assignments for users and their groups can be started using Docker containers offering a light weight
instance format. 

```sh
BACKEND_HTTP_PORT="3001"
BACKEND_TYPE="docker"
```

Docker daemon connection defaults to var/run/docker.sock, see https://github.com/apocas/dockerode.
Using Windows ``//./pipe/docker_engine`` should be used. dockerode also supports using a remote
connection to Docker daemon.

```sh
DOCKER_SOCKET_PATH="//./pipe/docker_engine"
DOCKER_SOCKET_PATH="/var/run/docker.sock"
DOCKER_HOST="127.0.0.1"
DOCKER_PORT="3000"
DOCKER_PROTOCOL="http"
```

Docker provider configuration must provide a default image that will be used for the started 
containers. 

```sh
# image must provide SSH port and connection
export DOCKER_IMAGE="prona/p4-container"clearer
```

Also, an entrypoint/iniial cmd can be specified. 

```sh
DOCKER_CMD="-s"
```

Instances and containers can be automatically
stopped and deleted (pruning) after a specified maximum lifetime.

```sh
DOCKER_MAX_INSTANCE_LIFETIME_MINUTES="120"
```

Further configuration options can be specified on a per-assignment basis in the assignment configuration file.

### Run the backend using OpenStack instances for assignments
(using [OpenStackProvider.ts](/backend/src/providers/OpenStackProvider.ts))

Instead of using a preinstalled local VM or host to run your P4 code and assignments, also an OpenStack provider is available, that creates OpenStack instances for deployed assignments. In OpenStack an image is necessary, that contains p4 tool chain etc., as documented above for the local VM use-case. OpenStack keystone needs to be available using v3.

```
export OPENSTACK_USERNAME=<Username to access OpenStack API>
export OPENSTACK_PASSWORD=<Passwort for connection to OpenStack>
export OPENSTACK_AUTHURL=<OpenStack Auth URL, needs to support keystone identity API v3, e.g., "https://my-openstack-cloud:5000/v3">
export OPENSTACK_REGION=<OpenStack region, e.g., "RegionOne">
export OPENSTACK_TENANTID=<OpenStack tenant/project ID>
export OPENSTACK_DOMAINNAME=<OpenStack domain, e.g., "default">
export SSH_USERNAME=<Username to be used for the ssh connection, e.g., "p4">
export SSH_PASSWORD=<Password to be used for the ssh connection>
```

Optionally you can also ```export SSH_PRIVATE_KEY_PATH=<SSH keyfile>``` to use an SSH keyfile for the connections to the host running your P4 assignments.

[start-learn-sdn-hub.sh](/examples/start-learn-sdn-hub.sh) can be used as a reference to create a startup script.


### Run the backend using Firecracker microVMs for assignments
(using [FirecrackerProvider.ts](/backend/src/providers/FirecrackerProvider.ts))

The backend also supports Firecracker microVMs to run the assignments offering a balance between light-weight fast deployment and increased isolation compared to using docker containers. This can for example prevent situations where loops created in networks lead to high load of kernel processes when using containers.

```
export FIRECRACKER_SOCKET_PATH_PREFIX="/tmp/firecracker.socket"

export FIRECRACKER_KERNEL_IMAGE="/storage/ubuntu-firecracker/ubuntu-vmlinux"
export FIRECRACKER_KERNEL_BOOT_ARGS="console=ttyS0 reboot=k panic=1 pci=off"
export FIRECRACKER_ROOTFS_DRIVE="/storage/ubuntu-firecracker/ubuntu-containerlab.ext4"

export FIRECRACKER_VCPU_COUNT="4" 
export FIRECRACKER_MEM_SIZE_MIB="4096"
export FIRECRACKER_MEM_BALLOON_SIZE_MIB="2048"#export PROXMOX_MAX_INSTANCE_LIFETIME_MINUTES=5

export FIRECRACKER_NETWORK_CIDR="172.16.0.0/24"
export FIRECRACKER_BRIDGE_INTERFACE="fc0"

export FIRECRACKER_MAX_INSTANCE_LIFETIME_MINUTES=120
```

To setup the firecracker bridge, see, e.g., provided [examples](/examples).


### Run the backend using proxmox for assignments
(using [ProxmoxProvider.ts](/backend/src/providers/ProxmoxProvider.ts))

The backend also supports proxmox lxc to run the assignments. 

```
export PROXMOX_NETWORK_CIDR="172.30.0.0/16"
export PROXMOX_NETWORK_GATEWAY_IP="172.30.0.1"

export PROXMOX_HOST="10.2.3.4:8006"
export PROXMOX_TOKENID="user@pam!learn-sdn-hub"
export PROXMOX_TOKENSECRET="34e..."

export PROXMOX_TEMPLATE_TAG="learn-sdn-hub-template"
export PROXMOX_TARGET_HOST="pvecompute2"

export PROXMOX_SSH_JUMP_HOST="10.1.2.3"
export PROXMOX_SSH_JUMP_HOST_PORT="22"
export PROXMOX_SSH_JUMP_HOST_USER="p4"
export PROXMOX_SSH_JUMP_HOST_PASSWORD="p4"

export PROXMOX_MAX_INSTANCE_LIFETIME_MINUTES=120
```

Connection to proxmox a token that is allowed to create lxs containers. Assignments are clone from the specified template (`PROXMOX_TEMPLATE_TAG`) and placed as new lxc containers on the target host (`PROXMOX_TARGET_HOST`) in the proxmox cluster.

To isolate the lxc instances in proxmox, a separate (isolated) virtual network (`PROXMOX_NETWORK_CIDR`) should be created first and an lxc created as a router with an interface in the isolated virtual network for the assignment lxcs (`PROXMOX_NETWORK_GATEWAY_IP`) and an interface connecting to external networks (`PROXMOX_NETWORK_GATEWAY_IP`). The router acts also as an jumphost host on its external IP (`PROXMOX_SSH_JUMP_HOST`) to allow the backend to reach the isolated assignment instances. Another option would be to host the backend on the router.


### Run the backend using containerlab for assignments
(using [ContainerlabProvider.ts](/backend/src/providers/ContainerlabProvider.ts))

The backend also supports [containerlab](https://containerlab.dev/) labs as assignments. The labs are deployed on a remote host by [clab-api-server](https://github.com/srl-labs/clab-api-server), which the backend talks to via its REST and WebSocket API. A **minimum clab-api-server version of v0.7.0 providing the workspace file endpoints (`POST /api/v1/labs/workspace/directory`, `PUT /api/v1/labs/workspace/file`), the `POST /api/v1/labs/{labName}/deploy?path=` endpoint and the terminal-sessions API is required** — older releases without these endpoints cannot be used.

```sh
export CLAB_USERNAME="clab-username"
export CLAB_PASSWORD="clab-password"
export CLAB_APIURL="https://<clab-host>:8090"
export CLAB_MAX_INSTANCE_LIFETIME_MINUTES=120

# optional
export CLAB_TOKEN_DURATION_IN_MINUTES=60
export CLAB_LAB_PREFIX=""
export CLAB_API_TLS_INSECURE=false
```

`CLAB_USERNAME` and `CLAB_PASSWORD` are the credentials used to authenticate against clab-api-server, `CLAB_APIURL` is its base URL (normalized to exactly one trailing slash). `CLAB_MAX_INSTANCE_LIFETIME_MINUTES` (required) limits how long a deployed lab may live before it is pruned. `CLAB_TOKEN_DURATION_IN_MINUTES` (optional, default `60`) is the lifetime of the Bearer tokens the backend requests. `CLAB_LAB_PREFIX` (optional, default `""`) is prepended to every lab name. **Warning:** if the clab-api-server is shared with other users, set `CLAB_LAB_PREFIX` to a unique prefix — with the default empty prefix the periodic prune treats *all* labs on the clab-api-server as owned by this backend and may delete foreign labs once they exceed the configured lifetime. Set `CLAB_API_TLS_INSECURE=true` (or `1`) if the clab-api-server uses a self-signed certificate; the default `false` enforces strict TLS validation.

Each lab is named `${CLAB_LAB_PREFIX}${environmentId}-${groupNumber}-${username}`, so every group and user gets its own isolated lab.

An example assignment deploying a topology from a URL with container-based terminals is provided in [sample-assignment-topologyurl.ts](/examples/containerlab-provider/sample-assignment-topologyurl.ts); a matching sample topology (including a management host node) is in [sample-topology-with-mgmt-host.clab.yml](/examples/containerlab-provider/sample-topology-with-mgmt-host.clab.yml).

#### Terminals

Two terminal types are supported for containerlab assignments:

* `DockerShell` terminals (`{type: "DockerShell", name, containerName}`) connect directly to a container of the lab through clab-api-server's terminal sessions (server-side PTY-backed `docker exec`), so no `sshd` is needed inside the lab images.
* Regular `Shell` terminals connect over SSH to the jumphost (management host) container of the lab.

#### Deploying from a URL with referenced files

An assignment's `topologyUrl` points to a containerlab topology YAML file served by a web server. The provider fetches the topology, renames the lab to the per-group lab name and deploys it in the clab-api-server workspace.

Topology files may reference additional files with relative bind mounts, e.g.:

```yaml
nodes:
  server1:
    kind: linux
    binds:
      - server1/dnsmasq.conf:/etc/dnsmasq.conf
```

Such referenced files are fetched — resolved relative to the directory containing the topology URL, e.g. `https://<webhost>/labs/sample.clab.yml` → `https://<webhost>/labs/server1/dnsmasq.conf` — and staged together with the rewritten topology into the clab-api-server workspace. The lab is then deployed by path from that workspace directory, so the remote deployment host does not need access to the original web server. If a referenced file cannot be fetched, the deploy fails and the error names the missing file's URL; the partially created lab is cleaned up.

### Automata game server

Assignments of type `game` open Automata, a multiplayer game that runs on its own world server (`automata/server`), not on an instance provider. The browser connects to the backend's WebSocket `/ws/game/<assignment>`; the backend admits only users whose assignment list contains that game assignment and pipes the connection to the world server's internal endpoint `<AUTOMATA_SERVER_URL>/internal/session`. Every backend entry point (`start:docker`, `start:containerlab`, …) supports this.

```sh
export AUTOMATA_SERVER_URL="http://localhost:3002"
export AUTOMATA_INTERNAL_TOKEN="<shared secret>"
```

`AUTOMATA_SERVER_URL` is the world server's base URL (`http`, `https`, `ws` or `wss`; a path prefix is kept). If it is unset, game assignments still appear in the list, but the game reports the server as unavailable. `AUTOMATA_INTERNAL_TOKEN` is the secret shared by the backend and the world server; it must be set to the same value on both. The backend sends it only to the world server, never to the browser, and never logs it. Keep the world server reachable from the backend only, not from the internet.

The world server itself runs from `automata/server` and refuses to start without `AUTOMATA_INTERNAL_TOKEN`:

```sh
cd automata/server
AUTOMATA_INTERNAL_TOKEN="<shared secret>" npm run start   # or npm run dev
```

| Variable | Default | Purpose |
|---|---|---|
| `AUTOMATA_INTERNAL_TOKEN` | — (required) | the secret shared with the backend |
| `AUTOMATA_PORT` | `3002` | port of the internal HTTP and WebSocket endpoint |
| `MONGODB_URL` | unset | MongoDB for worlds, player profiles, players and teams (collections prefixed `automata_`); unset keeps everything in memory, lost on restart |
| `AUTOMATA_WORKERS` | CPUs − 1, at least 1 | worker threads that run the loaded worlds; each starts when a world first needs it |
| `AUTOMATA_IDLE_UNLOAD_MINUTES` | `10` | a world without players is saved and unloaded after this time |
| `AUTOMATA_MAX_LOADED_WORLDS` | `50` | memory guard: at the limit, the world that has been empty longest is unloaded early; if every loaded world has players, entering another world is refused |
| `AUTOMATA_MAX_WORLDS_PER_USER` | `3` | worlds a user may own; worlds waiting for their purge after deletion do not count |
| `AUTOMATA_MAX_WORLD_RADIUS` | `16384` | largest world radius in metres a user may create (`4096`, `8192` or `16384`: small, medium, large) |
| `AUTOMATA_MAX_PLAYERS_PER_WORLD` | `64` | cap for a world's maximum players (a new world starts with 32, or this cap if lower) |
| `AUTOMATA_MAX_BUILDINGS_PER_WORLD` | `20000` | cap for a world's building limits per player, per team and per world |
| `AUTOMATA_DELETE_GRACE_DAYS` | `7` | a deleted world is kept this many days for its owner to restore, then purged by a daily job |
| `AUTOMATA_DEV_COMMANDS` | unset | `1` lets platform admins give themselves items from the in-world menu, to check buildings and machines before they can be made, and place and remove buildings directly, without rules or cost (`automataDebug.place` and `remove` in development builds); every player builds without it; `0` or unset turns it off. For development and manual checks only, never in production |

`GET /internal/health` answers `{"status":"ok"}` with the header `Authorization: Bearer <AUTOMATA_INTERNAL_TOKEN>`.

The world server's container image builds from the repository root, as do the frontend image (`frontend/Dockerfile`) and the all-in-one image (`Dockerfile`), so that `automata/core` is linked from the repository and never fetched from the npm registry:

```sh
docker build -f automata/server/Dockerfile -t learn-sdn-hub-automata-server .
```

`docker-compose.yml` and `docker-compose-build.yml` run it as the service `automata-server` on its internal port 3002, which is not published; the backend reaches it at `http://automata-server:3002` (set `AUTOMATA_SERVER_URL` to override). Set `AUTOMATA_INTERNAL_TOKEN` in the shell that runs `docker-compose`, not in the tracked `.env`; without it the world server does not start and the game reports the server as unavailable. The compose service keeps worlds in memory; add `MONGODB_URL` to its environment to keep them.

#### Running Automata locally

For development and the manual check of each stage, run the world server, a backend and the frontend side by side, everything in memory (no MongoDB):

```sh
# terminal 1: world server on port 3002
cd automata/server
AUTOMATA_INTERNAL_TOKEN=dev npm run dev

# terminal 2: backend on port 3001 with two users
cd backend
BACKEND_USERS="alice:pw-alice,bob:pw-bob" BACKEND_USER_MAPPING="alice:0,bob:1" \
VBOX_IP_ADDRESSES="127.0.0.1,127.0.0.1" \
AUTOMATA_SERVER_URL=http://localhost:3002 AUTOMATA_INTERNAL_TOKEN=dev \
npm run start:localmultiuservm

# terminal 3: frontend on port 3000
cd frontend
npm run dev
```

Log in as each user in a separate browser or private window (tabs of one browser share one login), open the assignment list and press "Play" next to "Automata". Entering a world needs a browser with WebGPU (see the lab sheet); the main menu works without it. Worlds are kept in memory, so restarting the world server starts with an empty lobby. `npm run dev` restarts the world server when its own sources change, not when `automata/core` changes; restart it by hand then.

To check that only users who have the game in their assignment list get in, restrict a user's list with `BACKEND_USER_ALLOWED_ASSIGNMENTS`: comma-separated `user:regex` entries (the regex cannot contain `,` or `:`); a listed user keeps the assignments whose name matches the regex, an unlisted user gets an empty list. With `BACKEND_USER_ALLOWED_ASSIGNMENTS='alice:.*,bob:^System-Detective$'`, bob does not see Automata, and the game view tells him he has no access. To deploy a normal lab next to the game, `VBOX_IP_ADDRESSES` and `VBOX_SSH_PORTS` must lead to an SSH host that accepts `SSH_USERNAME` and `SSH_PASSWORD` (see above).


### Run the frontend separatly (only recommended for development and debugging purposes)

To run the frontend in development mode you can use the following command:

```sh
cd frontend
npm run dev
```

A web browser will open automatically leading you to the login in the frontend. If you use the demo authentication provider, you can use default user "p4" and password "p4".

Vite proxies calls to the backend automatically. If the backend is not running on the same machine you can use environment variables to manually redirect this traffic. Create a ".env.local" file in the frontend directory and use the following variables:

```sh
VITE_REACT_APP_API_HOST=http://localhost:3001
VITE_REACT_APP_WS_HOST=ws://localhost:3001
```

If you run the backend on a custom port other than the default TCP port 3001, you can also specify this port in the .env.local file to be used by the frontend to connect to the backend:

```sh
VITE_REACT_APP_BACKEND_HTTP_PORT=16000
```

### Assignment Configuration

Configuration of assignments, editable files, lab sheets, SSH consoles etc. is done in per-assignment files under backend/src/assignments/environments (one `.ts` file per assignment, automatically loaded at startup — the loader fails fast on missing exports or duplicate assignment names). Assignment lab sheets can be stored in backend/src/assignments or retrieved from the deployed instance. Alternatively, assignments can be served from MongoDB via `updateEnvironments` (see [Using MongoDB as authentication and persistence provider](#using-mongodb-as-authentication-and-persistence-provider)).

### Session Lifetime Configuration

The JWT session lifetime can be configured to limit how long a user's login session remains valid. By default, sessions expire after 2 hours (120 minutes).

```sh
export JWT_SESSION_LIFETIME_MINUTES="120"
```

You can adjust this value to any positive integer representing the number of minutes. For example, to set sessions to expire after 4 hours:

```sh
export JWT_SESSION_LIFETIME_MINUTES="240"
```

If this environment variable is not set or contains an invalid value, the default of 120 minutes (2 hours) will be used.

### Using MongoDB as authentication and persistence provider

Connection to MongoDB can be configured using the following environment variable. The example shows
the use of MongoDB Atlas service.

```sh
export MONGODB_URL="mongodb+srv://admin:password-here@cluster0.tdnvj.mongodb.net/learn-sdn-hub?retryWrites=true&w=majority"
```

### MongoDB Default Structure

The default configuration for MongoDB is to use the following collections:
- assignments
- courses
- submissions
- users

### Using MongoDB to filter assignments

If you want to use MongoDB to filter assignments based on the assigned courses in the admin panel, you can use the following environment variable:

```sh
export BACKEND_ASSIGNMENT_TYPE="mongodb"
```

Ommitting this environment variable or providing another value will use the default filtering provided by a Regex String or by the assignments configured in the environment variable:

```sh
BACKEND_USER_ALLOWED_ASSIGNMENTS
```

### Assigning points to submissions

If you want to be able to assign points to subimssions, you need to set ``maxBonusPoints`` in the assignment configuration file. The points can then be assigned in the admin panel.
For MongoDB you can also set the ``maxBonusPoints`` in the assignment document of the ``assignments`` collection as an ``Int32``.

### Enable Collaboration

Users in the same group can use collaboration to work in the editor together.
To enable collaboration, ``useCollaboration: true`` needs to be set in the assignment configuration file.

Currently yjs is used for the implementation of editor collaboration. An environment variable needs to be set to configure yjs websocket connection:

Connection currently uses anonymous connection, so if security is an issue for collaboration, yjs server and backend should be placed on the same host using localhost for the connection. By default y-websocket is used.

```sh
VITE_REACT_APP_YJS_WEBSOCKET_HOST = "localhost"
VITE_REACT_APP_YJS_WEBSOCKET_PORT = "1234"
```

Collaboration server backend can be started, e.g., using:

```sh
cd backend
HOST=localhost PORT=1234 npx y-websocket
```

The code for FileEditor.tsx also contains a y-webrtc provider example.

The examples in the repository also show how to use tmux to allow shared terminal usage.

### Enable languageClient

To enable monaco languageClient, ``useLanguageClient: true`` needs to be set in the assignment configuration file. ``rootPath`` and ``workspaceFolders`` can also be defined there, to allow, e.g., auto completion across files in these folders. The instance must provide an LSP port (LSP proxy as described above), e.g., 3005 TCP supporting the languages used in the editor. See [servers.yml](https://github.com/prona-p4-learning-platform/p4-container/blob/master/servers.yml) for an example to use Python and P4 LSP in the proxy. The [lsp.service](https://github.com/prona-p4-learning-platform/p4-container/blob/master/lsp.service) file and [Dockerfile](https://github.com/prona-p4-learning-platform/p4-container/blob/58647e3cdda328f805678e974ea8e780bc9aa27a/Dockerfile#L100) show how the LSP proxy can be configured and started.


### Kubernetes Assignments
You can run assignments in a Kubernetes environment using the [cc-container](https://github.com/prona-p4-learning-platform/cc-container) as assignment template. A `kubeconfig` file can be generated by the endpoint in the Kubernetes cluster and this file is than mounted in the assignment container/VM. Simply add the `mountKubeconfig` field to the assignment configuration.

> Make sure that the Kubernetes cluster has setup the [cc-mgmt](https://github.com/prona-p4-learning-platform/cc-mgmt) environment.

For the connection to the Kubernetes cluster, you need to set the following environment variables when running the backend:
```sh
# IP of the Kubernetes management service
K8S_MGMT_SVC_IP="xxx.xxx.xxx.xxx" 

# SSH Password for the Kubernetes management service
K8S_MGMT_PASSWORD="..." 

# Cluster IP that is used in the kubeconfig file
K8S_CLUSTER_IP="https://xxx.xxx.xxx.xxx:6443" 

# The certificate authority data (base64 encoded) that is used in the kubeconfig file
K8S_CERT_AUTH_DATA="LS0tLS1CRUd..."

# The path in the backend where the kubeconfig file is stored
KUBECTL_STORE_PATH="/tmp" 
```

#### Kubernetes Backend and Container Images
Documentation regarding the setup of learn-sdn-hub in Kubernetes as well as using tenant-aware k8s (vcluster) to run assignments in Kubernetes is provided in the README in the [dev-stack](https://github.com/prona-p4-learning-platform/learn-sdn-hub/tree/master/dev-stack/k8s) folder.

### OIDC example
An example to use OIDC is provided in the examples folder of this repo [oidc-extension](/examples/oidc-extension).
