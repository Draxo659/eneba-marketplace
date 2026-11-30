FROM node:24-alpine AS ui
WORKDIR /src
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM golang:1.25-alpine AS api
WORKDIR /src
COPY backend/go.mod backend/go.sum ./
RUN go mod download
COPY backend/ ./
RUN CGO_ENABLED=0 go build -trimpath -o /server .

FROM alpine:3.22
RUN apk add --no-cache ca-certificates && adduser -D -u 10001 relay
WORKDIR /app
COPY --from=api /server ./server
COPY --from=ui /src/dist ./public
ENV STATIC_DIR=/app/public PORT=8080
USER relay
EXPOSE 8080
CMD ["./server"]
