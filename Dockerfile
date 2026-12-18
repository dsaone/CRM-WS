FROM node:24-bookworm AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm install -g pnpm@11.9.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build

FROM node:24-bookworm-slim
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1 NODE_ENV=production PUERTO=3000 CRM_WAHA=1 ARCHIVO_CLAVES=/app/config/.env DIR_MODO_PRUEBA=/app/config/modo-prueba
COPY --from=build /app ./
RUN mkdir -p datos copias config .next/cache && chown -R node:node datos copias config .next/cache && ln -s /app/config/.env .env.local
USER node
EXPOSE 3000
CMD ["sh","-c","umask 077 && node scripts/inicio-dokploy.cjs && exec node node_modules/next/dist/bin/next start -H 0.0.0.0 -p 3000"]
