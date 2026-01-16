# Backend Dockerfile
# Node.js service with OpenTelemetry auto-instrumentation

FROM node:18-alpine

# Set working directory
WORKDIR /app

# Copy package files
COPY package*.json ./

# Install dependencies
RUN npm install --omit=dev

# Copy application code
COPY . .

# Expose port
EXPOSE 3000

# Health check
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD node -e "require('http').get('http://localhost:3000/health', (r) => process.exit(r.statusCode === 200 ? 0 : 1))"

# Run the application
# The -r flag preloads tracing.js before server.js starts
# This ensures all instrumentation is set up before any imports
CMD ["node", "-r", "./tracing.js", "server.js"]
