# syntax=docker/dockerfile:1
FROM oven/bun:1.4.2-alpine

WORKDIR /app
COPY server.ts ./

ENV PORT=8080
EXPOSE 8080

USER bun
CMD ["bun", "run", "server.ts"]
