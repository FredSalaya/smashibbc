# Stage 1: Build Vite frontend
FROM node:22-alpine AS builder

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci

COPY . .

ARG VITE_SIGNALING_URL
ENV VITE_SIGNALING_URL=${VITE_SIGNALING_URL}

RUN npm run build

# Stage 2: Serve static game with Nginx + runtime env.js injection for Dokploy Environment Settings
FROM nginx:alpine

COPY --from=builder /app/dist /usr/share/nginx/html

RUN printf '#!/bin/sh\nprintf "window.__ENV__ = { VITE_SIGNALING_URL: %%s };\\n" "$(printf %%s "${VITE_SIGNALING_URL:-}" | sed "s/\\\\/\\\\\\\\/g; s/\\"/\\\\\\"/g; s/^/\\"/; s/$/\\"/")" > /usr/share/nginx/html/env.js\n' > /docker-entrypoint.d/40-runtime-env.sh \
  && chmod +x /docker-entrypoint.d/40-runtime-env.sh

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
