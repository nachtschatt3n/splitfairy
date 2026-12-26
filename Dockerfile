FROM node:24.24.0-trixie@sha256:a9ccfa0a937cdfbe4d6ffe4ed62802b88bdb2fcaf3d4ab7ac300e6d3f006c70d AS build
WORKDIR /app
ENV SHARP_IGNORE_GLOBAL_LIBVIPS=1
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig*.json vite.config.ts vitest.config.ts index.html ./
COPY apps ./apps
COPY packages ./packages
COPY scripts ./scripts
COPY public ./public
RUN npm run build

FROM build AS production
RUN npm prune --omit=dev --no-audit --no-fund
RUN cc -O2 -Wall -Wextra -Werror -o /flock scripts/container/flock.c && mkdir /data

FROM gcr.io/distroless/cc-debian13:nonroot@sha256:147226966a55b5d45e282d5c504872f2b0abcc2ef2a3a7eba44f8e175f872bdd AS runtime
LABEL org.opencontainers.image.source=https://github.com/nachtschatt3n/splitfairy \
      org.opencontainers.image.description="Splitfairy - so we split fairly" \
      org.opencontainers.image.licenses=MIT
ENV NODE_ENV=production PORT=3000 DATA_DIR=/data SHARP_IGNORE_GLOBAL_LIBVIPS=1
# glibc keeps freed memory in up to eight pools for each core. Two pools, and large blocks go back to the system at once.
ENV MALLOC_ARENA_MAX=2 MALLOC_MMAP_THRESHOLD_=131072 MALLOC_TRIM_THRESHOLD_=131072
WORKDIR /app
COPY --from=production /usr/local/bin/node /usr/local/bin/node
COPY --from=production /flock /usr/local/bin/flock
COPY --from=production /app/package.json ./
COPY --from=production /app/node_modules ./node_modules
COPY --from=production /app/dist ./dist
COPY --from=production --chown=1000:1000 /data /data
USER 1000:1000
RUN --mount=type=bind,source=scripts/container/check-runtime.cjs,target=/app/check-runtime.cjs --mount=type=bind,source=scripts/container/check-maps.cjs,target=/app/check-maps.cjs ["node", "check-runtime.cjs"]
EXPOSE 3000
VOLUME ["/data"]
CMD ["node", "dist/server/apps/server/src/index.js"]
