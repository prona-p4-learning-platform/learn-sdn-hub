# Automata world server (automata/server).
# Build context: the repository root (docker build -f automata/server/Dockerfile .),
# so the workspace dependency automata/core is linked from the context, never
# fetched from the registry (#164). Runs on ts-node like the backend (#165).

ARG NODE_VERSION=22-slim

FROM node:${NODE_VERSION}

LABEL de.hs-fulda.netlab.name="prona/learn-sdn-hub-automata-server" \
      de.hs-fulda.netlab.description="Automata world server for learn-sdn-hub" \
      de.hs-fulda.netlab.url="https://github.com/prona-p4-learning-platform/learn-sdn-hub" \
      de.hs-fulda.netlab.vcs-url="https://github.com/prona-p4-learning-platform/learn-sdn-hub" \
      de.hs-fulda.netlab.docker.cmd="docker run --rm -e AUTOMATA_INTERNAL_TOKEN=<shared secret> prona/learn-sdn-hub-automata-server"

WORKDIR /app

# install the server workspace from the root lockfile; ts-node and typescript
# come along, the server runs from TypeScript sources. The postinstall of the
# test-only mongodb-memory-server would download a MongoDB binary into the image.
COPY package.json package-lock.json ./
COPY automata/core/package.json automata/core/
COPY automata/server/package.json automata/server/
RUN MONGOMS_DISABLE_POSTINSTALL=1 npm ci --workspace automata/server

COPY automata/core automata/core
COPY automata/server automata/server

# the sources stay owned by root; the server runs as the image's unprivileged
# "node" user and writes nothing below /app
USER node

# internal HTTP and WebSocket port (AUTOMATA_PORT); reachable from the backend
# only, never published to the internet
EXPOSE 3002/tcp

# the start script without npm: npm runs it through "sh -c", which does not
# pass SIGTERM on, so "docker stop" would kill the server before it saves its
# loaded worlds
WORKDIR /app/automata/server
CMD [ "/app/node_modules/.bin/ts-node", "src/main.ts" ]
