# Next.js 공식 예제(examples/with-docker)를 pnpm workspace에 맞춘 것이다.
# standalone 출력은 저장소 루트를 기준으로 추적하므로 server.js가 apps/web/ 아래에 생긴다.
ARG NODE_VERSION=24-slim

FROM node:${NODE_VERSION} AS builder
WORKDIR /app
# 1이면 운영 빌드에 디버그 패널을 넣는다(SPEC 12절). 값은 빌드할 때 화면 코드에 박힌다.
ARG NEXT_PUBLIC_DEBUG_PANEL
COPY . .
RUN --mount=type=cache,target=/root/.local/share/pnpm/store \
    corepack enable pnpm && pnpm install --frozen-lockfile
RUN pnpm --filter web build

FROM node:${NODE_VERSION} AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
ENV HOSTNAME="0.0.0.0"
COPY --from=builder --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=builder --chown=node:node /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=builder --chown=node:node /app/apps/web/public ./apps/web/public
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
