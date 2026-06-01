# FROM node:18-alpine

# # Install required system tools
# RUN apk add --no-cache \
#     git \
#     jq \
#     bash

# # Fix npm cache permission issues
# RUN mkdir -p /.npm && chmod 777 /.npm
# ENV NPM_CONFIG_CACHE=/.npm
# ENV HOME=/tmp

# # Set base working directory
# WORKDIR /workspace

# # Copy package files first for Docker cache optimization
# COPY framework/package*.json ./framework/

# # Install Node dependencies
# WORKDIR /workspace/framework
# RUN npm install ethers node-fetch exceljs \
#     && npm install

# # Copy rest of the framework code
# WORKDIR /workspace
# COPY framework ./framework

# # Set final working directory
# WORKDIR /workspace/framework

# CMD ["/bin/sh"]



# Use Node.js 20 Alpine (lightweight and secure)
FROM node:20-alpine

# Set working directory
WORKDIR /app

# Copy package files first to leverage caching
COPY package*.json ./

# Install production dependencies only
RUN npm install --only=production

# Copy the rest of the application source code
# (Note: .dockerignore prevents node_modules/credentials from being copied here)
COPY . .

# Create the results directory ensuring it exists for the volume mount
RUN mkdir -p results

# Run the application
CMD ["node", "index.js"]