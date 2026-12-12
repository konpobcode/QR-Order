# QR Order on an online host (Render, Railway, Fly.io, any Docker host)
FROM oven/bun:1
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --production --frozen-lockfile
COPY src ./src
ENV HOST=0.0.0.0
# the host sets PORT; set DATABASE_URL (Supabase) and SETUP_CODE in the host's settings
EXPOSE 3000
CMD ["bun", "src/server/main.ts"]
