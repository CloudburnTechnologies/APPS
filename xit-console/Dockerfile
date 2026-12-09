# For the later Azure Container Apps phase. Not needed for local hosting.
FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm i --no-save tsx
COPY src ./src
COPY web ./web
COPY scripts ./scripts
COPY tsconfig.json ./
ENV OPS_HOST=0.0.0.0 OPS_PORT=8787 OPS_DATA_DIR=/data OPS_DOCS_DIR=/docs
VOLUME ["/data", "/docs"]
EXPOSE 8787
USER node
CMD ["npx", "tsx", "src/server.ts"]
