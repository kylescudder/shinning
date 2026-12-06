FROM oven/bun:1.4.4 AS build
WORKDIR /app
ENV HUSKY=0
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY . .
RUN bun run build

FROM oven/bun:1.4.4 AS runtime
WORKDIR /app
ENV HUSKY=0 NODE_ENV=production PORT=4321
COPY package.json bun.lock ./
RUN bun install --production --frozen-lockfile --ignore-scripts
COPY --from=build /app/dist ./dist
COPY --from=build /app/server ./server
COPY --from=build /app/src/server ./src/server
COPY --from=build /app/src/lib ./src/lib
COPY --from=build /app/src/data ./src/data
COPY --from=build /app/drizzle ./drizzle
RUN bun -e 'import sharp from "sharp"; await sharp({create:{width:1,height:1,channels:3,background:"white"}}).jpeg().toBuffer()'
USER bun
EXPOSE 4321
CMD ["bun", "server/index.ts"]
