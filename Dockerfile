FROM node:18-bullseye-slim

# Install minimal LibreOffice for headless document conversion
RUN apt-get update && \
    apt-get install -y --no-install-recommends \
      libreoffice-writer \
      libreoffice-java-common \
      fonts-liberation \
      fontconfig \
      && \
    apt-get clean && \
    rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Copy package files and install dependencies
COPY package.json ./
RUN npm install

# Copy all application files
COPY . .

# Create temp directory with full permissions for LibreOffice
# We use /app/tmp to match the path in your server.js
RUN mkdir -p /app/tmp && \
    chmod 777 /app/tmp

# Expose port 3010
EXPOSE 3010

# Set environment variable to ensure LibreOffice doesn't try to use a GUI
ENV HOME=/tmp

CMD ["node", "server.js"]