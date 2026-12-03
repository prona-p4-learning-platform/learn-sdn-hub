# Build context: the repository root (docker build -f frontend/Dockerfile .),
# so the frontend's workspace dependency automata/core is in the context and is
# linked from it, never fetched from the registry (#164).

# stage I: build with node
ARG NODE_VERSION=22-slim
ARG NGINX_VERSION=1.29-trixie

FROM node:${NODE_VERSION} AS build

LABEL de.hs-fulda.netlab.name="prona/learn-sdn-hub" \
      de.hs-fulda.netlab.description="P4 and SDN learning environment" \
      de.hs-fulda.netlab.url="https://github.com/prona-p4-learning-platform/learn-sdn-hub" \
      de.hs-fulda.netlab.vcs-url="https://github.com/prona-p4-learning-platform/learn-sdn-hub" \
      de.hs-fulda.netlab.docker.cmd="docker run -it --rm -p 3001:3001 prona/learn-sdn-hub -t localvm -a 127.0.0.1"

ENV VITE_REACT_APP_API_HOST=""
ENV VITE_REACT_APP_WS_HOST=""

WORKDIR /app

# install the frontend workspace from the root lockfile
COPY package.json package-lock.json ./
COPY automata/core/package.json automata/core/
COPY frontend/package.json frontend/
RUN npm ci --workspace frontend

COPY automata/core automata/core
COPY frontend frontend

# build
RUN npm run build --workspace frontend

# stage II: Runtime with nginx
FROM nginx:${NGINX_VERSION} AS runtime

# nginx-config (SPA-Routing)
COPY frontend/nginx.conf /etc/nginx/conf.d/default.conf

# copy static files to nginx root
COPY --from=build /app/frontend/build /app

# change permissions
RUN chown -R www-data:www-data /app

# create entry point for github actions
COPY frontend/entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

# port for nginx
EXPOSE 80

ENTRYPOINT ["/entrypoint.sh"]
