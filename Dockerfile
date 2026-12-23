FROM node:24-bookworm-slim
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
    SIGNKIT_CONTAINER=1 \
    DATA_DIR=/app/data
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-fund --no-audit \
 && npx playwright install --with-deps --only-shell chromium \
 && apt-get update && apt-get install -y --no-install-recommends fonts-noto-cjk \
 && chmod -R a+rX /ms-playwright && rm -rf /var/lib/apt/lists/* \
 && mkdir -p data && chown node:node data && chmod 700 data
COPY scripts ./scripts
COPY server ./server
COPY shared ./shared
COPY ui ./ui
COPY tsconfig.json ./
RUN npm run build
USER node
EXPOSE 3377
HEALTHCHECK --interval=10s --timeout=4s --start-period=45s --retries=5 CMD ["node","scripts/health.mjs"]
CMD ["node","--import","tsx","scripts/demo.ts"]
