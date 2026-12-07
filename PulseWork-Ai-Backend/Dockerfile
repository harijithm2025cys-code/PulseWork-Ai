FROM node:22-alpine

WORKDIR /app
COPY PulseWork-Ai-Backend/package*.json ./
RUN npm ci --omit=dev
COPY PulseWork-Ai-Backend/ ./

ENV NODE_ENV=production
EXPOSE 5000
CMD ["node", "server.js"]
