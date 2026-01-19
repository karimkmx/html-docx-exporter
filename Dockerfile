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

# Copy all application files (this includes data2.json)
COPY . .

# Create temp directory with full permissions for LibreOffice
RUN mkdir -p /app/tmp && \
    chmod 777 /app/tmp

# Expose port 3010 to match your request
EXPOSE 3010

CMD ["node", "server.js"]