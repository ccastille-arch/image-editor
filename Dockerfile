FROM node:20-alpine

# Install dependencies for sharp (native binaries)
RUN apk add --no-cache vips-dev python3 make g++

WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev

COPY . .

# Create required directories
RUN mkdir -p uploads public/samples

EXPOSE 3000

CMD ["node", "server.js"]
