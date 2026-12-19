FROM node:24-bookworm AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm install -g pnpm@11.9.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
RUN pnpm install --frozen-lockfile
COPY . .
# Verificar los permisos Unix con un usuario sin privilegios y PGlite en memoria.
RUN install -d -o node -g node node_modules/.vite-temp node_modules/.vite node_modules/.vitest-cache
USER node
RUN node_modules/.bin/vitest run --maxWorkers=1 --no-cache --testTimeout=30000 --hookTimeout=30000 lib/claves.test.ts lib/copias.test.ts lib/configuracion-servidor.test.ts lib/instrumentation.test.ts lib/motor-ia.test.ts lib/acceso.test.ts lib/buzon.test.ts lib/buzon-persistencia.test.ts lib/cola-panel.test.ts lib/tienda.test.ts lib/reintentar-respuesta.test.ts lib/invariantes.test.ts lib/agenda.test.ts lib/agente.test.ts lib/transcripcion.test.ts lib/proceso.test.ts lib/modo-prueba-waha.test.ts
USER root
RUN pnpm build

FROM node:24-bookworm-slim
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1 NODE_ENV=production PUERTO=3000 CRM_WAHA=1 ARCHIVO_CLAVES=/app/config/.env DIR_MODO_PRUEBA=/app/config/modo-prueba
COPY --from=build /app ./
RUN mkdir -p datos copias config .next/cache && chown -R node:node datos copias config .next/cache && ln -s /app/config/.env .env.local
USER node
EXPOSE 3000
CMD ["sh","-c","umask 077 && node scripts/inicio-dokploy.cjs && exec node node_modules/next/dist/bin/next start -H 0.0.0.0 -p 3000"]
