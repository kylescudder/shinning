FROM oven/bun:1.4.4 AS build
WORKDIR /app
ENV HUSKY=0
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY . .
RUN bun run build

FROM oven/bun:1.4.4 AS runtime
WORKDIR /app
ARG SHINNING_REVISION=unknown
LABEL org.opencontainers.image.source="https://github.com/kylescudder/shinning" \
      org.opencontainers.image.revision=$SHINNING_REVISION
ENV HUSKY=0 NODE_ENV=production PORT=4321 SHINNING_REVISION=$SHINNING_REVISION
COPY package.json bun.lock ./
RUN bun install --production --frozen-lockfile --ignore-scripts
COPY --from=build /app/dist ./dist
COPY --from=build /app/server ./server
COPY --from=build /app/src/server ./src/server
COPY --from=build /app/src/lib ./src/lib
COPY --from=build /app/src/data ./src/data
COPY --from=build /app/drizzle ./drizzle
COPY --from=build /app/deploy/healthcheck.ts ./deploy/healthcheck.ts
RUN bun -e 'import sharp from "sharp"; await sharp({create:{width:1,height:1,channels:3,background:"white"}}).jpeg().toBuffer()'
USER bun
EXPOSE 4321
HEALTHCHECK --interval=30s --timeout=8s --start-period=15s --retries=3 \
  CMD ["bun", "deploy/healthcheck.ts"]
CMD ["bun", "server/index.ts"]
