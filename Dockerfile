FROM node:24-alpine AS build

WORKDIR /app

RUN corepack enable

COPY package.json yarn.lock ./
RUN yarn install --frozen-lockfile --ignore-scripts --network-concurrency 4

COPY . .

ARG VITE_REMOTE_TMX_MERCURY_PATH
ARG VITE_REMOTE_TMX_MOON_PATH
ARG VITE_REMOTE_TMX_EARTH_PATH

RUN if [ -n "$VITE_REMOTE_TMX_MERCURY_PATH" ]; then \
      export VITE_REMOTE_TMX_MERCURY_PATH; \
    else \
      unset VITE_REMOTE_TMX_MERCURY_PATH; \
    fi; \
    if [ -n "$VITE_REMOTE_TMX_MOON_PATH" ]; then \
      export VITE_REMOTE_TMX_MOON_PATH; \
    else \
      unset VITE_REMOTE_TMX_MOON_PATH; \
    fi; \
    if [ -n "$VITE_REMOTE_TMX_EARTH_PATH" ]; then \
      export VITE_REMOTE_TMX_EARTH_PATH; \
    else \
      unset VITE_REMOTE_TMX_EARTH_PATH; \
    fi; \
    yarn build

FROM nginx:alpine

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 80
