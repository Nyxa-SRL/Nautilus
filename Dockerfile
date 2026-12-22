# Nautilus in un container: per NAS (Synology, QNAP…) o un server dell'ufficio.
# I dati restano nel volume /dati.
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web ./web
RUN npm run build

FROM node:22-bookworm-slim
ENV NODE_ENV=production \
    NAUTILUS_HOST=0.0.0.0 \
    NAUTILUS_PORT=4780 \
    NAUTILUS_DATA=/dati \
    NAUTILUS_APRI_BROWSER=0 \
    TZ=Europe/Rome
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY server ./server
COPY scripts ./scripts
COPY --from=build /app/web/dist ./web/dist
VOLUME ["/dati"]
EXPOSE 4780
HEALTHCHECK --interval=60s --timeout=5s CMD node -e "fetch('http://127.0.0.1:4780/api/stato').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "--disable-warning=ExperimentalWarning", "server/index.js"]
