FROM node:20-alpine AS web-build
ARG GOOGLE_MAPS_BROWSER_API_KEY=""
ARG VITE_GOOGLE_MAPS_BROWSER_API_KEY=""
ENV GOOGLE_MAPS_BROWSER_API_KEY=$GOOGLE_MAPS_BROWSER_API_KEY
ENV VITE_GOOGLE_MAPS_BROWSER_API_KEY=$VITE_GOOGLE_MAPS_BROWSER_API_KEY
WORKDIR /build/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM python:3.12-slim
WORKDIR /app
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=/app
COPY backend/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/ ./backend/
COPY --from=web-build /build/frontend/dist ./frontend/dist
RUN mkdir -p /app/data
CMD ["sh", "-c", "uvicorn backend.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
