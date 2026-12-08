# Builds the frontend and serves it with nginx on port 80.
# In docker-compose, the proxy sends /api/* to the backend and everything else
# here. Branding is build-time config: pass VITE_BRAND_* as build args.

FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
ARG VITE_BRAND_NAME
ARG VITE_BRAND_PRIMARY
ARG VITE_BRAND_LOGO_URL
ENV VITE_BRAND_NAME=$VITE_BRAND_NAME \
    VITE_BRAND_PRIMARY=$VITE_BRAND_PRIMARY \
    VITE_BRAND_LOGO_URL=$VITE_BRAND_LOGO_URL
RUN npm run build

FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
